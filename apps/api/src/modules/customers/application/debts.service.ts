import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  DebtDetailDto,
  DebtDetailQuery,
  DebtLedgerRowDto,
  DebtListItemDto,
  DebtListQuery,
  DebtListResponse,
  DebtSort,
  DebtSummaryDto,
} from '@unipro-crm/shared-types';
import { PrismaService } from '@/prisma/prisma.module';
import { kyivWallClockNow } from '../../dashboard/application/kyiv-time';
import { DataSourceResolverService } from '../../shared/data-source-resolver.service';
import { ANONYMOUS_SQL } from '../../telegram/application/partner-match.service';
import { DEBT_MIN, debtLevel, ledgerKind } from './debt-logic';

interface ListRow {
  partnerId: number;
  name: string;
  phones: unknown;
  debt: number;
  lastPaymentAt: Date | null;
  lastPaymentSum: number | null;
  lastPurchaseAt: Date | null;
  total_count: bigint;
  total_debt: number;
  data_as_of: Date | null;
}

interface SummaryRow {
  balance: number;
  totalPurchased: number;
  totalPaid: number;
  totalReturned: number;
  lastPaymentAt: Date | null;
}

interface LedgerRow {
  id: bigint;
  at: Date;
  operType: number;
  docNum: bigint | null;
  amount: number;
  balanceAfter: number;
  total_count: bigint;
}

interface SummaryAggRow {
  debtors: bigint;
  total_debt: number | null;
  overdue30: bigint;
  data_as_of: Date | null;
}

const DAY_MS = 86_400_000;
const FILTER_DAYS: Record<string, number> = { d10: 10, d20: 20, d30: 30 };

/** Напрям за замовчуванням для кожного сортування; `order` його інвертує. */
const DEFAULT_ORDER: Record<DebtSort, 'asc' | 'desc'> = {
  debt: 'desc',
  lastPayment: 'asc',
  lastPurchase: 'desc',
  name: 'asc',
};

const phonesOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/**
 * Борги клієнтів: усе рахується тут (суми, давність, рівень, залишок після рядка),
 * а читаються готова таблиця customer_balances і журнал одного клієнта за індексом.
 */
@Injectable()
export class DebtsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resolver: DataSourceResolverService,
  ) {}

  /** Журнал розрахунків завантажений повністю: до цього часткові суми показувати не можна. */
  private async isReady(tenantId: string, dataSourceId: string): Promise<boolean> {
    const c = await this.prisma.syncCursor.findUnique({
      where: { tenantId_dataSourceId_entity: { tenantId, dataSourceId, entity: 'SETTLEMENTS' } },
      select: { watermarkHex: true, lastSuccessAt: true },
    });
    return !!c && !c.watermarkHex && !!c.lastSuccessAt;
  }

  async list(tenantId: string, sourceId: string | undefined, q: DebtListQuery): Promise<DebtListResponse> {
    const dataSourceId = await this.resolver.resolve(tenantId, sourceId);
    if (!(await this.isReady(tenantId, dataSourceId))) {
      return { ready: false, items: [], total: 0, totalDebt: 0, dataAsOf: null };
    }
    const page = Math.max(1, q.page ?? 1);
    const pageSize = Math.min(200, Math.max(1, q.pageSize ?? 25));
    const offset = (page - 1) * pageSize;

    const filters: Prisma.Sql[] = [
      Prisma.sql`b."tenantId" = ${tenantId}`,
      Prisma.sql`b."dataSourceId" = ${dataSourceId}`,
      Prisma.sql`b."balance" <= ${-DEBT_MIN}`,
      Prisma.sql`${ANONYMOUS_SQL}`,
    ];
    if (q.search?.trim()) {
      const term = `%${q.search.trim()}%`;
      filters.push(Prisma.sql`(p."displayName" ILIKE ${term} OR p."name" ILIKE ${term} OR p.phones::text ILIKE ${term})`);
    }
    const now = kyivWallClockNow();
    if (q.filter === 'never') {
      filters.push(Prisma.sql`b."lastPaymentAt" IS NULL`);
    } else if (q.filter && FILTER_DAYS[q.filter]) {
      const border = new Date(now.getTime() - FILTER_DAYS[q.filter]! * DAY_MS);
      filters.push(Prisma.sql`(b."lastPaymentAt" IS NULL OR b."lastPaymentAt" <= ${border})`);
    }
    const where = Prisma.join(filters, ' AND ');
    const sort: DebtSort = q.sort ?? 'debt';
    const asc = (q.order ?? DEFAULT_ORDER[sort]) === 'asc';
    // debt: «більший борг» = менший balance, тому напрямок інвертовано
    const order =
      sort === 'debt'
        ? asc
          ? Prisma.sql`b."balance" DESC, b."partnerId" ASC`
          : Prisma.sql`b."balance" ASC, b."partnerId" ASC`
        : sort === 'lastPayment'
          ? asc
            ? Prisma.sql`b."lastPaymentAt" ASC NULLS FIRST, b."partnerId" ASC`
            : Prisma.sql`b."lastPaymentAt" DESC NULLS LAST, b."partnerId" ASC`
          : sort === 'lastPurchase'
            ? asc
              ? Prisma.sql`b."lastPurchaseAt" ASC NULLS LAST, b."partnerId" ASC`
              : Prisma.sql`b."lastPurchaseAt" DESC NULLS LAST, b."partnerId" ASC`
            : asc
              ? Prisma.sql`name ASC, b."partnerId" ASC`
              : Prisma.sql`name DESC, b."partnerId" ASC`;

    const rows = await this.prisma.$queryRaw<ListRow[]>(Prisma.sql`
      SELECT
        b."partnerId" AS "partnerId",
        COALESCE(p."displayName", p."name", '') AS name,
        p.phones AS phones,
        -b."balance" AS debt,
        b."lastPaymentAt" AS "lastPaymentAt",
        b."lastPaymentSum" AS "lastPaymentSum",
        b."lastPurchaseAt" AS "lastPurchaseAt",
        COUNT(*) OVER() AS total_count,
        SUM(-b."balance") OVER() AS total_debt,
        MAX(b."updatedAt") OVER() AS data_as_of
      FROM customer_balances b
      JOIN mirror_partners p
        ON p."tenantId" = b."tenantId" AND p."dataSourceId" = b."dataSourceId" AND p."externalId" = b."partnerId"
      WHERE ${where}
      ORDER BY ${order}
      LIMIT ${pageSize} OFFSET ${offset}
    `);

    const items: DebtListItemDto[] = rows.map((r) => {
      const { days, level } = debtLevel(r.lastPaymentAt, now);
      return {
        partnerId: Number(r.partnerId),
        name: r.name,
        phones: phonesOf(r.phones),
        debt: Number(r.debt),
        lastPaymentAt: iso(r.lastPaymentAt),
        lastPaymentSum: r.lastPaymentSum === null ? null : Number(r.lastPaymentSum),
        daysSincePayment: days,
        level,
        lastPurchaseAt: iso(r.lastPurchaseAt),
      };
    });
    return {
      ready: true,
      items,
      total: rows.length ? Number(rows[0]!.total_count) : 0,
      totalDebt: rows.length ? Number(rows[0]!.total_debt) : 0,
      dataAsOf: rows.length ? iso(rows[0]!.data_as_of ?? null) : null,
    };
  }

  async summary(tenantId: string, sourceId: string | undefined): Promise<DebtSummaryDto> {
    const dataSourceId = await this.resolver.resolve(tenantId, sourceId);
    if (!(await this.isReady(tenantId, dataSourceId))) {
      return { ready: false, debtors: 0, totalDebt: 0, overdue30: 0, dataAsOf: null };
    }
    const border = new Date(kyivWallClockNow().getTime() - 30 * DAY_MS);
    const [r] = await this.prisma.$queryRaw<SummaryAggRow[]>(Prisma.sql`
      SELECT
        COUNT(*) AS debtors,
        SUM(-b."balance") AS total_debt,
        COUNT(*) FILTER (WHERE b."lastPaymentAt" IS NULL OR b."lastPaymentAt" <= ${border}) AS overdue30,
        MAX(b."updatedAt") AS data_as_of
      FROM customer_balances b
      JOIN mirror_partners p
        ON p."tenantId" = b."tenantId" AND p."dataSourceId" = b."dataSourceId" AND p."externalId" = b."partnerId"
      WHERE b."tenantId" = ${tenantId} AND b."dataSourceId" = ${dataSourceId}
        AND b."balance" <= ${-DEBT_MIN} AND ${ANONYMOUS_SQL}
    `);
    return {
      ready: true,
      debtors: Number(r?.debtors ?? 0),
      totalDebt: Number(r?.total_debt ?? 0),
      overdue30: Number(r?.overdue30 ?? 0),
      dataAsOf: iso(r?.data_as_of ?? null),
    };
  }

  async detail(
    tenantId: string,
    sourceId: string | undefined,
    partnerId: number,
    q: DebtDetailQuery,
  ): Promise<DebtDetailDto> {
    const dataSourceId = await this.resolver.resolve(tenantId, sourceId);
    const partner = await this.prisma.mirrorPartner.findFirst({
      where: { tenantId, dataSourceId, externalId: partnerId },
      select: { displayName: true, name: true, phones: true },
    });
    if (!partner) throw new NotFoundException('Клієнта не знайдено');
    const base = {
      partnerId,
      name: partner.displayName ?? partner.name ?? '',
      phones: phonesOf(partner.phones),
    };
    const empty: DebtDetailDto = {
      ...base,
      ready: false,
      debt: 0,
      totalPurchased: 0,
      totalPaid: 0,
      totalReturned: 0,
      lastPaymentAt: null,
      daysSincePayment: null,
      level: 'never',
      rows: [],
      total: 0,
    };
    if (!(await this.isReady(tenantId, dataSourceId))) return empty;

    const page = Math.max(1, q.page ?? 1);
    const pageSize = Math.min(500, Math.max(1, q.pageSize ?? 100));
    const offset = (page - 1) * pageSize;

    const [summary] = await this.prisma.$queryRaw<SummaryRow[]>(Prisma.sql`
      SELECT
        COALESCE(SUM("sign" * "sum"), 0) AS balance,
        COALESCE(SUM("sum") FILTER (WHERE "operType" = 2), 0) AS "totalPurchased",
        COALESCE(SUM("sum") FILTER (WHERE "operType" = 4), 0) AS "totalPaid",
        COALESCE(SUM("sum") FILTER (WHERE "operType" = 11), 0) AS "totalReturned",
        MAX("dateTime") FILTER (WHERE "operType" = 4) AS "lastPaymentAt"
      FROM mirror_settlements
      WHERE "tenantId" = ${tenantId} AND "dataSourceId" = ${dataSourceId} AND "partnerId" = ${partnerId}
    `);

    const ledger = await this.prisma.$queryRaw<LedgerRow[]>(Prisma.sql`
      WITH l AS (
        SELECT
          s."externalId", s."dateTime", s."operType", s."docId", s."sum",
          SUM(s."sign" * s."sum") OVER (ORDER BY s."dateTime", s."externalId") AS balance_after
        FROM mirror_settlements s
        WHERE s."tenantId" = ${tenantId} AND s."dataSourceId" = ${dataSourceId} AND s."partnerId" = ${partnerId}
      )
      SELECT
        l."externalId" AS id,
        l."dateTime" AS at,
        l."operType" AS "operType",
        d."docNum" AS "docNum",
        l."sum" AS amount,
        l.balance_after AS "balanceAfter",
        COUNT(*) OVER() AS total_count
      FROM l
      LEFT JOIN mirror_documents d
        ON d."tenantId" = ${tenantId} AND d."dataSourceId" = ${dataSourceId} AND d."externalId" = l."docId"
      ORDER BY l."dateTime" DESC, l."externalId" DESC
      LIMIT ${pageSize} OFFSET ${offset}
    `);

    const lastPaymentAt = summary?.lastPaymentAt ?? null;
    const { days, level } = debtLevel(lastPaymentAt, kyivWallClockNow());
    const balance = Number(summary?.balance ?? 0);
    const rows: DebtLedgerRowDto[] = ledger.map((r) => {
      const { kind, label } = ledgerKind(Number(r.operType));
      return {
        id: String(r.id),
        at: r.at.toISOString(),
        kind,
        label,
        docNum: r.docNum === null ? null : String(r.docNum),
        amount: Number(r.amount),
        balanceAfter: Number(r.balanceAfter),
      };
    });
    return {
      ...base,
      ready: true,
      debt: Math.max(0, -balance),
      totalPurchased: Number(summary?.totalPurchased ?? 0),
      totalPaid: Number(summary?.totalPaid ?? 0),
      totalReturned: Number(summary?.totalReturned ?? 0),
      lastPaymentAt: iso(lastPaymentAt),
      daysSincePayment: days,
      level,
      rows,
      total: ledger.length ? Number(ledger[0]!.total_count) : 0,
    };
  }
}
