import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { DashboardActionsDto } from '@unipro-crm/shared-types';
import { PrismaService } from '@/prisma/prisma.module';
import { DataSourceResolverService } from '../../shared/data-source-resolver.service';
import {
  buildLostCustomers,
  buildPriceRises,
  buildReorder,
  findRises,
  type Buyer,
  type TradeLine,
} from './actions';

const DAY_MS = 86_400_000;
/** Загальний контрагент Unipro, на якого оформлюють продажі без імені. */
const WALK_IN_PARTNER = 'покупець основний';

interface ArrivalRow {
  good_id: bigint;
  at: Date;
  qtty: number;
  sum: number;
  supplier: string | null;
}

/** Дані для «Актуального на сьогодні»; самі правила — в actions.ts. */
@Injectable()
export class DashboardActionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resolver: DataSourceResolverService,
  ) {}

  async actions(tenantId: string, sourceIdOverride?: string): Promise<DashboardActionsDto> {
    const dataSourceId = await this.resolver.resolve(tenantId, sourceIdOverride);
    const now = new Date();
    const since = (days: number) => new Date(now.getTime() - days * DAY_MS);
    const scope = { tenantId, dataSourceId };

    const [pace, stock, arrivalRows, buyerRows, cursor] = await Promise.all([
      this.prisma.$queryRaw<
        Array<{ good_id: bigint; sold: number; sale_days: number; profit: number }>
      >(Prisma.sql`
        SELECT
          "goodExternalId" AS good_id,
          COALESCE(SUM(qtty), 0)::float8 AS sold,
          (COUNT(DISTINCT "dateTime"::date) FILTER (WHERE qtty > 0))::int AS sale_days,
          COALESCE(SUM(revenue - cogs), 0)::float8 AS profit
        FROM sales_item_facts
        WHERE "tenantId" = ${tenantId}
          AND "dataSourceId" = ${dataSourceId}
          AND "dateTime" >= ${since(90)}
        GROUP BY "goodExternalId"
      `),
      this.prisma.mirrorStoreStock.groupBy({
        by: ['goodId'],
        where: scope,
        _sum: { qtty: true },
      }),
      this.prisma.$queryRaw<ArrivalRow[]>(Prisma.sql`
        SELECT
          i."externalGoodId" AS good_id,
          d."dateTime"       AS at,
          i."qtty"           AS qtty,
          i."sum"            AS sum,
          COALESCE(p."displayName", p."name") AS supplier
        FROM mirror_document_items i
        JOIN mirror_documents d
          ON d."tenantId" = i."tenantId"
         AND d."dataSourceId" = i."dataSourceId"
         AND d."externalId" = i."externalDocId"
        LEFT JOIN mirror_partners p
          ON p."tenantId" = d."tenantId"
         AND p."dataSourceId" = d."dataSourceId"
         AND p."externalId" = d."partnerId"
         AND d."partnerId" > 0
        WHERE i."tenantId" = ${tenantId}
          AND i."dataSourceId" = ${dataSourceId}
          AND d."state" = 0
          AND d."docType" = 1
      `),
      this.prisma.$queryRaw<Array<{ partner_id: number; day: Date; revenue: number }>>(Prisma.sql`
        SELECT "partnerExternalId" AS partner_id, "day" AS day, "salesSum"::float8 AS revenue
        FROM customer_daily_stats
        WHERE "tenantId" = ${tenantId}
          AND "dataSourceId" = ${dataSourceId}
          AND "partnerExternalId" > 0
          AND "ordersCount" > 0
          AND "day" >= ${since(365)}::date
      `),
      this.prisma.syncCursor.findFirst({
        where: { ...scope, entity: 'DOCUMENTS' },
        select: { lastSuccessAt: true },
      }),
    ]);

    // Приходи: перший (з якого часу товар торгується), останній і ціни.
    const arrivals: TradeLine[] = [];
    const firstArrival = new Map<number, Date>();
    const lastArrival = new Map<number, ArrivalRow>();
    for (const row of arrivalRows) {
      const goodId = Number(row.good_id);
      const qtty = Math.abs(row.qtty);
      const sum = Math.abs(row.sum);
      arrivals.push({ goodId, at: row.at, qtty, sum });
      const first = firstArrival.get(goodId);
      if (!first || row.at < first) firstArrival.set(goodId, row.at);
      const last = lastArrival.get(goodId);
      if (qtty > 0 && sum > 0 && (!last || row.at > last.at)) lastArrival.set(goodId, row);
    }

    const stockByGood = new Map(stock.map((s) => [s.goodId, s._sum.qtty ?? 0]));
    const reorder = buildReorder(
      pace.map((p) => ({
        goodId: Number(p.good_id),
        stock: stockByGood.get(Number(p.good_id)) ?? 0,
        sold90: p.sold,
        saleDays90: p.sale_days,
        profit90: p.profit,
        firstArrivalAt: firstArrival.get(Number(p.good_id)) ?? null,
      })),
      now,
    );

    const rises = findRises(arrivals, now);
    const risingIds = rises.map((r) => r.goodId);
    const [sales, goods] = await Promise.all([
      risingIds.length
        ? this.prisma.salesItemFact.findMany({
            where: {
              ...scope,
              goodExternalId: { in: risingIds.map(BigInt) },
              dateTime: { gte: since(60) },
              qtty: { gt: 0 },
            },
            select: { goodExternalId: true, dateTime: true, qtty: true, revenue: true },
          })
        : Promise.resolve([]),
      this.prisma.mirrorGood.findMany({
        where: {
          ...scope,
          externalId: { in: [...new Set([...risingIds, ...reorder.map((r) => r.goodId)])] },
        },
        select: {
          externalId: true,
          name: true,
          nameFull: true,
          unitType: true,
          priceOut: true,
        },
      }),
    ]);
    const goodById = new Map(goods.map((g) => [g.externalId, g]));
    const nameOf = (id: number) =>
      goodById.get(id)?.nameFull ?? goodById.get(id)?.name ?? `Товар #${id}`;

    const priceRises = buildPriceRises(
      rises,
      sales.map((s) => ({
        goodId: Number(s.goodExternalId),
        at: s.dateTime,
        qtty: s.qtty,
        sum: s.revenue,
      })),
      new Map(goods.map((g) => [g.externalId, g.priceOut ?? 0])),
      now,
    );

    const buyers = new Map<number, Buyer>();
    for (const row of buyerRows) {
      let buyer = buyers.get(row.partner_id);
      if (!buyer) {
        buyers.set(row.partner_id, (buyer = { partnerId: row.partner_id, days: [], revenue: 0 }));
      }
      buyer.days.push(row.day);
      buyer.revenue += row.revenue;
    }
    const lost = buildLostCustomers([...buyers.values()], now);
    const partners = await this.prisma.mirrorPartner.findMany({
      where: { ...scope, externalId: { in: lost.map((l) => l.partnerId) } },
      select: { id: true, externalId: true, displayName: true, name: true, phones: true },
    });
    const partnerById = new Map(partners.map((p) => [p.externalId, p]));

    return {
      dataAsOf: cursor?.lastSuccessAt?.toISOString() ?? null,
      reorder: reorder.map((r) => ({
        ...r,
        name: nameOf(r.goodId),
        unit: goodById.get(r.goodId)?.unitType ?? null,
        supplierName: lastArrival.get(r.goodId)?.supplier ?? null,
        lastPrice: priceOfRow(lastArrival.get(r.goodId)),
      })),
      priceRises: priceRises.map((r) => ({
        ...r,
        name: nameOf(r.goodId),
        arrivedAt: r.arrivedAt.toISOString(),
      })),
      lostCustomers: lost.flatMap((l) => {
        const p = partnerById.get(l.partnerId);
        const name = p?.displayName ?? p?.name;
        if (!p || !name || name.trim().toLowerCase() === WALK_IN_PARTNER) return [];
        const phones = Array.isArray(p.phones) ? p.phones : [];
        return [
          {
            customerId: p.id,
            name,
            phone: typeof phones[0] === 'string' && phones[0] ? phones[0] : null,
            usualDays: l.usualDays,
            daysSince: l.daysSince,
            yearRevenue: l.revenue,
          },
        ];
      }),
    };
  }
}

const priceOfRow = (row: ArrivalRow | undefined): number | null =>
  row ? Math.abs(row.sum / row.qtty) : null;
