import { NotFoundException } from '@nestjs/common';
import type { PrismaService } from '@/prisma/prisma.module';
import type { DataSourceResolverService } from '../../shared/data-source-resolver.service';
import { CustomersController } from '../presentation/customers.controller';
import { DebtsService } from './debts.service';

const READY = { watermarkHex: null, lastSuccessAt: new Date('2026-12-28T00:00:00Z') };

function make(opts: {
  cursor?: { watermarkHex: string | null; lastSuccessAt: Date | null } | null;
  raw?: unknown[][];
  partner?: { displayName: string | null; name: string | null; phones: unknown } | null;
}) {
  const raw = [...(opts.raw ?? [])];
  const rawCalls: unknown[] = [];
  const prisma = {
    syncCursor: { findUnique: async () => (opts.cursor === undefined ? READY : opts.cursor) },
    mirrorPartner: {
      findFirst: async () =>
        opts.partner === undefined ? { displayName: 'Грицький О.В', name: null, phones: ['0501112233'] } : opts.partner,
    },
    $queryRaw: async (q: unknown) => {
      rawCalls.push(q);
      return raw.shift() ?? [];
    },
  };
  const resolver = { resolve: async () => 'ds' } as unknown as DataSourceResolverService;
  return { service: new DebtsService(prisma as unknown as PrismaService, resolver), rawCalls };
}

describe('DebtsService.list', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-28T10:00:00Z')); // у Києві 12:00
  });
  afterEach(() => jest.useRealTimers());

  it('прохід журналу не завершено: порожньо й без читання балансів', async () => {
    const { service, rawCalls } = make({ cursor: { watermarkHex: '2026-12-28T09:00:00.000Z', lastSuccessAt: null } });
    const out = await service.list('t', undefined, {});
    expect(out).toEqual({ ready: false, items: [], total: 0, totalDebt: 0 });
    expect(rawCalls).toHaveLength(0);
  });

  it('курсора ще немає: теж не готово', async () => {
    const { service } = make({ cursor: null });
    expect((await service.list('t', undefined, {})).ready).toBe(false);
  });

  it('борг додатний, давність і рівень рахує сервер', async () => {
    const { service } = make({
      raw: [
        [
          {
            partnerId: 18,
            name: 'Грицький О.В',
            phones: ['0501112233', 5],
            debt: 22335,
            lastPaymentAt: new Date('2026-12-03T12:00:00Z'), // 25 днів
            lastPaymentSum: 8109.8,
            lastPurchaseAt: new Date('2026-12-28T10:12:50Z'),
            total_count: 2n,
            total_debt: 22435,
          },
          {
            partnerId: 1069,
            name: 'Ваня Кірілов',
            phones: [],
            debt: 100,
            lastPaymentAt: null,
            lastPaymentSum: null,
            lastPurchaseAt: null,
            total_count: 2n,
            total_debt: 22435,
          },
        ],
      ],
    });
    const out = await service.list('t', undefined, {});
    expect(out.ready).toBe(true);
    expect(out.total).toBe(2);
    expect(out.totalDebt).toBe(22435);
    expect(out.items[0]).toMatchObject({
      partnerId: 18,
      debt: 22335,
      daysSincePayment: 25,
      level: 'high',
      phones: ['0501112233'],
      lastPaymentAt: '2026-12-03T12:00:00.000Z',
    });
    expect(out.items[1]).toMatchObject({ level: 'never', daysSincePayment: null, lastPaymentAt: null });
  });
});

describe('DebtsService.detail', () => {
  it('картка: сума додатна, тип і підпис із журналу, BigInt рядком', async () => {
    const { service } = make({
      raw: [
        [
          {
            balance: -22335,
            totalPurchased: 780587.03,
            totalPaid: 755522.75,
            totalReturned: 2000,
            lastPaymentAt: new Date('2026-12-24T12:16:15Z'),
          },
        ],
        [
          {
            id: 92100n,
            at: new Date('2026-12-27T13:06:54Z'),
            operType: 2,
            docNum: 23500n,
            amount: 265,
            balanceAfter: -22335,
            total_count: 1n,
          },
        ],
      ],
    });
    const out = await service.detail('t', undefined, 18, {});
    expect(out.ready).toBe(true);
    expect(out.name).toBe('Грицький О.В');
    expect(out.debt).toBe(22335);
    expect(out.totalPaid).toBe(755522.75);
    expect(out.total).toBe(1);
    expect(out.rows[0]).toEqual({
      id: '92100',
      at: '2026-12-27T13:06:54.000Z',
      kind: 'purchase',
      label: 'Продаж',
      docNum: '23500',
      amount: 265,
      balanceAfter: -22335,
    });
  });

  it('клієнт без рядків або з переплатою: нулі, не 404', async () => {
    const { service } = make({
      raw: [[{ balance: 150, totalPurchased: 0, totalPaid: 150, totalReturned: 0, lastPaymentAt: null }], []],
    });
    const out = await service.detail('t', undefined, 18, {});
    expect(out.debt).toBe(0);
    expect(out.rows).toEqual([]);
    expect(out.total).toBe(0);
    expect(out.level).toBe('never');
  });

  it('невідомий клієнт: 404', async () => {
    const { service } = make({ partner: null });
    await expect(service.detail('t', undefined, 999, {})).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('CustomersController: порядок маршрутів', () => {
  it('debts оголошено до :id, інакше /customers/debts потрапить у профіль клієнта', () => {
    const names = Object.getOwnPropertyNames(CustomersController.prototype);
    expect(names.indexOf('debts')).toBeGreaterThan(-1);
    expect(names.indexOf('debtDetail')).toBeGreaterThan(-1);
    expect(names.indexOf('debts')).toBeLessThan(names.indexOf('profile'));
    expect(names.indexOf('debtDetail')).toBeLessThan(names.indexOf('profile'));
  });
});
