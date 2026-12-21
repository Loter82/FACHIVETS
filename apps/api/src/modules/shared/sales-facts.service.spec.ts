import { Logger } from '@nestjs/common';
import type { PrismaService } from '@/prisma/prisma.module';
import type { AverageCostService } from './average-cost.service';
import { SalesFactsService } from './sales-facts.service';

describe('SalesFactsService: не частіше ніж раз на 20 хвилин', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => jest.useRealTimers());

  const make = () => {
    const transaction = jest.fn(async () => undefined);
    const prisma = { $transaction: transaction } as unknown as PrismaService;
    const costs = { rebuild: async () => undefined } as unknown as AverageCostService;
    return { svc: new SalesFactsService(prisma, costs), transaction };
  };
  const MIN = 20 * 60_000;

  it('перший запит виконується одразу', async () => {
    const { svc, transaction } = make();
    svc.scheduleRebuild('t', 's');
    await jest.advanceTimersByTimeAsync(0);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('серія запитів одразу після перебудови зливається в одну відкладену', async () => {
    const { svc, transaction } = make();
    svc.scheduleRebuild('t', 's');
    await jest.advanceTimersByTimeAsync(0);
    svc.scheduleRebuild('t', 's');
    svc.scheduleRebuild('t', 's');
    await jest.advanceTimersByTimeAsync(MIN - 1000);
    expect(transaction).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(2000);
    expect(transaction).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(MIN * 2);
    expect(transaction).toHaveBeenCalledTimes(2);
  });
});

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
