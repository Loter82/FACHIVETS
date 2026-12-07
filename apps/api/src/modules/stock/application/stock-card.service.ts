import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  CustomerOrderDetailsDto,
  StockCardPeriod,
  StockGoodCardDto,
} from '@unipro-crm/shared-types';
import { PrismaService } from '@/prisma/prisma.module';
import { DataSourceResolverService } from '../../shared/data-source-resolver.service';
import { buildOrderDetails, PURCHASE_DOC_TYPES } from '../../shared/order-details';
import { docTypeLabel } from '../../shared/unipro/doc-types';
import { buildArrivals, type ArrivalLine } from './arrivals';
import { buildGoodCard, type GoodLine } from './good-card';

interface LineRow {
  doc_id: string;
  doc_num: bigint | null;
  doc_type: number;
  date_time: Date;
  doc_sum: number | null;
  description: string | null;
  store_name: string | null;
  customer_id: string | null;
  customer_name: string | null;
  is_return: boolean;
  qtty: number | null;
  sum: number | null;
  cogs: number | null;
  avg_cogs: number | null;
  estimated_qtty: number | null;
}

interface ArrivalRow {
  doc_id: string;
  doc_num: bigint | null;
  doc_type: number;
  date_time: Date;
  doc_sum: number | null;
  description: string | null;
  store_name: string | null;
  supplier_name: string | null;
  qtty: number | null;
  sum: number | null;
}

/** Картка товару: аналіз продажів і надходжень одного товару по всіх складах. */
@Injectable()
export class StockCardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resolver: DataSourceResolverService,
  ) {}

  async card(
    tenantId: string,
    sourceIdOverride: string | undefined,
    goodId: number,
    period: StockCardPeriod,
  ): Promise<StockGoodCardDto> {
    const dataSourceId = await this.resolver.resolve(tenantId, sourceIdOverride);

    const good = await this.prisma.mirrorGood.findFirst({
      where: { tenantId, dataSourceId, externalId: goodId },
    });
    if (!good) throw new NotFoundException('Товар не знайдено');

    const [group, stock, rows, arrivalRows] = await Promise.all([
      good.groupId !== null
        ? this.prisma.mirrorGoodsGroup.findFirst({
            where: { tenantId, dataSourceId, externalId: good.groupId },
            select: { name: true },
          })
        : Promise.resolve(null),
      this.prisma.mirrorStoreStock.aggregate({
        where: { tenantId, dataSourceId, goodId },
        _sum: { qtty: true },
      }),
      this.lines(tenantId, dataSourceId, goodId, good.priceIn ?? 0),
      this.arrivalLines(tenantId, dataSourceId, goodId),
    ]);

    const totalQtty = stock._sum.qtty ?? 0;
    const now = new Date();
    const { daysLeft, ...data } = buildGoodCard(rows, totalQtty, period, now);

    return {
      good: {
        goodId,
        name: good.nameFull ?? good.name ?? `Товар #${goodId}`,
        code: good.code,
        groupName: group?.name ?? null,
        unit: good.unitType,
        priceOut: good.priceOut ?? 0,
        totalQtty,
        daysLeft,
      },
      period,
      ...data,
      ...buildArrivals(arrivalRows, period, now),
    };
  }

  /** Документи продажу та повернення (є в sales_facts), прихід і повернення постачальнику. */
  async document(
    tenantId: string,
    sourceIdOverride: string | undefined,
    docId: string,
  ): Promise<CustomerOrderDetailsDto> {
    const dataSourceId = await this.resolver.resolve(tenantId, sourceIdOverride);
    const doc = await this.prisma.mirrorDocument.findFirst({
      where: { id: docId, tenantId, dataSourceId },
    });
    const allowed =
      doc !== null &&
      (PURCHASE_DOC_TYPES.includes(doc.docType)
        ? doc.state === 0
        : (await this.prisma.salesFact.findFirst({
            where: { tenantId, dataSourceId, docExternalId: doc.externalId },
            select: { docExternalId: true },
          })) !== null);
    if (!doc || !allowed) throw new NotFoundException('Документ не знайдено');
    return buildOrderDetails(this.prisma, doc);
  }

  /** Рядок на кожен проведений прихід або повернення постачальнику з цим товаром. */
  private async arrivalLines(
    tenantId: string,
    dataSourceId: string,
    goodId: number,
  ): Promise<ArrivalLine[]> {
    const rows = await this.prisma.$queryRaw<ArrivalRow[]>(Prisma.sql`
      SELECT
        d."id"                              AS doc_id,
        d."docNum"                          AS doc_num,
        d."docType"                         AS doc_type,
        d."dateTime"                        AS date_time,
        d."docSum"                          AS doc_sum,
        d."description"                     AS description,
        st."name"                           AS store_name,
        COALESCE(p."displayName", p."name") AS supplier_name,
        SUM(i."qtty")                       AS qtty,
        SUM(i."sum")                        AS sum
      FROM mirror_document_items i
      JOIN mirror_documents d
        ON d."tenantId" = i."tenantId"
       AND d."dataSourceId" = i."dataSourceId"
       AND d."externalId" = i."externalDocId"
      LEFT JOIN mirror_stores st
        ON st."tenantId" = d."tenantId"
       AND st."dataSourceId" = d."dataSourceId"
       AND st."externalId" = d."storeId"
      LEFT JOIN mirror_partners p
        ON p."tenantId" = d."tenantId"
       AND p."dataSourceId" = d."dataSourceId"
       AND p."externalId" = d."partnerId"
       AND d."partnerId" > 0
      WHERE i."tenantId" = ${tenantId}
        AND i."dataSourceId" = ${dataSourceId}
        AND i."externalGoodId" = ${BigInt(goodId)}
        AND d."state" = 0
        AND d."docType" IN (${Prisma.join([...PURCHASE_DOC_TYPES])})
      GROUP BY d."id", d."docNum", d."docType", d."dateTime", d."docSum", d."description",
               st."name", p."displayName", p."name"
    `);

    return rows.map((r) => ({
      doc: {
        id: r.doc_id,
        docNum: r.doc_num?.toString() ?? null,
        docTypeLabel: docTypeLabel(r.doc_type),
        dateTime: r.date_time.toISOString(),
        docSum: r.doc_sum ?? 0,
        storeName: r.store_name,
        description: r.description,
      },
      dateTime: r.date_time,
      isReturn: r.doc_type === 6,
      supplierName: r.supplier_name,
      qtty: r.qtty ?? 0,
      sum: r.sum ?? 0,
    }));
  }

  /**
   * Рядок на кожен документ із цим товаром. Дублі «чек + накладна» вже
   * відсіяні в sales_facts; sales_item_facts не годиться, бо без повернень.
   */
  private async lines(
    tenantId: string,
    dataSourceId: string,
    goodId: number,
    goodPriceIn: number,
  ): Promise<GoodLine[]> {
    const rows = await this.prisma.$queryRaw<LineRow[]>(Prisma.sql`
      WITH per_doc AS (
        SELECT
          i."externalDocId"                                              AS doc_external_id,
          SUM(i."qtty")                                                  AS qtty,
          SUM(i."sum")                                                   AS sum,
          SUM(i."qtty" * COALESCE(NULLIF(i."priceIn", 0), ${goodPriceIn}::float8)) AS cogs,
          -- NULL, поки не кожна позиція документа має порахований запис.
          CASE WHEN COUNT(c."itemExternalId") = COUNT(*) THEN SUM(c."cogs") END AS avg_cogs,
          COALESCE(SUM(c."qtty") FILTER (WHERE c."estimated"), 0)         AS estimated_qtty
        FROM mirror_document_items i
        LEFT JOIN item_avg_costs c
          ON c."tenantId" = i."tenantId"
         AND c."dataSourceId" = i."dataSourceId"
         AND c."itemExternalId" = i."externalId"
         AND c."docExternalId" = i."externalDocId"
         AND c."goodExternalId" = i."externalGoodId"
        WHERE i."tenantId" = ${tenantId}
          AND i."dataSourceId" = ${dataSourceId}
          AND i."externalGoodId" = ${BigInt(goodId)}
        GROUP BY i."externalDocId"
      )
      SELECT
        d."id"                                  AS doc_id,
        d."docNum"                              AS doc_num,
        d."docType"                             AS doc_type,
        f."dateTime"                            AS date_time,
        d."docSum"                              AS doc_sum,
        d."description"                         AS description,
        st."name"                               AS store_name,
        p."id"                                  AS customer_id,
        COALESCE(p."displayName", p."name")     AS customer_name,
        (f."kind" = 'RETURN')                   AS is_return,
        pd.qtty,
        pd.sum,
        pd.cogs,
        pd.avg_cogs,
        pd.estimated_qtty
      FROM per_doc pd
      JOIN sales_facts f
        ON f."tenantId" = ${tenantId}
       AND f."dataSourceId" = ${dataSourceId}
       AND f."docExternalId" = pd.doc_external_id
      JOIN mirror_documents d
        ON d."tenantId" = ${tenantId}
       AND d."dataSourceId" = ${dataSourceId}
       AND d."externalId" = pd.doc_external_id
      LEFT JOIN mirror_stores st
        ON st."tenantId" = ${tenantId}
       AND st."dataSourceId" = ${dataSourceId}
       AND st."externalId" = f."storeId"
      LEFT JOIN mirror_partners p
        ON p."tenantId" = ${tenantId}
       AND p."dataSourceId" = ${dataSourceId}
       AND p."externalId" = f."partnerExternalId"
       AND f."partnerExternalId" > 0
    `);

    return rows.map((r) => ({
      doc: {
        id: r.doc_id,
        docNum: r.doc_num?.toString() ?? null,
        docTypeLabel: docTypeLabel(r.doc_type),
        dateTime: r.date_time.toISOString(),
        docSum: r.doc_sum ?? 0,
        storeName: r.store_name,
        description: r.description,
      },
      dateTime: r.date_time,
      isReturn: r.is_return,
      customerId: r.customer_id,
      customerName: r.customer_name,
      qtty: r.qtty ?? 0,
      sum: r.sum ?? 0,
      cogs: r.cogs ?? 0,
      avgCogs: r.avg_cogs,
      estimatedQtty: r.estimated_qtty ?? 0,
    }));
  }
}
