import type { PrismaService } from '@/prisma/prisma.module';
import { findCustomerSales, findLatestCustomerSale, findNewSales } from './new-sales.query';

/** Захоплює SQL, який виконує findNewSales (без живої БД). */
async function capturedSql(): Promise<string[]> {
  const calls: string[] = [];
  const prisma = {
    $queryRaw: async (q: { sql: string }) => {
      calls.push(q.sql);
      return [];
    },
  } as unknown as PrismaService;
  await findNewSales(prisma, 't', 'ds', new Date(), 20);
  return calls;
}

describe('findNewSales: форма запиту', () => {
  it('надсилає лише документи з позиціями (чеки/накладні з itemsCount=0 — не продажі)', async () => {
    const [docs] = await capturedSql();
    expect(docs).toContain('d."itemsCount" > 0');
    expect(docs).not.toMatch(/d\."itemsCount"\s*=\s*0/);
  });

  it('не бере щойно створені документи (чекаємо цикл, поки докотяться позиції)', async () => {
    const [docs] = await capturedSql();
    expect(docs).toMatch(/d\."createdAt"\s*<\s*now\(\)\s*-\s*interval/);
  });

  it('значення-пустишки treeId/transactId відсіюються поза EXISTS, а не всередині нього', async () => {
    const [docs] = await capturedSql();
    expect(docs).toContain(`d."treeId" NOT IN ('', '.') AND EXISTS`);
    expect(docs).toContain('d."transactId" <> 0 AND EXISTS');
  });
});

async function captured(run: (prisma: PrismaService) => Promise<unknown>, rows: unknown[][] = []) {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  let i = 0;
  const prisma = {
    $queryRaw: async (q: { sql: string; values: unknown[] }) => {
      calls.push({ sql: q.sql, values: q.values });
      return rows[i++] ?? [];
    },
  } as unknown as PrismaService;
  const result = await run(prisma);
  return { calls, result };
}

describe('findCustomerSales: форма запиту', () => {
  const run = (p: PrismaService) => findCustomerSales(p, 't', 'ds', 7, 100n, new Date(), 10);

  it('бере лише документи цього партнера, не раніше since, без маркера стрічки персоналу', async () => {
    const { calls } = await captured(run);
    const sql = calls[0]!.sql;
    expect(sql).toContain('d."partnerId"');
    expect(sql).toMatch(/d\."createdAt"\s*>=/);
    expect(sql).toContain('customer_sale_notifications');
    expect(sql).not.toMatch(/FROM sale_notifications/);
  });

  it('ті самі умови продажу, що й у стрічці персоналу (позиції, вік, пара чек↔накладна)', async () => {
    const { calls } = await captured(run);
    const sql = calls[0]!.sql;
    expect(sql).toContain('d."itemsCount" > 0');
    expect(sql).toMatch(/d\."createdAt"\s*<\s*now\(\)\s*-\s*interval/);
    expect(sql).toContain(`d."treeId" NOT IN ('', '.') AND EXISTS`);
    expect(sql).toContain('d."transactId" <> 0 AND EXISTS');
  });
});

describe('findLatestCustomerSale', () => {
  const run = (p: PrismaService) => findLatestCustomerSale(p, 't', 'ds', 7, 100n);

  it('останній чек будь-якого віку: DESC LIMIT 1, без since і без обмеження доби', async () => {
    const { calls } = await captured(run);
    const sql = calls[0]!.sql;
    expect(sql).toMatch(/ORDER BY d\."dateTime" DESC/);
    expect(sql).toMatch(/LIMIT 1/);
    expect(sql).not.toContain("interval '1 day'");
    expect(sql).not.toMatch(/d\."createdAt"\s*>=/);
    expect(sql).toContain('d."itemsCount" > 0');
    expect(sql).toContain('customer_sale_notifications');
  });

  it('без документів повертає null', async () => {
    const { result } = await captured(run);
    expect(result).toBeNull();
  });

  it('повертає продаж з позиціями', async () => {
    const dt = new Date('2026-12-01T07:05:00Z');
    const { result } = await captured(run, [
      [{ externalId: 5n, dateTime: dt, docSum: 12, partnerName: 'X' }],
      [{ externalDocId: 5n, externalGoodId: 9n, qtty: 2, sum: 12, goodName: 'Цвях' }],
    ]);
    expect(result).toMatchObject({
      documentExternalId: 5n,
      total: 12,
      lines: [{ name: 'Цвях', qtty: 2, sum: 12 }],
    });
  });
});
