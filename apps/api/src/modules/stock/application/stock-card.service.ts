import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  CustomerOrderDetailsDto,
  StockCardPeriod,
  StockGoodCardDto,
} from '@unipro-crm/shared-types';
import { PrismaService } from '@/prisma/prisma.module';
import { DataSourceResolverService } from '../../shared/data-source-resolver.service';
import { buildOrderDetails } from '../../shared/order-details';
import { docTypeLabel } from '../../shared/unipro/doc-types';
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

/** Картка товару: аналіз продажів одного товару по всіх складах. */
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

    const [group, stock, rows] = await Promise.all([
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
    ]);

    const totalQtty = stock._sum.qtty ?? 0;
    const { daysLeft, ...data } = buildGoodCard(rows, totalQtty, period, new Date());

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
    };
  }

  /** Лише документи продажу та повернення (ті, що є в sales_facts). */
  async document(
    tenantId: string,
    sourceIdOverride: string | undefined,
    docId: string,
  ): Promise<CustomerOrderDetailsDto> {
    const dataSourceId = await this.resolver.resolve(tenantId, sourceIdOverride);
    const doc = await this.prisma.mirrorDocument.findFirst({
      where: { id: docId, tenantId, dataSourceId },
    });
    const fact = doc
      ? await this.prisma.salesFact.findFirst({
          where: { tenantId, dataSourceId, docExternalId: doc.externalId },
          select: { docExternalId: true },
        })
      : null;
    if (!doc || !fact) throw new NotFoundException('Документ не знайдено');
    return buildOrderDetails(this.prisma, doc);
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
