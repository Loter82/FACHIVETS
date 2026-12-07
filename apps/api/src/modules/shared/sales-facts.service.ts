import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.module';
import { AverageCostService } from './average-cost.service';
import { returnDocPredicateSql, saleDocPredicateSql } from './unipro/doc-sql';
import { WHOLESALE_DOC_TYPE } from './unipro/doc-types';

/**
 * Факти продажів (sales_facts / sales_item_facts) + роллап customer_daily_stats.
 *
 * Дорога логіка (класифікація, дедуп чек↔накладна, собівартість по позиціях)
 * виконується тут один раз у фоні після синку. Усі екрани (дашборд, клієнти,
 * місячна динаміка) читають вузькі індексовані таблиці без JOIN-ів та EXISTS.
 */
@Injectable()
export class SalesFactsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SalesFactsService.name);
  private readonly inFlight = new Map<string, Promise<void>>();
  private readonly dirty = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly averageCosts: AverageCostService,
  ) {}

  /** Наповнення при старті для джерел, у яких факти порожні або застарілі. */
  onApplicationBootstrap(): void {
    setTimeout(() => void this.backfill(), 10_000);
  }

  private async backfill(): Promise<void> {
    try {
      const sources = await this.prisma.dataSource.findMany({
        where: { type: 'UNIPRO_MSSQL' },
        select: { id: true, tenantId: true },
      });
      for (const s of sources) {
        const has = await this.prisma.salesFact.findFirst({
          where: { tenantId: s.tenantId, dataSourceId: s.id },
          select: { docExternalId: true },
        });
        if (!has || (await this.hasUncountedReturns(s.tenantId, s.id))) {
          await this.rebuild(s.tenantId, s.id);
          continue;
        }
        const costed = await this.prisma.itemAvgCost.findFirst({
          where: { tenantId: s.tenantId, dataSourceId: s.id },
          select: { itemExternalId: true },
        });
        if (!costed) await this.averageCosts.rebuild(s.tenantId, s.id);
      }
    } catch (e) {
      this.logger.error(`Backfill failed: ${(e as Error).message}`);
    }
  }

  /** Факти пораховані старою логікою: позицій якогось повернення в них немає. */
  private async hasUncountedReturns(tenantId: string, dataSourceId: string): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<unknown[]>(Prisma.sql`
      SELECT d."externalId"
      FROM mirror_documents d
      WHERE d."tenantId" = ${tenantId}
        AND d."dataSourceId" = ${dataSourceId}
        AND ${returnDocPredicateSql('d')}
        AND EXISTS (
          SELECT 1 FROM mirror_document_items i
          WHERE i."tenantId" = d."tenantId"
            AND i."dataSourceId" = d."dataSourceId"
            AND i."externalDocId" = d."externalId"
        )
        AND NOT EXISTS (
          SELECT 1 FROM sales_item_facts s
          WHERE s."tenantId" = d."tenantId"
            AND s."dataSourceId" = d."dataSourceId"
            AND s."docExternalId" = d."externalId"
        )
      LIMIT 1
    `);
    return rows.length > 0;
  }

  /**
   * Повна перебудова для джерела. Одночасні виклики згортаються: якщо
   * перебудова вже йде, після неї запускається ще одна (дані могли змінитись).
   */
  rebuild(tenantId: string, dataSourceId: string): Promise<void> {
    const key = `${tenantId}:${dataSourceId}`;
    const running = this.inFlight.get(key);
    if (running) {
      this.dirty.add(key);
      return running;
    }
    const p = (async () => {
      do {
        this.dirty.delete(key);
        await this.doRebuild(tenantId, dataSourceId);
        // Не чекаємо: середня рахується окремо і не затримує факти.
        void this.averageCosts.rebuild(tenantId, dataSourceId);
      } while (this.dirty.has(key));
    })()
      .catch((e: Error) => {
        this.logger.error(`Sales facts rebuild failed: ${e.message}`, e.stack);
      })
      .finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, p);
    return p;
  }

  private async doRebuild(tenantId: string, dataSourceId: string): Promise<void> {
    const t0 = Date.now();
    const isSale = saleDocPredicateSql('d');
    const isReturn = returnDocPredicateSql('d');

    // Усе в одній транзакції: читачі бачать або старий, або новий зріз (MVCC).
    await this.prisma.$transaction(
      async (tx) => {
        // Ліміт statement_timeout на рівні ролі/пулера ріже довгі INSERT…SELECT.
        await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = 0`);
        await tx.$executeRaw(Prisma.sql`
          DELETE FROM sales_item_facts WHERE "tenantId" = ${tenantId} AND "dataSourceId" = ${dataSourceId}`);
        await tx.$executeRaw(Prisma.sql`
          DELETE FROM sales_facts WHERE "tenantId" = ${tenantId} AND "dataSourceId" = ${dataSourceId}`);
        await tx.$executeRaw(Prisma.sql`
          DELETE FROM customer_daily_stats WHERE "tenantId" = ${tenantId} AND "dataSourceId" = ${dataSourceId}`);

        // 1) Документи: класифікація + дедуп (єдине місце з дорогим предикатом).
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO sales_facts
            ("tenantId", "dataSourceId", "docExternalId", "partnerExternalId", "storeId",
             "dateTime", "kind", "docSum")
          SELECT
            ${tenantId}, ${dataSourceId}, d."externalId", d."partnerId", d."storeId", d."dateTime",
            CASE
              WHEN ${isReturn} THEN 'RETURN'
              WHEN d."docType" = ${WHOLESALE_DOC_TYPE} THEN 'WHOLESALE'
              ELSE 'RETAIL'
            END,
            -- Повернення зберігаємо додатним: звіти самі його віднімають.
            CASE WHEN ${isReturn} THEN ABS(COALESCE(d."docSum", 0)) ELSE COALESCE(d."docSum", 0) END
          FROM mirror_documents d
          WHERE d."tenantId" = ${tenantId}
            AND d."dataSourceId" = ${dataSourceId}
            AND (${isSale} OR ${isReturn})
        `);

        // 2) Позиції зарахованих продажів і повернень (повернення з мінусом, щоб
        // суми по товарах виходили нетто); фільтр через готові факти (без EXISTS).
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO sales_item_facts
            ("tenantId", "dataSourceId", "itemExternalId", "docExternalId", "partnerExternalId",
             "dateTime", "goodExternalId", "qtty", "revenue", "cogs")
          SELECT
            ${tenantId}, ${dataSourceId}, i."externalId", i."externalDocId", f."partnerExternalId",
            f."dateTime", i."externalGoodId",
            CASE WHEN f.kind = 'RETURN' THEN -ABS(i.qtty) ELSE i.qtty END,
            CASE WHEN f.kind = 'RETURN' THEN -ABS(i.sum) ELSE i.sum END,
            CASE WHEN f.kind = 'RETURN' THEN -1 * ABS(i.qtty * COALESCE(NULLIF(i."priceIn", 0), g."priceIn", 0))
                 ELSE i.qtty * COALESCE(NULLIF(i."priceIn", 0), g."priceIn", 0) END
          FROM mirror_document_items i
          JOIN sales_facts f
            ON f."tenantId" = i."tenantId"
            AND f."dataSourceId" = i."dataSourceId"
            AND f."docExternalId" = i."externalDocId"
          LEFT JOIN mirror_goods g
            ON g."tenantId" = i."tenantId"
            AND g."dataSourceId" = i."dataSourceId"
            AND g."externalId"::bigint = i."externalGoodId"
          WHERE i."tenantId" = ${tenantId}
            AND i."dataSourceId" = ${dataSourceId}
        `);

        // 3) Собівартість і кількість — з позицій у документ (у повернень додатні,
        // як і docSum).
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

        // 4) Денний роллап по клієнтах (для списку клієнтів).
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
      },
      { timeout: 300_000, maxWait: 10_000 },
    );
    this.logger.log(`Sales facts rebuilt for ${dataSourceId} in ${Date.now() - t0}ms`);
  }
}
