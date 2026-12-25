import type { PrismaService } from '@/prisma/prisma.module';
import { findNewSales } from './new-sales.query';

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
