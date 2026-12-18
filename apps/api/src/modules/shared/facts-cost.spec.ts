import { Logger } from '@nestjs/common';
import type { PrismaService } from '@/prisma/prisma.module';
import { AverageCostService } from './average-cost.service';
import { SalesFactsService } from './sales-facts.service';

/** Фейк меж бази: записує порядок запитів у транзакції. */
const fakeDb = () => {
  const steps: string[] = [];
  const record = (sql: string) => {
    const shadow = /^\s*CREATE TEMP TABLE (\w+)/.exec(sql);
    if (shadow) return void steps.push(`shadow ${shadow[1]}`);
    const diff = /^\s*DELETE FROM public\.(\w+)/.exec(sql);
    if (diff) return void steps.push(`diff ${diff[1]}`);
    if (/public\.|pg_temp\./.test(sql)) return; // решта кроків порівняння й копіювання
    const m = /(pg_advisory_xact_lock|(?:INSERT INTO|UPDATE|DELETE FROM)\s+\w+)/.exec(sql);
    if (m?.[1]) steps.push(m[1].replace(/\s+/g, ' '));
  };
  const tx = {
    $executeRaw: async (q: { sql: string }) => record(q.sql),
    $executeRawUnsafe: async (sql: string) => record(sql),
  };
  const prisma = {
    $queryRaw: async () => [],
    $transaction: async (run: (t: typeof tx) => Promise<void>) => run(tx),
  } as unknown as PrismaService;
  return { prisma, steps };
};

const DIFFS = [
  'diff item_avg_costs',
  'diff sales_facts',
  'diff sales_item_facts',
  'diff customer_daily_stats',
];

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
      // Усе рахується в тимчасових копіях, у справжні таблиці йдуть лише зміни.
      'shadow item_avg_costs',
      'shadow sales_facts',
      'shadow sales_item_facts',
      'shadow customer_daily_stats',
      'UPDATE sales_item_facts',
      ...ROLLUPS,
      ...DIFFS,
    ]);
  });

  it('перебудова фактів застосовує наявну середню до того, як згортати суми', async () => {
    const { prisma, steps } = fakeDb();
    const costs = { rebuild: async () => undefined } as unknown as AverageCostService;
    await new SalesFactsService(prisma, costs).rebuild('t', 's');
    expect(steps[0]).toBe('pg_advisory_xact_lock');
    expect(steps.slice(1, 4)).toEqual([
      'shadow sales_facts',
      'shadow sales_item_facts',
      'shadow customer_daily_stats',
    ]);
    expect(steps.slice(steps.indexOf('INSERT INTO sales_item_facts'))).toEqual([
      'INSERT INTO sales_item_facts',
      'UPDATE sales_item_facts',
      ...ROLLUPS,
      'diff sales_facts',
      'diff sales_item_facts',
      'diff customer_daily_stats',
    ]);
  });
});
