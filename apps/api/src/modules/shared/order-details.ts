import type { MirrorDocument } from '@prisma/client';
import type { CustomerOrderDetailsDto, CustomerOrderItemDto } from '@unipro-crm/shared-types';
import type { PrismaService } from '@/prisma/prisma.module';
import { docTypeLabel } from './unipro/doc-types';

/** Прихід і повернення постачальнику: тут priceOut — відпускна, а не закупівельна. */
export const PURCHASE_DOC_TYPES: readonly number[] = [1, 6];

/** Unipro часто не записує ціну в рядок документа, лише суму. */
export function unitPrice(
  row: { priceOut: number; sum: number; qtty: number },
  docType?: number,
): number {
  const purchase = docType !== undefined && PURCHASE_DOC_TYPES.includes(docType);
  if (!purchase && row.priceOut !== 0) return row.priceOut;
  return row.qtty === 0 ? 0 : Math.abs(row.sum / row.qtty);
}

/**
 * Вміст документа з назвами товарів і складу. Перевірка доступу до самого
 * документа (tenant, клієнт, тип) — на боці того, хто викликає.
 */
export async function buildOrderDetails(
  prisma: PrismaService,
  doc: MirrorDocument,
): Promise<CustomerOrderDetailsDto> {
  const { tenantId, dataSourceId } = doc;
  const [rows, store] = await Promise.all([
    prisma.mirrorDocumentItem.findMany({
      where: { tenantId, dataSourceId, externalDocId: doc.externalId },
      orderBy: { externalId: 'asc' },
    }),
    doc.storeId !== null && doc.storeId !== undefined
      ? prisma.mirrorStore.findFirst({
          where: { tenantId, dataSourceId, externalId: doc.storeId },
          select: { name: true },
        })
      : Promise.resolve(null),
  ]);

  const goodIds = [...new Set(rows.map((r) => Number(r.externalGoodId)))];
  const goods = goodIds.length
    ? await prisma.mirrorGood.findMany({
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
      priceOut: unitPrice(r, doc.docType),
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
