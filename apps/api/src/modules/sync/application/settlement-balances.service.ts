import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.module';

/** Клієнтів на один SQL-запит: тримає параметри в межах і транзакції короткими. */
const PARTNER_CHUNK = 200;

/**
 * Зведені баланси клієнтів (customer_balances) із журналу розрахунків.
 * Перерахунок іде лише для клієнтів, чиї рядки змінилися, тож навантаження на базу мінімальне.
 */
@Injectable()
export class SettlementBalancesService {
  constructor(private readonly prisma: PrismaService) {}

  async recompute(tenantId: string, dataSourceId: string, partnerIds: number[]): Promise<void> {
    const ids = [...new Set(partnerIds)];
    for (let i = 0; i < ids.length; i += PARTNER_CHUNK) {
      const part = ids.slice(i, i + PARTNER_CHUNK);
      await this.run(tenantId, dataSourceId, part);
    }
  }

  async recomputeAll(tenantId: string, dataSourceId: string): Promise<void> {
    await this.run(tenantId, dataSourceId, null);
  }

  /** @param partnerIds кого перерахувати; `null` означає всіх клієнтів джерела. */
  private async run(tenantId: string, dataSourceId: string, partnerIds: number[] | null): Promise<void> {
    const inSettlements = partnerIds ? Prisma.sql`AND "partnerId" IN (${Prisma.join(partnerIds)})` : Prisma.empty;
    const inBalances = partnerIds ? Prisma.sql`AND b."partnerId" IN (${Prisma.join(partnerIds)})` : Prisma.empty;
    await this.prisma.$executeRaw(Prisma.sql`
      INSERT INTO customer_balances (
        "tenantId", "dataSourceId", "partnerId", "balance",
        "lastPaymentAt", "lastPaymentSum", "lastPurchaseAt",
        "purchasesCount", "paymentsCount", "updatedAt"
      )
      SELECT
        "tenantId", "dataSourceId", "partnerId",
        SUM("sign" * "sum"),
        MAX("dateTime") FILTER (WHERE "operType" = 4),
        (ARRAY_AGG("sum" ORDER BY "dateTime" DESC, "externalId" DESC) FILTER (WHERE "operType" = 4))[1],
        MAX("dateTime") FILTER (WHERE "operType" = 2),
        COUNT(*) FILTER (WHERE "operType" = 2),
        COUNT(*) FILTER (WHERE "operType" = 4),
        NOW()
      FROM mirror_settlements
      WHERE "tenantId" = ${tenantId} AND "dataSourceId" = ${dataSourceId}
        ${inSettlements}
      GROUP BY "tenantId", "dataSourceId", "partnerId"
      ON CONFLICT ("tenantId", "dataSourceId", "partnerId") DO UPDATE SET
        "balance" = EXCLUDED."balance",
        "lastPaymentAt" = EXCLUDED."lastPaymentAt",
        "lastPaymentSum" = EXCLUDED."lastPaymentSum",
        "lastPurchaseAt" = EXCLUDED."lastPurchaseAt",
        "purchasesCount" = EXCLUDED."purchasesCount",
        "paymentsCount" = EXCLUDED."paymentsCount",
        "updatedAt" = EXCLUDED."updatedAt"
    `);
    // Клієнти, у яких журнал порожній (рядки видалено в Unipro), залишають баланс «0» без запису.
    await this.prisma.$executeRaw(Prisma.sql`
      DELETE FROM customer_balances b
      WHERE b."tenantId" = ${tenantId} AND b."dataSourceId" = ${dataSourceId}
        ${inBalances}
        AND NOT EXISTS (
          SELECT 1 FROM mirror_settlements s
          WHERE s."tenantId" = b."tenantId" AND s."dataSourceId" = b."dataSourceId"
            AND s."partnerId" = b."partnerId"
        )
    `);
  }
}
