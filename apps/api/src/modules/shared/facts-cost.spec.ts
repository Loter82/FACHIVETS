import { Logger } from '@nestjs/common';
import type { PrismaService } from '@/prisma/prisma.module';
import { AverageCostService } from './average-cost.service';
import { SalesFactsService } from './sales-facts.service';

/** Фейк меж бази: записує порядок запитів у транзакції. */
const fakeDb = () => {
  const steps: string[] = [];
  const record = (sql: string) => {
    const m = /(pg_advisory_xact_lock|(?:INSERT INTO|UPDATE|DELETE FROM)\s+\w+)/.exec(sql);
    if (m?.[1]) steps.push(m[1].replace(/\s+/g, ' '));
  };
  const tx = {
    $executeRaw: async (q: { sql: string }) => record(q.sql),
    $executeRawUnsafe: async (sql: string) => record(sql),
    itemAvgCost: {
      deleteMany: async () => steps.push('replace item_avg_costs'),
      createMany: async () => undefined,
    },
  };
  const prisma = {
    $queryRaw: async () => [],
    $transaction: async (run: (t: typeof tx) => Promise<void>) => run(tx),
  } as unknown as PrismaService;
  return { prisma, steps };
};

const ROLLUPS = [
  'UPDATE sales_facts',
  'DELETE FROM customer_daily_stats',
  'INSERT INTO customer_daily_stats',
];

describe('середня собівартість у фактах', () => {
  beforeAll(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  it('після перерахунку середньої переносить її у факти й заново згортає суми', async () => {
    const { prisma, steps } = fakeDb();
    await new AverageCostService(prisma).rebuild('t', 's');
    expect(steps).toEqual([
      'pg_advisory_xact_lock',
      'replace item_avg_costs',
      'UPDATE sales_item_facts',
      ...ROLLUPS,
    ]);
  });

  it('перебудова фактів застосовує наявну середню до того, як згортати суми', async () => {
    const { prisma, steps } = fakeDb();
    const costs = { rebuild: async () => undefined } as unknown as AverageCostService;
    await new SalesFactsService(prisma, costs).rebuild('t', 's');
    expect(steps[0]).toBe('pg_advisory_xact_lock');
    expect(steps.slice(steps.indexOf('INSERT INTO sales_item_facts'))).toEqual([
      'INSERT INTO sales_item_facts',
      'UPDATE sales_item_facts',
      ...ROLLUPS,
    ]);
  });
});
