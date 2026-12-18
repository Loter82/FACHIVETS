import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.module';
import { averageCost, type MoveKind, type StockMove } from './average-cost';
import { costFacts, lockSource } from './facts-cost';
import { analyzeTables, applyFactDiff, type FactTable, shadowTables } from './facts-diff';

const FACT_TABLES: FactTable[] = ['sales_facts', 'sales_item_facts', 'customer_daily_stats'];

const ARRIVAL_DOC_TYPE = 1;
/** Списання (3) і тип 12 (за звіркою — видаток). */
const OUT_DOC_TYPES = [3, 12];
const GOODS_BATCH = 500;
/** Postgres приймає не більше 32767 параметрів на запит: 3000 рядків × 8 = 24000. */
const INSERT_BATCH = 3000;

interface MoveRow {
  good_id: bigint;
  item_id: bigint;
  doc_id: bigint;
  date_time: Date;
  doc_type: number;
  fact_kind: string | null;
  qtty: number;
  sum: number;
}

/** Як рядок документа рухає залишок; null — не враховується. */
export function moveKind(docType: number, factKind: string | null): MoveKind | null {
  if (factKind === 'RETURN') return 'CUSTOMER_RETURN';
  if (factKind !== null) return 'SALE';
  if (docType === ARRIVAL_DOC_TYPE) return 'ARRIVAL';
  return OUT_DOC_TYPES.includes(docType) ? 'OUT' : null;
}

/**
 * Перебудова item_avg_costs і перенесення середньої у факти, з яких читають
 * дашборд і клієнти. Усе в одній транзакції: при збої лишаються попередні цифри.
 */
@Injectable()
export class AverageCostService {
  private readonly logger = new Logger(AverageCostService.name);
  private readonly inFlight = new Map<string, Promise<void>>();
  private readonly dirty = new Set<string>();

  constructor(private readonly prisma: PrismaService) {}

  /** Одночасні виклики згортаються в один наступний прохід. Не відхиляється. */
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
        this.logger.error(`Average cost rebuild failed: ${e.message}`, e.stack);
      })
      .finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, p);
    return p;
  }

  private async doRebuild(tenantId: string, dataSourceId: string): Promise<void> {
    const t0 = Date.now();

    // Товари, які мають продажі або повернення.
    const goods = await this.prisma.$queryRaw<Array<{ good_id: bigint }>>(Prisma.sql`
      SELECT "goodExternalId" AS good_id
      FROM sales_item_facts
      WHERE "tenantId" = ${tenantId} AND "dataSourceId" = ${dataSourceId}
      UNION
      SELECT i."externalGoodId" AS good_id
      FROM sales_facts f
      JOIN mirror_document_items i
        ON i."tenantId" = f."tenantId"
       AND i."dataSourceId" = f."dataSourceId"
       AND i."externalDocId" = f."docExternalId"
      WHERE f."tenantId" = ${tenantId}
        AND f."dataSourceId" = ${dataSourceId}
        AND f."kind" = 'RETURN'
    `);

    const costs: Prisma.ItemAvgCostCreateManyInput[] = [];
    for (let at = 0; at < goods.length; at += GOODS_BATCH) {
      const ids = goods.slice(at, at + GOODS_BATCH).map((g) => g.good_id);
      costs.push(...(await this.costBatch(tenantId, dataSourceId, ids)));
    }

    // Читачі бачать або старий, або новий зріз.
    await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = 0`);
        await lockSource(tx, tenantId, dataSourceId);
        // Усе рахуємо у тимчасових копіях (без запису на диск); факти копіюємо,
        // бо costFacts їх оновлює. У кінці у справжні таблиці йде лише різниця.
        await shadowTables(tx, ['item_avg_costs'], tenantId, dataSourceId, false);
        await shadowTables(tx, FACT_TABLES, tenantId, dataSourceId, true);
        for (let at = 0; at < costs.length; at += INSERT_BATCH) {
          const rows = costs.slice(at, at + INSERT_BATCH).map(
            (c) => Prisma.sql`(${c.tenantId}, ${c.dataSourceId}, ${c.itemExternalId},
              ${c.docExternalId}, ${c.goodExternalId}, ${c.qtty}, ${c.cogs}, ${c.estimated ?? false})`,
          );
          // Без префікса схеми: це тимчасова копія item_avg_costs.
          await tx.$executeRaw(Prisma.sql`
            INSERT INTO item_avg_costs ("tenantId", "dataSourceId", "itemExternalId",
              "docExternalId", "goodExternalId", "qtty", "cogs", "estimated")
            VALUES ${Prisma.join(rows)}`);
        }
        await analyzeTables(tx, ['item_avg_costs']);
        await costFacts(tx, tenantId, dataSourceId);
        await applyFactDiff(tx, ['item_avg_costs', ...FACT_TABLES], tenantId, dataSourceId);
      },
      { timeout: 300_000, maxWait: 10_000 },
    );

    const estimated = costs.filter((c) => c.estimated).length;
    this.logger.log(
      `Average costs rebuilt for ${dataSourceId}: ${costs.length} lines, ` +
        `${estimated} estimated, ${Date.now() - t0}ms`,
    );
  }

  private async costBatch(
    tenantId: string,
    dataSourceId: string,
    goodIds: bigint[],
  ): Promise<Prisma.ItemAvgCostCreateManyInput[]> {
    const [rows, goods] = await Promise.all([
      this.prisma.$queryRaw<MoveRow[]>(Prisma.sql`
        SELECT
          i."externalGoodId" AS good_id,
          i."externalId"     AS item_id,
          i."externalDocId"  AS doc_id,
          d."dateTime"       AS date_time,
          d."docType"        AS doc_type,
          f."kind"           AS fact_kind,
          i."qtty"           AS qtty,
          i."sum"            AS sum
        FROM mirror_document_items i
        JOIN mirror_documents d
          ON d."tenantId" = i."tenantId"
         AND d."dataSourceId" = i."dataSourceId"
         AND d."externalId" = i."externalDocId"
        LEFT JOIN sales_facts f
          ON f."tenantId" = d."tenantId"
         AND f."dataSourceId" = d."dataSourceId"
         AND f."docExternalId" = d."externalId"
        WHERE i."tenantId" = ${tenantId}
          AND i."dataSourceId" = ${dataSourceId}
          AND i."externalGoodId" IN (${Prisma.join(goodIds)})
          AND d."state" = 0
          AND (
            d."docType" IN (${Prisma.join([ARRIVAL_DOC_TYPE, ...OUT_DOC_TYPES])})
            OR f."docExternalId" IS NOT NULL
          )
      `),
      this.prisma.mirrorGood.findMany({
        where: { tenantId, dataSourceId, externalId: { in: goodIds.map(Number) } },
        select: { externalId: true, priceIn: true },
      }),
    ]);

    const fallback = new Map(goods.map((g) => [BigInt(g.externalId), g.priceIn ?? 0]));
    const movesByGood = new Map<bigint, StockMove[]>();
    for (const r of rows) {
      const kind = moveKind(r.doc_type, r.fact_kind);
      if (!kind) continue;
      let moves = movesByGood.get(r.good_id);
      if (!moves) movesByGood.set(r.good_id, (moves = []));
      moves.push({
        itemId: r.item_id,
        docId: r.doc_id,
        dateTime: r.date_time,
        kind,
        qtty: r.qtty,
        sum: r.sum,
      });
    }

    const result: Prisma.ItemAvgCostCreateManyInput[] = [];
    for (const [goodExternalId, moves] of movesByGood) {
      for (const line of averageCost(moves, fallback.get(goodExternalId) ?? 0)) {
        result.push({
          tenantId,
          dataSourceId,
          itemExternalId: line.itemId,
          docExternalId: line.docId,
          goodExternalId,
          qtty: line.qtty,
          cogs: line.cogs,
          estimated: line.estimated,
        });
      }
    }
    return result;
  }
}
