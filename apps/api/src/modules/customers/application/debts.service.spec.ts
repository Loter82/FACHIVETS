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
    expect(out).toEqual({ ready: false, items: [], total: 0, totalDebt: 0, dataAsOf: null });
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

  it('debtSummary оголошено раніше за debtDetail, інакше "summary" піде в ParseIntPipe', () => {
    const names = Object.getOwnPropertyNames(CustomersController.prototype);
    expect(names.indexOf('debtSummary')).toBeGreaterThan(-1);
    expect(names.indexOf('debtSummary')).toBeLessThan(names.indexOf('debtDetail'));
  });
});

type Captured = { sql: string; values: unknown[] };
const cap = (q: unknown): Captured => q as Captured;

describe('DebtsService.list: фільтри й сортування', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-28T10:00:00Z')); // у Києві 12:00
  });
  afterEach(() => jest.useRealTimers());

  it('фільтр never: лише ті, хто не платив', async () => {
    const { service, rawCalls } = make({ raw: [[]] });
    await service.list('t', undefined, { filter: 'never' });
    expect(cap(rawCalls[0]).sql).toContain('"lastPaymentAt" IS NULL');
  });

  it('фільтр d10: межа = київський "зараз" мінус 10 днів, ті, хто не платив, теж входять', async () => {
    const { service, rawCalls } = make({ raw: [[]] });
    await service.list('t', undefined, { filter: 'd10' });
    const c = cap(rawCalls[0]);
    expect(c.sql).toContain('"lastPaymentAt" IS NULL OR');
    expect(c.values).toContainEqual(new Date('2026-12-18T12:00:00.000Z'));
  });

  it('фільтр d20 і d30 дають свої межі', async () => {
    const a = make({ raw: [[]] });
    await a.service.list('t', undefined, { filter: 'd20' });
    expect(cap(a.rawCalls[0]).values).toContainEqual(new Date('2026-12-08T12:00:00.000Z'));
    const b = make({ raw: [[]] });
    await b.service.list('t', undefined, { filter: 'd30' });
    expect(cap(b.rawCalls[0]).values).toContainEqual(new Date('2026-11-28T12:00:00.000Z'));
  });

  it('без фільтра межі за давністю немає', async () => {
    const { service, rawCalls } = make({ raw: [[]] });
    await service.list('t', undefined, { filter: 'all' });
    expect(cap(rawCalls[0]).sql).not.toContain('"lastPaymentAt" IS NULL');
  });

  it('lastPurchase: порожні значення завжди в кінці', async () => {
    for (const order of ['asc', 'desc'] as const) {
      const { service, rawCalls } = make({ raw: [[]] });
      await service.list('t', undefined, { sort: 'lastPurchase', order });
      expect(cap(rawCalls[0]).sql).toContain('NULLS LAST');
    }
  });

  it('debt asc: найменший борг першим', async () => {
    const { service, rawCalls } = make({ raw: [[]] });
    await service.list('t', undefined, { sort: 'debt', order: 'asc' });
    expect(cap(rawCalls[0]).sql).toContain('b."balance" DESC');
  });

  it('усі сортування закінчуються тай-брейком по partnerId', async () => {
    for (const sort of ['debt', 'lastPayment', 'lastPurchase', 'name'] as const) {
      const { service, rawCalls } = make({ raw: [[]] });
      await service.list('t', undefined, { sort });
      const sql = cap(rawCalls[0]).sql.replace(/\s+/g, ' ');
      expect(sql).toMatch(/ORDER BY [^]*b\."partnerId" ASC\s+LIMIT/);
    }
  });

  it('dataAsOf береться з рядка відповіді', async () => {
    const { service } = make({
      raw: [[{ partnerId: 1, name: 'А', phones: [], debt: 5, lastPaymentAt: null, lastPaymentSum: null,
        lastPurchaseAt: null, total_count: 1n, total_debt: 5, data_as_of: new Date('2026-12-28T09:59:00Z') }]],
    });
    expect((await service.list('t', undefined, {})).dataAsOf).toBe('2026-12-28T09:59:00.000Z');
  });
});

describe('DebtsService.summary', () => {
  it('скан не завершено: нулі без читання балансів', async () => {
    const { service, rawCalls } = make({ cursor: { watermarkHex: 'x', lastSuccessAt: null } });
    expect(await service.summary('t', undefined)).toEqual({
      ready: false, debtors: 0, totalDebt: 0, overdue30: 0, dataAsOf: null,
    });
    expect(rawCalls).toHaveLength(0);
  });

  it('мапить рядок у числа', async () => {
    const { service } = make({
      raw: [[{ debtors: 105n, total_debt: 1803315, overdue30: 40n, data_as_of: new Date('2026-12-28T09:59:00Z') }]],
    });
    expect(await service.summary('t', undefined)).toEqual({
      ready: true, debtors: 105, totalDebt: 1803315, overdue30: 40, dataAsOf: '2026-12-28T09:59:00.000Z',
    });
  });

  it('немає балансів: нулі й dataAsOf null', async () => {
    const { service } = make({ raw: [[{ debtors: 0n, total_debt: null, overdue30: 0n, data_as_of: null }]] });
    expect(await service.summary('t', undefined)).toEqual({
      ready: true, debtors: 0, totalDebt: 0, overdue30: 0, dataAsOf: null,
    });
  });
});
