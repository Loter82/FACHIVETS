import { diffSql, shadowTables } from './facts-diff';

describe('запис лише змінених рядків', () => {
  it('видаляє зниклі рядки, порівнюючи за ключем', () => {
    const { del } = diffSql('sales_facts', 't', 's');
    expect(del.sql).toContain('DELETE FROM public.sales_facts');
    expect(del.sql).toContain('NOT EXISTS');
    expect(del.sql).toContain('pg_temp.sales_facts');
    expect(del.sql).toContain('n."docExternalId" = t."docExternalId"');
    expect(del.values).toEqual(['t', 's']);
  });

  it('оновлює тільки ті рядки, де щось справді змінилось', () => {
    const { upd } = diffSql('sales_facts', 't', 's');
    for (const c of ['kind', 'dateTime', 'partnerExternalId', 'storeId']) {
      expect(upd.sql).toContain(`t."${c}" IS DISTINCT FROM n."${c}"`);
    }
    // Дробові суми порівнюємо з допуском: порядок додавання міняє останні знаки.
    for (const c of ['docSum', 'cogs', 'itemsQty']) {
      expect(upd.sql).toContain(`abs(t."${c}" - n."${c}") > 0.000001`);
    }
    // Ключ не оновлюється.
    expect(upd.sql).not.toMatch(/SET[^W]*"docExternalId" =/);
  });

  it('вставляє лише нові рядки', () => {
    const { ins } = diffSql('sales_item_facts', 't', 's');
    expect(ins.sql).toContain('INSERT INTO public.sales_item_facts');
    expect(ins.sql).toContain('NOT EXISTS');
    expect(ins.sql).toContain('"goodExternalId"');
    expect(ins.sql).toContain('"revenue"');
  });

  it('ключ добових зведень клієнта — клієнт і день', () => {
    const { del } = diffSql('customer_daily_stats', 't', 's');
    expect(del.sql).toContain('n."partnerExternalId" = t."partnerExternalId"');
    expect(del.sql).toContain('n."day" = t."day"');
  });

  it('середня собівартість порівнює і позначку estimated', () => {
    const { upd } = diffSql('item_avg_costs', 't', 's');
    expect(upd.sql).toContain('t."estimated" IS DISTINCT FROM n."estimated"');
  });
});

describe('тимчасові копії таблиць', () => {
  const run = async (copy: boolean) => {
    const sql: string[] = [];
    const tx = {
      $executeRawUnsafe: async (q: string) => sql.push(q),
      $executeRaw: async (q: { sql: string }) => sql.push(q.sql),
    };
    await shadowTables(tx as never, ['sales_facts'], 't', 's', copy);
    return sql;
  };

  it('створює порожню тимчасову таблицю, що зникне після транзакції', async () => {
    const sql = await run(false);
    expect(sql).toHaveLength(1);
    expect(sql[0]).toMatch(/CREATE TEMP TABLE sales_facts \(LIKE public\.sales_facts .*\) ON COMMIT DROP/);
  });

  it('за потреби переносить у неї поточні рядки джерела', async () => {
    const sql = await run(true);
    expect(sql).toHaveLength(3);
    expect(sql[1]).toContain('INSERT INTO pg_temp.sales_facts');
    // Без статистики Postgres обирає повільні плани.
    expect(sql[2]).toBe('ANALYZE sales_facts');
  });
});
