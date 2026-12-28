import { Logger } from '@nestjs/common';
import type { PrismaService } from '@/prisma/prisma.module';
import type { SalesFactsService } from '../../shared/sales-facts.service';
import type { SalesFeedService } from '../../telegram/application/sales-feed.service';
import type { MssqlAdapterService } from '../infrastructure/mssql-adapter.service';
import type { CredentialsCipherService } from './credentials-cipher.service';
import type { SettlementBalancesService } from './settlement-balances.service';
import { UniproSyncService } from './unipro-sync.service';

const ctx = { tenantId: 't', dataSourceId: 'd' };

interface CursorState {
  watermarkInt: bigint | null;
  watermarkHex: string | null;
}

function row(id: number): Record<string, unknown> {
  return {
    fId: id,
    fPartId: 7,
    fDocId: id,
    fSign: -1,
    fSum: 10,
    fDateTime: new Date('2026-12-27T10:00:00Z'),
    fOperType: 2,
  };
}

function harness(opts: {
  cursor: CursorState | null;
  /** Відповідь на запит порції за позицією (`fId > pos`). */
  chunk: (pos: number) => Array<Record<string, unknown>>;
  remote?: { c: number; s: number };
  local?: { c: number; s: number };
}) {
  let cursor = opts.cursor;
  const queries: string[] = [];
  const sweeps: unknown[] = [];
  let recomputeAll = 0;

  const mssql = {
    query: async (_c: unknown, sql: string) => {
      queries.push(sql);
      if (sql.includes('COUNT_BIG')) return [opts.remote ?? { c: 0, s: 0 }];
      const m = /fId > (\d+)/.exec(sql);
      return opts.chunk(m ? Number(m[1]) : 0);
    },
  };
  const tx = {
    mirrorSettlement: {
      deleteMany: async () => ({ count: 0 }),
      createMany: async () => ({ count: 0 }),
    },
  };
  const prisma = {
    syncCursor: {
      findUnique: async () => (cursor ? { ...cursor } : null),
      upsert: async (a: { create: CursorState; update: CursorState }) => {
        cursor = cursor ? { ...cursor, ...a.update } : { ...a.create };
        return cursor;
      },
    },
    mirrorSettlement: {
      deleteMany: async (a: unknown) => {
        sweeps.push(a);
        return { count: 0 };
      },
    },
    $transaction: async (fn: (t: unknown) => unknown) => fn(tx),
    $queryRaw: async () => [opts.local ?? { c: 0n, s: 0 }].map((r) => ({ c: BigInt(r.c), s: r.s })),
  };
  const balances = {
    recomputeAll: async () => {
      recomputeAll += 1;
    },
  } as unknown as SettlementBalancesService;

  const service = new UniproSyncService(
    prisma as unknown as PrismaService,
    {} as CredentialsCipherService,
    mssql as unknown as MssqlAdapterService,
    {} as SalesFactsService,
    { notifyNewSales: async () => undefined } as unknown as SalesFeedService,
    balances,
  );
  const run = () =>
    (
      service as unknown as {
        syncSettlements: (c: typeof ctx, cr: unknown) => Promise<{ read: number; written: number }>;
      }
    ).syncSettlements(ctx, {});
  return {
    service,
    run,
    queries,
    sweeps,
    state: () => cursor,
    recomputeAllCalls: () => recomputeAll,
  };
}

const chunkQueries = (qs: string[]) => qs.filter((q) => q.includes('FROM dbo.uniAMSettlement') && q.includes('fId >'));

describe('syncSettlements: прохід по журналу', () => {
  it('без курсора починає прохід, читає порції по 2000 від fId > 0 і завершує його на порожній порції', async () => {
    let served = false;
    const h = harness({
      cursor: null,
      chunk: (pos) => {
        if (pos === 0 && !served) {
          served = true;
          return [row(1), row(2), row(3)];
        }
        return [];
      },
    });
    const out = await h.run();
    const cq = chunkQueries(h.queries);
    expect(cq[0]).toContain('TOP 2000');
    expect(cq[0]).toContain('fId > 0');
    expect(cq[1]).toContain('fId > 3');
    expect(out.read).toBe(3);
    // Кінець проходу: прибрали осиротілі рядки, перерахували всіх, стан скинуто.
    expect(h.sweeps).toHaveLength(1);
    expect((h.sweeps[0] as { where: { syncedAt: { lt: Date } } }).where.syncedAt.lt).toBeInstanceOf(Date);
    expect(h.recomputeAllCalls()).toBe(1);
    expect(h.state()?.watermarkHex).toBeNull();
    expect(h.state()?.watermarkInt).toBe(3n);
  });

  it('за один прогін не більше 5 порцій, прохід лишається незавершеним', async () => {
    let next = 1;
    const h = harness({
      cursor: null,
      chunk: () => Array.from({ length: 2000 }, () => row(next++)),
    });
    await h.run();
    expect(chunkQueries(h.queries)).toHaveLength(5);
    expect(h.state()?.watermarkInt).toBe(10_000n);
    expect(h.state()?.watermarkHex).not.toBeNull();
    expect(h.recomputeAllCalls()).toBe(0);
    expect(h.sweeps).toHaveLength(0);
  });

  it('продовжує з позиції курсора', async () => {
    const h = harness({
      cursor: { watermarkInt: 500n, watermarkHex: '2026-12-28T10:00:00.000Z' },
      chunk: () => [],
    });
    await h.run();
    expect(chunkQueries(h.queries)[0]).toContain('fId > 500');
  });
});

describe('syncSettlements: звірка завершеного проходу', () => {
  const done: CursorState = { watermarkInt: 100n, watermarkHex: null };

  it('якщо кількість і сума збігаються, прохід не стартує; наступна звірка не раніше ніж за годину', async () => {
    const h = harness({
      cursor: done,
      chunk: () => [],
      remote: { c: 5, s: 100 },
      local: { c: 5, s: 100.004 },
    });
    await h.run();
    expect(chunkQueries(h.queries)).toHaveLength(0);
    expect(h.queries.filter((q) => q.includes('COUNT_BIG'))).toHaveLength(1);
    await h.run();
    expect(h.queries.filter((q) => q.includes('COUNT_BIG'))).toHaveLength(1);
    expect(h.state()?.watermarkHex).toBeNull();
  });

  it('розбіжність: попередження і новий прохід з нуля', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const h = harness({
      cursor: done,
      chunk: () => [],
      remote: { c: 6, s: 100 },
      local: { c: 5, s: 100 },
    });
    await h.run();
    expect(warn).toHaveBeenCalled();
    expect(chunkQueries(h.queries)[0]).toContain('fId > 0');
    warn.mockRestore();
  });
});

describe('runFullSync: порядок', () => {
  it('SETTLEMENTS іде одразу після DOCUMENTS', async () => {
    const h = harness({ cursor: null, chunk: () => [] });
    const calls: string[] = [];
    jest.spyOn(h.service, 'runEntitySync').mockImplementation(async (_t, _d, entity) => {
      calls.push(entity);
      return { jobId: 'j', status: 'SUCCESS', recordsRead: 0, recordsWritten: 0, durationMs: 1 };
    });
    await h.service.runFullSync('t', 'd');
    expect(calls.slice(-3)).toEqual(['DOCUMENTS', 'SETTLEMENTS', 'STORE_STOCK']);
  });
});
