import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.module';
import { returnDocPredicateSql, saleDocPredicateSql } from './unipro/doc-sql';

/**
 * Денні агрегати по клієнтах (customer_daily_stats).
 *
 * Дорогий розрахунок (дедуп чек↔накладна, COGS по позиціях) виконується тут,
 * у фоні після синку, а не на кожен запит списку клієнтів. Список потім просто
 * сумує невелику таблицю за потрібний діапазон днів.
 */
@Injectable()
export class CustomerStatsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(CustomerStatsService.name);
  private readonly inFlight = new Map<string, Promise<void>>();
  private readonly dirty = new Set<string>();

  constructor(private readonly prisma: PrismaService) {}

  /** Первинне наповнення для джерел, у яких таблиця ще порожня. */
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
        const has = await this.prisma.customerDailyStat.findFirst({
          where: { tenantId: s.tenantId, dataSourceId: s.id },
          select: { day: true },
        });
        if (!has) await this.rebuild(s.tenantId, s.id);
      }
    } catch (e) {
      this.logger.error(`Backfill failed: ${(e as Error).message}`);
    }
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
      } while (this.dirty.has(key));
    })()
      .catch((e: Error) => {
        this.logger.error(`Customer stats rebuild failed: ${e.message}`, e.stack);
      })
      .finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, p);
    return p;
  }

  private async doRebuild(tenantId: string, dataSourceId: string): Promise<void> {
    const t0 = Date.now();
    const isSale = saleDocPredicateSql('d');
    const isReturn = returnDocPredicateSql('d');

    await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw(Prisma.sql`
          DELETE FROM customer_daily_stats
          WHERE "tenantId" = ${tenantId} AND "dataSourceId" = ${dataSourceId}
        `);
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO customer_daily_stats
            ("tenantId", "dataSourceId", "partnerExternalId", "day",
             "ordersCount", "salesSum", "returnsSum", "cogs", "firstSaleAt", "lastSaleAt")
          WITH doc_cogs AS (
            SELECT d."externalId" AS ext_doc_id,
                   SUM(i.qtty * COALESCE(NULLIF(i."priceIn", 0), g."priceIn", 0)) AS cogs
            FROM mirror_document_items i
            JOIN mirror_documents d
              ON d."tenantId" = i."tenantId"
              AND d."dataSourceId" = i."dataSourceId"
              AND d."externalId" = i."externalDocId"
            LEFT JOIN mirror_goods g
              ON g."tenantId" = i."tenantId"
              AND g."dataSourceId" = i."dataSourceId"
              AND g."externalId"::bigint = i."externalGoodId"
            WHERE i."tenantId" = ${tenantId}
              AND i."dataSourceId" = ${dataSourceId}
              AND ${isSale}
            GROUP BY d."externalId"
          )
          SELECT
            ${tenantId}, ${dataSourceId}, d."partnerId", d."dateTime"::date,
            (COUNT(*) FILTER (WHERE ${isSale}))::int,
            COALESCE(SUM(d."docSum") FILTER (WHERE ${isSale}), 0),
            COALESCE(SUM(d."docSum") FILTER (WHERE ${isReturn}), 0),
            COALESCE(SUM(dc.cogs) FILTER (WHERE ${isSale}), 0),
            MIN(d."dateTime") FILTER (WHERE ${isSale}),
            MAX(d."dateTime") FILTER (WHERE ${isSale})
          FROM mirror_documents d
          LEFT JOIN doc_cogs dc ON dc.ext_doc_id = d."externalId"
          WHERE d."tenantId" = ${tenantId}
            AND d."dataSourceId" = ${dataSourceId}
            AND d."partnerId" IS NOT NULL
            AND (${isSale} OR ${isReturn})
          GROUP BY d."partnerId", d."dateTime"::date
        `);
      },
      { timeout: 300_000, maxWait: 10_000 },
    );
    this.logger.log(`Customer stats rebuilt for ${dataSourceId} in ${Date.now() - t0}ms`);
  }
}
