import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  CustomerListItemDto,
  CustomerListQuery,
  CustomerListResponse,
  CustomerMonthlyMetricDto,
  CustomerMonthlyResponse,
  CustomerOrderDetailsDto,
  CustomerOrderDto,
  CustomerOrderItemDto,
  CustomerOrdersResponse,
  CustomerProfileDto,
  CustomerSort,
  CustomerStatsDto,
} from '@unipro-crm/shared-types';
import { PrismaService } from '@/prisma/prisma.module';
import { DataSourceResolverService } from '../../shared/data-source-resolver.service';
import { docTypeLabel } from '../../shared/unipro/doc-types';

interface AggRow {
  partner_id: number;
  orders_count: bigint;
  sales_sum: number | string | null;
  returns_sum: number | string | null;
  cogs: number | string | null;
  first_at: Date | null;
  last_at: Date | null;
  unique_stores: bigint;
}

interface ListRow {
  id: string;
  external_id: number;
  code: string | null;
  display_name: string | null;
  card_number: string | null;
  group_id: number | null;
  group_name: string | null;
  phones: unknown;
  orders_count: bigint | null;
  sales_sum: number | string | null;
  returns_sum: number | string | null;
  cogs: number | string | null;
  first_at: Date | null;
  last_at: Date | null;
}

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resolver: DataSourceResolverService,
  ) {}

  async list(
    tenantId: string,
    sourceIdOverride: string | undefined,
    q: CustomerListQuery,
  ): Promise<CustomerListResponse> {
    const dataSourceId = await this.resolver.resolve(tenantId, sourceIdOverride);
    const page = Math.max(1, q.page ?? 1);
    const pageSize = Math.min(200, Math.max(1, q.pageSize ?? 25));
    const offset = (page - 1) * pageSize;

    const dateOn = this.buildStatsDateOnSql(q.from, q.to);

    const filters: Prisma.Sql[] = [
      Prisma.sql`p."tenantId" = ${tenantId}`,
      Prisma.sql`p."dataSourceId" = ${dataSourceId}`,
    ];
    if (q.groupId !== undefined && q.groupId !== null) {
      filters.push(Prisma.sql`p."groupId" = ${q.groupId}`);
    }
    if (q.search && q.search.trim()) {
      const term = `%${q.search.trim()}%`;
      filters.push(
        Prisma.sql`(p."displayName" ILIKE ${term} OR p.code ILIKE ${term} OR p."cardNumber" ILIKE ${term} OR p."namePrint" ILIKE ${term} OR p.phones::text ILIKE ${term})`,
      );
    }

    const whereSql = Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}`;
    const orderBy = this.buildOrderBy(q.sort, q.order);
    const havingSql = q.hasPurchases
      ? Prisma.sql`WHERE sales_sum > 0`
      : Prisma.empty;

    // Агрегати читаємо з попередньо порахованої customer_daily_stats
    // (див. CustomerStatsService) — без сканування документів/позицій.
    const aggCte = Prisma.sql`
      agg AS (
        SELECT
          p.id AS partner_pk,
          COALESCE(SUM(s."ordersCount"), 0) AS orders_count,
          COALESCE(SUM(s."salesSum"), 0) AS sales_sum,
          COALESCE(SUM(s."returnsSum"), 0) AS returns_sum,
          COALESCE(SUM(s.cogs), 0) AS cogs,
          MIN(s."firstSaleAt") AS first_at,
          MAX(s."lastSaleAt") AS last_at
        FROM mirror_partners p
        LEFT JOIN customer_daily_stats s
          ON s."tenantId" = p."tenantId"
          AND s."dataSourceId" = p."dataSourceId"
          AND s."partnerExternalId" = p."externalId"
          ${dateOn}
        ${whereSql}
        GROUP BY p.id
      )`;

    const rows = await this.prisma.$queryRaw<(ListRow & { total_count: bigint })[]>(Prisma.sql`
      WITH ${aggCte}
      SELECT
        p.id,
        p."externalId" AS external_id,
        p.code,
        p."displayName" AS display_name,
        p."cardNumber" AS card_number,
        p."groupId" AS group_id,
        g.name AS group_name,
        p.phones,
        a.orders_count,
        a.sales_sum,
        a.returns_sum,
        a.cogs,
        a.first_at,
        a.last_at,
        COUNT(*) OVER() AS total_count
      FROM agg a
      JOIN mirror_partners p ON p.id = a.partner_pk
      LEFT JOIN mirror_partner_groups g
        ON g."tenantId" = p."tenantId"
        AND g."dataSourceId" = p."dataSourceId"
        AND g."externalId" = p."groupId"
      ${havingSql}
      ${orderBy}
      LIMIT ${pageSize} OFFSET ${offset}
    `);

    let total: number;
    if (rows.length > 0) {
      total = Number(rows[0]?.total_count ?? 0);
    } else if (offset === 0) {
      total = 0;
    } else {
      // Сторінка за межами результатів — окремо порахувати загальну кількість.
      const totalRows = await this.prisma.$queryRaw<{ total: bigint }[]>(Prisma.sql`
        WITH ${aggCte}
        SELECT COUNT(*)::bigint AS total FROM agg a ${havingSql}
      `);
      total = Number(totalRows[0]?.total ?? 0);
    }

    const items: CustomerListItemDto[] = rows.map((r) => this.mapListRow(r));

    return { items, total, page, pageSize };
  }

  async profile(
    tenantId: string,
    sourceIdOverride: string | undefined,
    customerId: string,
  ): Promise<CustomerProfileDto> {
    const dataSourceId = await this.resolver.resolve(tenantId, sourceIdOverride);
    const partner = await this.prisma.mirrorPartner.findFirst({
      where: { id: customerId, tenantId, dataSourceId },
    });
    if (!partner) throw new NotFoundException('Клієнта не знайдено');

    let groupName: string | null = null;
    if (partner.groupId !== null && partner.groupId !== undefined) {
      const group = await this.prisma.mirrorPartnerGroup.findFirst({
        where: {
          tenantId,
          dataSourceId,
          externalId: partner.groupId,
        },
        select: { name: true },
      });
      groupName = group?.name ?? null;
    }

    const stats = await this.computeStats(tenantId, dataSourceId, partner.externalId);

    return {
      id: partner.id,
      externalId: partner.externalId,
      code: partner.code,
      displayName: partner.displayName ?? partner.name ?? partner.code ?? '(без імені)',
      namePrint: partner.namePrint,
      cardNumber: partner.cardNumber,
      groupId: partner.groupId,
      groupName,
      phones: (partner.phones as string[]) ?? [],
      addresses: (partner.addresses as string[]) ?? [],
      dates: (partner.dates as string[]) ?? [],
      edrpou: partner.edrpou,
      inn: partner.inn,
      description: partner.description,
      state: partner.state,
      syncedAt: partner.syncedAt.toISOString(),
      stats,
    };
  }

  async orders(
    tenantId: string,
    sourceIdOverride: string | undefined,
    customerId: string,
    page = 1,
    pageSize = 25,
  ): Promise<CustomerOrdersResponse> {
    const dataSourceId = await this.resolver.resolve(tenantId, sourceIdOverride);
    const partner = await this.prisma.mirrorPartner.findFirst({
      where: { id: customerId, tenantId, dataSourceId },
      select: { externalId: true },
    });
    if (!partner) throw new NotFoundException('Клієнта не знайдено');

    const safePage = Math.max(1, page);
    const safePageSize = Math.min(200, Math.max(1, pageSize));
    const skip = (safePage - 1) * safePageSize;

    const [docs, total, stores] = await Promise.all([
      this.prisma.mirrorDocument.findMany({
        where: {
          tenantId,
          dataSourceId,
          partnerId: partner.externalId,
        },
        orderBy: { dateTime: 'desc' },
        take: safePageSize,
        skip,
      }),
      this.prisma.mirrorDocument.count({
        where: {
          tenantId,
          dataSourceId,
          partnerId: partner.externalId,
        },
      }),
      this.prisma.mirrorStore.findMany({
        where: { tenantId, dataSourceId },
        select: { externalId: true, name: true },
      }),
    ]);

    const storeMap = new Map<number, string | null>(
      stores.map((s) => [s.externalId, s.name]),
    );

    const items: CustomerOrderDto[] = docs.map((d) => ({
      id: d.id,
      externalId: d.externalId.toString(),
      docNum: d.docNum?.toString() ?? null,
      docType: d.docType,
      docTypeLabel: docTypeLabel(d.docType),
      dateTime: d.dateTime.toISOString(),
      docSum: d.docSum ?? 0,
      storeId: d.storeId,
      storeName: d.storeId !== null && d.storeId !== undefined ? storeMap.get(d.storeId) ?? null : null,
      itemsCount: d.itemsCount,
      description: d.description,
    }));

    return { items, total, page: safePage, pageSize: safePageSize };
  }

  async orderDetails(
    tenantId: string,
    sourceIdOverride: string | undefined,
    customerId: string,
    docId: string,
  ): Promise<CustomerOrderDetailsDto> {
    const dataSourceId = await this.resolver.resolve(tenantId, sourceIdOverride);
    const partner = await this.prisma.mirrorPartner.findFirst({
      where: { id: customerId, tenantId, dataSourceId },
      select: { externalId: true },
    });
    if (!partner) throw new NotFoundException('Клієнта не знайдено');

    const doc = await this.prisma.mirrorDocument.findFirst({
      where: { id: docId, tenantId, dataSourceId, partnerId: partner.externalId },
    });
    if (!doc) throw new NotFoundException('Документ не знайдено');

    const [rows, store] = await Promise.all([
      this.prisma.mirrorDocumentItem.findMany({
        where: { tenantId, dataSourceId, externalDocId: doc.externalId },
        orderBy: { externalId: 'asc' },
      }),
      doc.storeId !== null && doc.storeId !== undefined
        ? this.prisma.mirrorStore.findFirst({
            where: { tenantId, dataSourceId, externalId: doc.storeId },
            select: { name: true },
          })
        : Promise.resolve(null),
    ]);

    const goodIds = [...new Set(rows.map((r) => Number(r.externalGoodId)))];
    const goods = goodIds.length
      ? await this.prisma.mirrorGood.findMany({
          where: { tenantId, dataSourceId, externalId: { in: goodIds } },
          select: { externalId: true, name: true, code: true },
        })
      : [];
    const goodMap = new Map(goods.map((g) => [g.externalId, g]));

    const items: CustomerOrderItemDto[] = rows.map((r) => {
      const g = goodMap.get(Number(r.externalGoodId));
      return {
        id: r.id,
        externalId: r.externalId.toString(),
        goodId: r.externalGoodId.toString(),
        goodName: g?.name ?? null,
        goodCode: g?.code ?? null,
        qtty: r.qtty,
        priceOut: r.priceOut,
        discount: r.discount,
        sum: r.sum,
      };
    });

    return {
      order: {
        id: doc.id,
        externalId: doc.externalId.toString(),
        docNum: doc.docNum?.toString() ?? null,
        docType: doc.docType,
        docTypeLabel: docTypeLabel(doc.docType),
        dateTime: doc.dateTime.toISOString(),
        docSum: doc.docSum ?? 0,
        storeId: doc.storeId,
        storeName: store?.name ?? null,
        itemsCount: doc.itemsCount,
        description: doc.description,
      },
      items,
    };
  }

  private async computeStats(
    tenantId: string,
    dataSourceId: string,
    externalId: number,
  ): Promise<CustomerStatsDto> {
    const rows = await this.prisma.$queryRaw<AggRow[]>(Prisma.sql`
      SELECT
        ${externalId}::int AS partner_id,
        COUNT(*) FILTER (WHERE kind <> 'RETURN') AS orders_count,
        COALESCE(SUM("docSum") FILTER (WHERE kind <> 'RETURN'), 0) AS sales_sum,
        COALESCE(SUM("docSum") FILTER (WHERE kind = 'RETURN'), 0) AS returns_sum,
        COALESCE(SUM(cogs) FILTER (WHERE kind <> 'RETURN'), 0) AS cogs,
        MIN("dateTime") FILTER (WHERE kind <> 'RETURN') AS first_at,
        MAX("dateTime") FILTER (WHERE kind <> 'RETURN') AS last_at,
        COUNT(DISTINCT "storeId") FILTER (WHERE kind <> 'RETURN') AS unique_stores
      FROM sales_facts
      WHERE "tenantId" = ${tenantId}
        AND "dataSourceId" = ${dataSourceId}
        AND "partnerExternalId" = ${externalId}
    `);
    const r = rows[0];
    const ordersCount = Number(r?.orders_count ?? 0);
    const salesSum = Number(r?.sales_sum ?? 0);
    const returnsSum = Number(r?.returns_sum ?? 0);
    const netRevenue = salesSum - returnsSum;
    const avgOrderValue = ordersCount > 0 ? salesSum / ordersCount : 0;
    const cogs = Number(r?.cogs ?? 0);
    const grossProfit = salesSum - cogs;
    const marginPct = salesSum > 0 ? (grossProfit / salesSum) * 100 : null;
    const firstAt = r?.first_at ?? null;
    const lastAt = r?.last_at ?? null;
    const daysSinceLastPurchase =
      lastAt ? Math.max(0, Math.floor((Date.now() - lastAt.getTime()) / 86_400_000)) : null;

    return {
      ordersCount,
      salesSum,
      returnsSum,
      netRevenue,
      avgOrderValue,
      cogs,
      grossProfit,
      marginPct,
      firstPurchaseAt: firstAt ? firstAt.toISOString() : null,
      lastPurchaseAt: lastAt ? lastAt.toISOString() : null,
      daysSinceLastPurchase,
      uniqueStores: Number(r?.unique_stores ?? 0),
    };
  }

  private mapListRow(r: ListRow): CustomerListItemDto {
    const ordersCount = Number(r.orders_count ?? 0);
    const salesSum = Number(r.sales_sum ?? 0);
    const returnsSum = Number(r.returns_sum ?? 0);
    const netRevenue = salesSum - returnsSum;
    const avgOrderValue = ordersCount > 0 ? salesSum / ordersCount : 0;
    const cogs = Number(r.cogs ?? 0);
    const grossProfit = salesSum - cogs;
    const marginPct = salesSum > 0 ? (grossProfit / salesSum) * 100 : null;
    return {
      id: r.id,
      externalId: r.external_id,
      code: r.code,
      displayName: r.display_name ?? r.code ?? '(без імені)',
      cardNumber: r.card_number,
      groupId: r.group_id,
      groupName: r.group_name,
      phones: Array.isArray(r.phones) ? (r.phones as string[]) : [],
      ordersCount,
      salesSum,
      returnsSum,
      netRevenue,
      avgOrderValue,
      cogs,
      grossProfit,
      marginPct,
      firstPurchaseAt: r.first_at ? r.first_at.toISOString() : null,
      lastPurchaseAt: r.last_at ? r.last_at.toISOString() : null,
    };
  }

  private buildOrderBy(sort?: CustomerSort, order?: 'asc' | 'desc'): Prisma.Sql {
    const dir = order === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    switch (sort) {
      case 'name':
        return Prisma.sql`ORDER BY LOWER(p."displayName") ${order === 'desc' ? Prisma.sql`DESC` : Prisma.sql`ASC`}, p.id ASC`;
      case 'firstPurchase':
        return Prisma.sql`ORDER BY first_at ${dir} NULLS LAST, p.id ASC`;
      case 'ordersCount':
        return Prisma.sql`ORDER BY orders_count ${dir} NULLS LAST, p.id ASC`;
      case 'profit':
        return Prisma.sql`ORDER BY (sales_sum - returns_sum - cogs) ${dir} NULLS LAST, p.id ASC`;
      case 'revenue':
        return Prisma.sql`ORDER BY (sales_sum - returns_sum) ${dir} NULLS LAST, p.id ASC`;
      case 'lastPurchase':
      default:
        return Prisma.sql`ORDER BY last_at ${dir} NULLS LAST, p.id ASC`;
    }
  }

  // -------------------------------------------------------------------------
  // MONTHLY DYNAMICS
  // -------------------------------------------------------------------------

  async monthly(
    tenantId: string,
    sourceIdOverride: string | undefined,
    customerId: string,
    q: { from?: string; to?: string; months?: number },
  ): Promise<CustomerMonthlyResponse> {
    const dataSourceId = await this.resolver.resolve(tenantId, sourceIdOverride);
    const partner = await this.prisma.mirrorPartner.findFirst({
      where: { id: customerId, tenantId, dataSourceId },
      select: { externalId: true },
    });
    if (!partner) throw new NotFoundException('Клієнта не знайдено');

    const { from, to } = this.resolveMonthlyRange(q.from, q.to, q.months ?? 12);

    const rows = await this.prisma.$queryRaw<MonthlyRow[]>(Prisma.sql`
      SELECT
        DATE_TRUNC('month', "dateTime") AS month,
        COUNT(*) FILTER (WHERE kind <> 'RETURN') AS orders_count,
        COALESCE(SUM("docSum") FILTER (WHERE kind <> 'RETURN'), 0) AS sales_sum,
        COALESCE(SUM("docSum") FILTER (WHERE kind = 'RETURN'), 0) AS returns_sum,
        COALESCE(SUM(cogs) FILTER (WHERE kind <> 'RETURN'), 0) AS cogs
      FROM sales_facts
      WHERE "tenantId" = ${tenantId}
        AND "dataSourceId" = ${dataSourceId}
        AND "partnerExternalId" = ${partner.externalId}
        AND "dateTime" >= ${from}
        AND "dateTime" < ${to}
      GROUP BY 1
      ORDER BY 1 ASC
    `);

    const months: CustomerMonthlyMetricDto[] = rows.map((r) => {
      const ordersCount = Number(r.orders_count ?? 0);
      const salesSum = Number(r.sales_sum ?? 0);
      const returnsSum = Number(r.returns_sum ?? 0);
      const cogs = Number(r.cogs ?? 0);
      const grossProfit = salesSum - cogs;
      const marginPct = salesSum > 0 ? (grossProfit / salesSum) * 100 : null;
      return {
        month: r.month.toISOString(),
        ordersCount,
        salesSum,
        returnsSum,
        netRevenue: salesSum - returnsSum,
        cogs,
        grossProfit,
        marginPct,
        avgOrderValue: ordersCount > 0 ? salesSum / ordersCount : 0,
      };
    });

    return { from: from.toISOString(), to: to.toISOString(), months };
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  /** Діапазон днів для customer_daily_stats (UTC-дні, to — включно). */
  private buildStatsDateOnSql(from?: string, to?: string): Prisma.Sql {
    const parts: Prisma.Sql[] = [];
    const fromDate = parseDateInput(from);
    const toDate = parseDateInput(to, /* exclusiveEnd */ true);
    if (fromDate) parts.push(Prisma.sql`s."day" >= ${fromDate}::date`);
    if (toDate) parts.push(Prisma.sql`s."day" < ${toDate}::date`);
    if (!parts.length) return Prisma.empty;
    return Prisma.sql`AND ${Prisma.join(parts, ' AND ')}`;
  }

  private resolveMonthlyRange(from?: string, to?: string, months = 12): { from: Date; to: Date } {
    const toDate = parseDateInput(to, true) ?? new Date();
    let fromDate = parseDateInput(from);
    if (!fromDate) {
      const safeMonths = Math.min(60, Math.max(1, months));
      const d = new Date(toDate);
      d.setUTCDate(1);
      d.setUTCHours(0, 0, 0, 0);
      d.setUTCMonth(d.getUTCMonth() - (safeMonths - 1));
      fromDate = d;
    }
    if (fromDate >= toDate) {
      fromDate = new Date(toDate.getTime() - 30 * 86_400_000);
    }
    return { from: fromDate, to: toDate };
  }
}

interface MonthlyRow {
  month: Date;
  orders_count: bigint;
  sales_sum: number | string | null;
  returns_sum: number | string | null;
  cogs: number | string | null;
}

function parseDateInput(value: string | undefined, exclusiveEnd = false): Date | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (m) {
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    if (exclusiveEnd) d.setUTCDate(d.getUTCDate() + 1);
    return d;
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}
