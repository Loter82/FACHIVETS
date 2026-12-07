import { Prisma } from '@prisma/client';

/**
 * Собівартість у фактах: ковзна середня з item_avg_costs і згортки поверх неї.
 * Викликається з обох перебудов (фактів і середньої) всередині їхніх транзакцій.
 */

/** Обидві перебудови пишуть ті самі таблиці, тому для одного джерела йдуть по черзі. */
export async function lockSource(
  tx: Prisma.TransactionClient,
  tenantId: string,
  dataSourceId: string,
): Promise<void> {
  await tx.$executeRaw(Prisma.sql`
    SELECT pg_advisory_xact_lock(hashtext(${`${tenantId}:${dataSourceId}`}))`);
}

/**
 * Ставить середню в позиції (у повернень з мінусом). Позиція, якої середня ще
 * не бачила (щойно синхронізована), тимчасово лишається зі старою ціною.
 */
async function applyAverageCosts(
  tx: Prisma.TransactionClient,
  tenantId: string,
  dataSourceId: string,
): Promise<void> {
  await tx.$executeRaw(Prisma.sql`
    UPDATE sales_item_facts s
    SET cogs = CASE WHEN f.kind = 'RETURN' THEN -c.cogs ELSE c.cogs END
    FROM item_avg_costs c, sales_facts f
    WHERE s."tenantId" = ${tenantId}
      AND s."dataSourceId" = ${dataSourceId}
      AND c."tenantId" = s."tenantId"
      AND c."dataSourceId" = s."dataSourceId"
      AND c."itemExternalId" = s."itemExternalId"
      AND c."docExternalId" = s."docExternalId"
      AND c."goodExternalId" = s."goodExternalId"
      AND f."tenantId" = s."tenantId"
      AND f."dataSourceId" = s."dataSourceId"
      AND f."docExternalId" = s."docExternalId"
  `);
}

/** Переносить середню в позиції та заново згортає документи й дні клієнтів. */
export async function costFacts(
  tx: Prisma.TransactionClient,
  tenantId: string,
  dataSourceId: string,
): Promise<void> {
  await applyAverageCosts(tx, tenantId, dataSourceId);

  // Собівартість і кількість — з позицій у документ (у повернень додатні, як і docSum).
  await tx.$executeRaw(Prisma.sql`
    UPDATE sales_facts f
    SET cogs = CASE WHEN f.kind = 'RETURN' THEN ABS(a.cogs) ELSE a.cogs END,
        "itemsQty" = CASE WHEN f.kind = 'RETURN' THEN ABS(a.qty) ELSE a.qty END
    FROM (
      SELECT "docExternalId", SUM(cogs) AS cogs, SUM(qtty) AS qty
      FROM sales_item_facts
      WHERE "tenantId" = ${tenantId} AND "dataSourceId" = ${dataSourceId}
      GROUP BY "docExternalId"
    ) a
    WHERE f."tenantId" = ${tenantId}
      AND f."dataSourceId" = ${dataSourceId}
      AND f."docExternalId" = a."docExternalId"
  `);

  // Денний роллап по клієнтах (для списку клієнтів).
  await tx.$executeRaw(Prisma.sql`
    DELETE FROM customer_daily_stats WHERE "tenantId" = ${tenantId} AND "dataSourceId" = ${dataSourceId}`);
  await tx.$executeRaw(Prisma.sql`
    INSERT INTO customer_daily_stats
      ("tenantId", "dataSourceId", "partnerExternalId", "day",
       "ordersCount", "salesSum", "returnsSum", "cogs", "firstSaleAt", "lastSaleAt")
    SELECT
      ${tenantId}, ${dataSourceId}, "partnerExternalId", "dateTime"::date,
      (COUNT(*) FILTER (WHERE kind <> 'RETURN'))::int,
      COALESCE(SUM("docSum") FILTER (WHERE kind <> 'RETURN'), 0),
      COALESCE(SUM("docSum") FILTER (WHERE kind = 'RETURN'), 0),
      -- Собівартість нетто: повернутий товар віднімається.
      COALESCE(SUM(CASE WHEN kind = 'RETURN' THEN -cogs ELSE cogs END), 0),
      MIN("dateTime") FILTER (WHERE kind <> 'RETURN'),
      MAX("dateTime") FILTER (WHERE kind <> 'RETURN')
    FROM sales_facts
    WHERE "tenantId" = ${tenantId}
      AND "dataSourceId" = ${dataSourceId}
      AND "partnerExternalId" IS NOT NULL
    GROUP BY "partnerExternalId", "dateTime"::date
  `);
}
