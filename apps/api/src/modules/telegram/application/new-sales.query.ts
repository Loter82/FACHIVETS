import { Prisma } from '@prisma/client';
import type { PrismaService } from '@/prisma/prisma.module';
import type { SaleLine } from './sale-message';

export interface NewSale {
  documentExternalId: bigint;
  partnerName: string | null;
  dateTime: Date;
  total: number;
  lines: SaleLine[];
}

interface DocRow {
  externalId: bigint;
  dateTime: Date;
  docSum: number | null;
  partnerName: string | null;
}

interface ItemRow {
  externalDocId: bigint;
  externalGoodId: bigint;
  qtty: number;
  sum: number;
  goodName: string | null;
}

/**
 * Спільні умови «це продаж» для стрічки персоналу й чеків клієнтам. Правило дедупу
 * чек↔видаткова тут власне й свідомо відрізняється від дашбордного (saleDocPredicateSql):
 * у даних Unipro поширені treeId '.' і transactId 0, які дашборд вважає спільними, тож для
 * стрічки вони не є ознакою пари. Беремо лише документи з позиціями: у даних усі чеки й
 * порожні накладні мають itemsCount=0 і є платежами/чернетками, а не продажами. Документ
 * має «відлежатись» хвилину, щоб недописаний у Unipro запис встиг перезаписатись синком.
 */
function saleConditions(tenantId: string, dataSourceId: string): Prisma.Sql {
  return Prisma.sql`
        d."tenantId" = ${tenantId}
        AND d."dataSourceId" = ${dataSourceId}
        AND d."state" = 0
        AND d."docType" IN (2, 4)
        AND d."itemsCount" > 0
        AND d."createdAt" < now() - interval '1 minute'
        AND NOT (
          d."docType" = 4 AND (
            (
              d."treeId" IS NOT NULL AND d."treeId" NOT IN ('', '.') AND EXISTS (
                SELECT 1 FROM mirror_documents w
                WHERE w."tenantId" = d."tenantId" AND w."dataSourceId" = d."dataSourceId"
                  AND w."docType" = 2 AND w."state" = 0 AND w."treeId" = d."treeId"
              )
            )
            OR (
              d."transactId" IS NOT NULL AND d."transactId" <> 0 AND EXISTS (
                SELECT 1 FROM mirror_documents w
                WHERE w."tenantId" = d."tenantId" AND w."dataSourceId" = d."dataSourceId"
                  AND w."docType" = 2 AND w."state" = 0 AND w."transactId" = d."transactId"
              )
            )
          )
        )`;
}

async function selectSales(
  prisma: PrismaService,
  tenantId: string,
  dataSourceId: string,
  extra: Prisma.Sql,
  order: Prisma.Sql,
  limit: number,
): Promise<NewSale[]> {
  const docs = await prisma.$queryRaw<DocRow[]>(Prisma.sql`
    SELECT d."externalId", d."dateTime", d."docSum",
           COALESCE(p."displayName", p."name") AS "partnerName"
    FROM mirror_documents d
    LEFT JOIN mirror_partners p
      ON p."tenantId" = d."tenantId" AND p."dataSourceId" = d."dataSourceId"
     AND p."externalId" = d."partnerId"
    WHERE ${saleConditions(tenantId, dataSourceId)}
      AND ${extra}
    ORDER BY ${order}
    LIMIT ${Prisma.raw(String(Math.trunc(limit)))}
  `);
  if (docs.length === 0) return [];

  const ids = docs.map((d) => d.externalId);
  const items = await prisma.$queryRaw<ItemRow[]>(Prisma.sql`
    SELECT i."externalDocId", i."externalGoodId", i."qtty", i."sum", g."name" AS "goodName"
    FROM mirror_document_items i
    LEFT JOIN mirror_goods g
      ON g."tenantId" = i."tenantId" AND g."dataSourceId" = i."dataSourceId"
     AND g."externalId" = i."externalGoodId"
    WHERE i."tenantId" = ${tenantId}
      AND i."dataSourceId" = ${dataSourceId}
      AND i."externalDocId" IN (${Prisma.join(ids)})
    ORDER BY i."externalDocId", i."posId" NULLS LAST, i."externalId"
  `);

  const byDoc = new Map<string, SaleLine[]>();
  for (const it of items) {
    const key = String(it.externalDocId);
    const list = byDoc.get(key) ?? [];
    list.push({
      name: it.goodName?.trim() || `Товар №${it.externalGoodId}`,
      qtty: Number(it.qtty),
      sum: Number(it.sum),
    });
    byDoc.set(key, list);
  }

  return docs.map((d) => ({
    documentExternalId: d.externalId,
    partnerName: d.partnerName,
    dateTime: d.dateTime,
    total: Number(d.docSum ?? 0),
    lines: byDoc.get(String(d.externalId)) ?? [],
  }));
}

/** Нові (ще не надіслані персоналу) продажі джерела, від найстаріших. */
export async function findNewSales(
  prisma: PrismaService,
  tenantId: string,
  dataSourceId: string,
  baselineAt: Date,
  limit: number,
): Promise<NewSale[]> {
  return selectSales(
    prisma,
    tenantId,
    dataSourceId,
    Prisma.sql`
      d."createdAt" >= ${baselineAt}
      AND d."dateTime" > now() - interval '1 day'
      AND lower(btrim(COALESCE(p."displayName", p."name", ''))) <> 'база'
      AND NOT EXISTS (
        SELECT 1 FROM sale_notifications n
        WHERE n."tenantId" = d."tenantId" AND n."dataSourceId" = d."dataSourceId"
          AND n."documentExternalId" = d."externalId"
      )`,
    Prisma.sql`d."dateTime" ASC, d."externalId" ASC`,
    limit,
  );
}

/** Умова «цьому чату цей чек ще не надсилали». Маркер стрічки персоналу тут не враховується. */
function notSentToChat(chatId: bigint): Prisma.Sql {
  return Prisma.sql`NOT EXISTS (
        SELECT 1 FROM customer_sale_notifications c
        WHERE c."tenantId" = d."tenantId" AND c."dataSourceId" = d."dataSourceId"
          AND c."documentExternalId" = d."externalId" AND c."chatId" = ${chatId}
      )`;
}

/** Нові покупки партнера, ще не надіслані цьому чату, не раніше моменту схвалення; від найстаріших. */
export async function findCustomerSales(
  prisma: PrismaService,
  tenantId: string,
  dataSourceId: string,
  partnerExternalId: number,
  chatId: bigint,
  since: Date,
  limit: number,
): Promise<NewSale[]> {
  return selectSales(
    prisma,
    tenantId,
    dataSourceId,
    Prisma.sql`
      d."partnerId" = ${partnerExternalId}
      AND d."createdAt" >= ${since}
      AND d."dateTime" > now() - interval '1 day'
      AND ${notSentToChat(chatId)}`,
    Prisma.sql`d."dateTime" ASC, d."externalId" ASC`,
    limit,
  );
}

/** Останній чек партнера будь-якого віку (історія після схвалення); null, якщо покупок немає. */
export async function findLatestCustomerSale(
  prisma: PrismaService,
  tenantId: string,
  dataSourceId: string,
  partnerExternalId: number,
  chatId: bigint,
): Promise<NewSale | null> {
  const sales = await selectSales(
    prisma,
    tenantId,
    dataSourceId,
    Prisma.sql`
      d."partnerId" = ${partnerExternalId}
      AND ${notSentToChat(chatId)}`,
    Prisma.sql`d."dateTime" DESC, d."externalId" DESC`,
    1,
  );
  return sales[0] ?? null;
}
