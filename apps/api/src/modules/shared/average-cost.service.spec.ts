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
