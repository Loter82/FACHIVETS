import { Prisma } from '@prisma/client';

/**
 * Перебудова фактів рахує все заново, але у справжні таблиці має потрапляти лише
 * те, що справді змінилось. Раніше кожна перебудова видаляла й вставляла всі
 * ~100 тис. рядків (мільйони записів на добу), і Supabase вичерпував Disk IO.
 *
 * Схема: у транзакції створюються ТИМЧАСОВІ таблиці з тими самими іменами
 * (pg_temp шукається першим, тож усі наявні запити без префікса працюють із
 * ними й не пишуть у журнал диска). У кінці applyFactDiff переносить у справжні
 * таблиці різницю: видаляє зниклі, оновлює змінені, вставляє нові.
 */

export type FactTable =
  | 'sales_facts'
  | 'sales_item_facts'
  | 'item_avg_costs'
  | 'customer_daily_stats';

/** Ключ (разом із tenantId + dataSourceId) і решта колонок кожної таблиці. */
const SPECS: Record<FactTable, { key: string[]; cols: string[] }> = {
  sales_facts: {
    key: ['docExternalId'],
    cols: ['partnerExternalId', 'storeId', 'dateTime', 'kind', 'docSum', 'cogs', 'itemsQty'],
  },
  sales_item_facts: {
    key: ['itemExternalId'],
    cols: [
      'docExternalId',
      'partnerExternalId',
      'dateTime',
      'goodExternalId',
      'qtty',
      'revenue',
      'cogs',
    ],
  },
  item_avg_costs: {
    key: ['itemExternalId'],
    cols: ['docExternalId', 'goodExternalId', 'qtty', 'cogs', 'estimated'],
  },
  customer_daily_stats: {
    key: ['partnerExternalId', 'day'],
    cols: ['ordersCount', 'salesSum', 'returnsSum', 'cogs', 'firstSaleAt', 'lastSaleAt'],
  },
};

/**
 * Дробові колонки. Суму по документу рахують з позицій у довільному порядку, тож
 * між перебудовами вона відрізняється в останніх знаках. Таке не вважаємо зміною,
 * інакше перепишемо тисячі рядків без жодної користі.
 */
const FLOAT_COLS = new Set([
  'docSum',
  'cogs',
  'itemsQty',
  'qtty',
  'revenue',
  'salesSum',
  'returnsSum',
]);
const FLOAT_TOLERANCE = '0.000001';

const SCOPE = ['tenantId', 'dataSourceId'];
const q = (c: string) => `"${c}"`;

/** Мінімум транзакції, потрібний цьому модулю. */
interface Tx {
  $executeRaw(query: Prisma.Sql): Promise<unknown>;
  $executeRawUnsafe(query: string): Promise<unknown>;
}

export function diffSql(table: FactTable, tenantId: string, dataSourceId: string) {
  const { key, cols } = SPECS[table];
  const name = Prisma.raw(table);
  const changed = (c: string) =>
    FLOAT_COLS.has(c)
      ? `(t.${q(c)} IS DISTINCT FROM n.${q(c)} AND (t.${q(c)} IS NULL OR n.${q(c)} IS NULL ` +
        `OR abs(t.${q(c)} - n.${q(c)}) > ${FLOAT_TOLERANCE}))`
      : `t.${q(c)} IS DISTINCT FROM n.${q(c)}`;
  const keyEq = (a: string, b: string) =>
    [...SCOPE, ...key].map((c) => `${a}.${q(c)} = ${b}.${q(c)}`).join(' AND ');

  const del = Prisma.sql`
    DELETE FROM public.${name} t
    WHERE t."tenantId" = ${tenantId} AND t."dataSourceId" = ${dataSourceId}
      AND NOT EXISTS (
        SELECT 1 FROM pg_temp.${name} n WHERE ${Prisma.raw(keyEq('n', 't'))}
      )`;

  const upd = Prisma.sql`
    UPDATE public.${name} t
    SET ${Prisma.raw(cols.map((c) => `${q(c)} = n.${q(c)}`).join(', '))}
    FROM pg_temp.${name} n
    WHERE t."tenantId" = ${tenantId} AND t."dataSourceId" = ${dataSourceId}
      AND ${Prisma.raw(keyEq('n', 't'))}
      AND (${Prisma.raw(cols.map(changed).join(' OR '))})`;

  const all = [...SCOPE, ...key, ...cols];
  const ins = Prisma.sql`
    INSERT INTO public.${name} (${Prisma.raw(all.map(q).join(', '))})
    SELECT ${Prisma.raw(all.map((c) => `n.${q(c)}`).join(', '))}
    FROM pg_temp.${name} n
    WHERE n."tenantId" = ${tenantId} AND n."dataSourceId" = ${dataSourceId}
      AND NOT EXISTS (
        SELECT 1 FROM public.${name} t WHERE ${Prisma.raw(keyEq('t', 'n'))}
      )`;

  return { del, upd, ins };
}

/**
 * Створює тимчасові копії; з copy=true переносить у них поточні рядки джерела
 * (для кроків, що оновлюють уже наявні дані).
 */
export async function shadowTables(
  tx: Tx,
  tables: FactTable[],
  tenantId: string,
  dataSourceId: string,
  copy: boolean,
): Promise<void> {
  for (const t of tables) {
    await tx.$executeRawUnsafe(
      `CREATE TEMP TABLE ${t} (LIKE public.${t} INCLUDING DEFAULTS INCLUDING INDEXES) ON COMMIT DROP`,
    );
    if (copy) {
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO pg_temp.${Prisma.raw(t)}
        SELECT * FROM public.${Prisma.raw(t)}
        WHERE "tenantId" = ${tenantId} AND "dataSourceId" = ${dataSourceId}`);
      await analyzeTables(tx, [t]);
    }
  }
}

/**
 * У тимчасових таблиць немає статистики (autovacuum їх не аналізує), і без неї
 * Postgres обирає погані плани: перевірка показала 60+ с замість 0,4 с.
 */
export async function analyzeTables(tx: Tx, tables: FactTable[]): Promise<void> {
  for (const t of tables) await tx.$executeRawUnsafe(`ANALYZE ${t}`);
}

/** Переносить зміни з тимчасових таблиць у справжні. */
export async function applyFactDiff(
  tx: Tx,
  tables: FactTable[],
  tenantId: string,
  dataSourceId: string,
): Promise<void> {
  for (const t of tables) {
    const { del, upd, ins } = diffSql(t, tenantId, dataSourceId);
    await tx.$executeRaw(del);
    await tx.$executeRaw(upd);
    await tx.$executeRaw(ins);
  }
}
