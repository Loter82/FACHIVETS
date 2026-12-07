import { Logger } from '@nestjs/common';
import type { PrismaService } from '@/prisma/prisma.module';
import type { AverageCostService } from './average-cost.service';
import { SalesFactsService } from './sales-facts.service';

describe('SalesFactsService: перевірка при старті', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => jest.useRealTimers());

  /** Факти вже є; missing — повернення, позицій яких немає у фактах. */
  const start = async (missing: unknown[]) => {
    const transaction = jest.fn(async () => undefined);
    const prisma = {
      dataSource: { findMany: async () => [{ id: 's', tenantId: 't' }] },
      salesFact: { findFirst: async () => ({ docExternalId: 1n }) },
      $queryRaw: async () => missing,
      $transaction: transaction,
    } as unknown as PrismaService;
    const rebuildCosts = jest.fn(async () => undefined);
    const costs = { rebuild: rebuildCosts } as unknown as AverageCostService;
    new SalesFactsService(prisma, costs).onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(10_000);
    return { transaction, rebuildCosts };
  };

  it('перебудовує факти, коли є повернення без позицій у фактах', async () => {
    expect((await start([{ externalId: 5n }])).transaction).toHaveBeenCalledTimes(1);
  });

  it('коли факти актуальні, лише перераховує середню — вона й переноситься у факти', async () => {
    const { transaction, rebuildCosts } = await start([]);
    expect(transaction).not.toHaveBeenCalled();
    expect(rebuildCosts).toHaveBeenCalledTimes(1);
  });
});
