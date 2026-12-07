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

  /** Факти й середні вже є; missing — повернення, позицій яких немає у фактах. */
  const start = async (missing: unknown[]) => {
    const transaction = jest.fn(async () => undefined);
    const prisma = {
      dataSource: { findMany: async () => [{ id: 's', tenantId: 't' }] },
      salesFact: { findFirst: async () => ({ docExternalId: 1n }) },
      itemAvgCost: { findFirst: async () => ({ itemExternalId: 1n }) },
      $queryRaw: async () => missing,
      $transaction: transaction,
    } as unknown as PrismaService;
    const costs = { rebuild: jest.fn(async () => undefined) } as unknown as AverageCostService;
    new SalesFactsService(prisma, costs).onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(10_000);
    return transaction;
  };

  it('перебудовує факти, коли є повернення без позицій у фактах', async () => {
    expect(await start([{ externalId: 5n }])).toHaveBeenCalledTimes(1);
  });

  it('нічого не робить, коли всі повернення враховані', async () => {
    expect(await start([])).not.toHaveBeenCalled();
  });
});
