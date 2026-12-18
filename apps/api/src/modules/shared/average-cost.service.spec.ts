import { Logger } from '@nestjs/common';
import type { PrismaService } from '@/prisma/prisma.module';
import { AverageCostService, moveKind } from './average-cost.service';

describe('moveKind', () => {
  it.each([
    [1, null, 'ARRIVAL'],
    [3, null, 'OUT'], // списання
    [6, 'RETURN', 'CUSTOMER_RETURN'],
    [6, null, null], // непроведене повернення без факту
    [12, null, 'OUT'],
    [2, 'WHOLESALE', 'SALE'],
    [4, 'RETAIL', 'SALE'],
    [11, 'RETURN', 'CUSTOMER_RETURN'],
    [14, null, null],
    [4, null, null], // чек, відсіяний як дубль накладної
  ])('тип %i, факт %s → %s', (docType, factKind, expected) => {
    expect(moveKind(docType, factKind)).toBe(expected);
  });
});

describe('AverageCostService: запис середньої', () => {
  beforeAll(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  it('великий набір пишеться пакетами в межах ліміту Postgres на 32767 параметрів', async () => {
    const sales = Array.from({ length: 7000 }, (_, i) => ({
      good_id: 1n,
      item_id: BigInt(100 + i),
      doc_id: BigInt(100 + i),
      date_time: new Date(2026, 0, 2 + Math.floor(i / 50)),
      doc_type: 2,
      fact_kind: 'WHOLESALE',
      qtty: 1,
      sum: 2,
    }));
    const arrival = {
      good_id: 1n,
      item_id: 1n,
      doc_id: 1n,
      date_time: new Date(2026, 0, 1),
      doc_type: 1,
      fact_kind: null,
      qtty: 100000,
      sum: 100000,
    };
    const inserts: number[] = [];
    const tx = {
      $executeRawUnsafe: async () => undefined,
      $executeRaw: async (q: { sql: string; values: unknown[] }) => {
        if (q.sql.includes('INSERT INTO item_avg_costs')) inserts.push(q.values.length);
      },
    };
    const queryRaw = jest
      .fn()
      .mockResolvedValueOnce([{ good_id: 1n }])
      .mockResolvedValueOnce([arrival, ...sales]);
    const prisma = {
      $queryRaw: queryRaw,
      mirrorGood: { findMany: async () => [] },
      $transaction: async (run: (t: typeof tx) => Promise<void>) => run(tx),
    } as unknown as PrismaService;
    const errors = jest.spyOn(Logger.prototype, 'error');
    errors.mockClear();

    await new AverageCostService(prisma).rebuild('t', 's');

    expect(errors).not.toHaveBeenCalled();
    expect(inserts.length).toBeGreaterThan(1);
    expect(Math.max(...inserts)).toBeLessThanOrEqual(32767);
    expect(inserts.reduce((a, b) => a + b, 0) / 8).toBeGreaterThanOrEqual(7000);
  });
});

describe('AverageCostService.rebuild', () => {
  beforeAll(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  /** Фейк лише меж бази: рахує, скільки читань іде одночасно. */
  const fakePrisma = (read: () => Promise<unknown[]>) =>
    ({ $queryRaw: read, $transaction: async () => undefined }) as unknown as PrismaService;

  it('не відхиляється, коли база падає', async () => {
    const service = new AverageCostService(
      fakePrisma(async () => {
        throw new Error('db down');
      }),
    );
    await expect(service.rebuild('t', 's')).resolves.toBeUndefined();
  });

  it('другий виклик не йде паралельно, а запускає ще один прохід після першого', async () => {
    let running = 0;
    let maxRunning = 0;
    let reads = 0;
    const service = new AverageCostService(
      fakePrisma(async () => {
        reads += 1;
        maxRunning = Math.max(maxRunning, ++running);
        await new Promise((r) => setTimeout(r, 5));
        running -= 1;
        return [];
      }),
    );
    await Promise.all([service.rebuild('t', 's'), service.rebuild('t', 's')]);
    expect(maxRunning).toBe(1);
    expect(reads).toBe(2);
  });
});
