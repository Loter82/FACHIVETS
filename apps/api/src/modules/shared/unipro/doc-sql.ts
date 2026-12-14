import { Prisma } from '@prisma/client';
import { RETAIL_DOC_TYPE, RETURN_DOC_TYPES, WHOLESALE_DOC_TYPE } from './doc-types';

// Юніпро дублює готівковий продаж двома документами на ту саму суму:
// Видаткова накладна (docType=2, бек-офіс) + Чек (docType=4, РРО). Без
// дедуплікації виторг подвоюється.
//
// Пара впізнається за двома полями Unipro:
//   1) fTreeId    — дерево документів (часто пара чек↔накладна).
//   2) fTransactId — фінансовий ID транзакції (зазвичай спільний для пари).
//
// Дедуп: Чек (4) НЕ зараховується у виторг, якщо існує парна Видаткова
// (2, state=0) зі співпадінням treeId АБО transactId.
// Самостійні роздрібні чеки (без пари) лишаються в обліку.

function ref(alias: string, column: string): string {
  return alias ? `${alias}."${column}"` : `"${column}"`;
}

function pairedWholesaleExistsSql(alias: string): string {
  const treeId = ref(alias, 'treeId');
  const transactId = ref(alias, 'transactId');
  const tenantId = ref(alias, 'tenantId');
  const dsId = ref(alias, 'dataSourceId');
  return `EXISTS (
    SELECT 1 FROM mirror_documents sib
    WHERE sib."tenantId" = ${tenantId}
      AND sib."dataSourceId" = ${dsId}
      AND sib."docType" = ${WHOLESALE_DOC_TYPE}
      AND sib."state" = 0
      AND (
        (${treeId} IS NOT NULL AND ${treeId} <> '' AND sib."treeId" = ${treeId})
        OR (${transactId} IS NOT NULL AND sib."transactId" = ${transactId})
      )
  )`;
}

/** SQL-предикат "цей рядок — зарахований продаж" з дедуплікацією Чек↔Видаткова. */
export function saleDocPredicateSql(alias = 'd'): Prisma.Sql {
  const state = ref(alias, 'state');
  const docType = ref(alias, 'docType');
  return Prisma.raw(`(
    ${state} = 0
    AND ${docType} IN (${WHOLESALE_DOC_TYPE}, ${RETAIL_DOC_TYPE})
    AND NOT (
      ${docType} = ${RETAIL_DOC_TYPE}
      AND ${pairedWholesaleExistsSql(alias)}
    )
  )`);
}

/**
 * Той самий предикат, що й saleDocPredicateSql, з тим самим результатом, але
 * для перебудови фактів по всьому джерелу: пара шукається не підзапитом на
 * кожен чек, а двома незалежними наборами (Postgres хешує їх один раз).
 *
 * Навіщо: у документах тисячі однакових treeId ('.') і transactId (0), тож
 * корельований EXISTS для кожного чека перебирав тисячі «сусідів» і перебудова
 * тривала хвилини. Умова дубля навмисно не змінена (включно зі значеннями '.' і 0),
 * бо від неї залежать усі суми продажів.
 */
export function saleDocFastPredicateSql(
  alias: string,
  tenantId: string,
  dataSourceId: string,
): Prisma.Sql {
  const state = Prisma.raw(ref(alias, 'state'));
  const docType = Prisma.raw(ref(alias, 'docType'));
  const treeId = Prisma.raw(ref(alias, 'treeId'));
  const transactId = Prisma.raw(ref(alias, 'transactId'));
  const wholesale = Prisma.raw(String(WHOLESALE_DOC_TYPE));
  const retail = Prisma.raw(String(RETAIL_DOC_TYPE));
  // NULL у наборі зробив би IN невизначеним, тому порожні значення відсіюємо.
  return Prisma.sql`(
    ${state} = 0
    AND ${docType} IN (${wholesale}, ${retail})
    AND NOT (
      ${docType} = ${retail}
      AND (
        (${treeId} IS NOT NULL AND ${treeId} <> '' AND ${treeId} IN (
          SELECT sib."treeId" FROM mirror_documents sib
          WHERE sib."tenantId" = ${tenantId} AND sib."dataSourceId" = ${dataSourceId}
            AND sib."docType" = ${wholesale} AND sib."state" = 0 AND sib."treeId" IS NOT NULL
        ))
        OR (${transactId} IS NOT NULL AND ${transactId} IN (
          SELECT sib."transactId" FROM mirror_documents sib
          WHERE sib."tenantId" = ${tenantId} AND sib."dataSourceId" = ${dataSourceId}
            AND sib."docType" = ${wholesale} AND sib."state" = 0 AND sib."transactId" IS NOT NULL
        ))
      )
    )
  )`;
}

/** SQL-предикат "повернення від клієнта (post)". */
export function returnDocPredicateSql(alias = 'd'): Prisma.Sql {
  const state = ref(alias, 'state');
  const docType = ref(alias, 'docType');
  return Prisma.raw(`(${state} = 0 AND ${docType} IN (${RETURN_DOC_TYPES.join(', ')}))`);
}

/** Лише оптові продажі (Видаткова, дедуп не потрібен — у неї пари немає). */
export function wholesalePredicateSql(alias = 'd'): Prisma.Sql {
  const state = ref(alias, 'state');
  const docType = ref(alias, 'docType');
  return Prisma.raw(`(${state} = 0 AND ${docType} = ${WHOLESALE_DOC_TYPE})`);
}

/** Лише роздрібні продажі (Чек), з відсіюванням Чеків, у яких є парна Видаткова. */
export function retailPredicateSql(alias = 'd'): Prisma.Sql {
  const state = ref(alias, 'state');
  const docType = ref(alias, 'docType');
  return Prisma.raw(`(
    ${state} = 0
    AND ${docType} = ${RETAIL_DOC_TYPE}
    AND NOT ${pairedWholesaleExistsSql(alias)}
  )`);
}
