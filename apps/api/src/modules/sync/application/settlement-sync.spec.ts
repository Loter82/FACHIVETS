import { Logger } from '@nestjs/common';
import type { PrismaService } from '@/prisma/prisma.module';
import type { SalesFactsService } from '../../shared/sales-facts.service';
import type { SalesFeedService } from '../../telegram/application/sales-feed.service';
import type { MssqlAdapterService } from '../infrastructure/mssql-adapter.service';
import type { CredentialsCipherService } from './credentials-cipher.service';
import { SettlementBalancesService } from './settlement-balances.service';
import { UniproSyncService } from './unipro-sync.service';

const ctx = { tenantId: 't', dataSourceId: 'd' };

function docRow(id: number): Record<string, unknown> {
  return {
    fId: id,
    fGUID1: 1,
    fGUID2: 2,
    fDocType: 2,
    fState: 0,
    fDateTime: new Date('2026-12-27T10:00:00Z'),
    fDocSum: 10,
    fRV: Buffer.from('0000000000000001', 'hex'),
  };
}

function settlementRow(id: number, partId: number, docId: number): Record<string, unknown> {
  return {
    fId: id,
    fPartId: partId,
    fDocId: docId,
    fSign: -1,
    fSum: 10,
    fDateTime: new Date('2026-12-27T10:00:00Z'),
    fOperType: 2,
  };
}

function makeHarness(opts: { settlementQuery: (sql: string) => Promise<unknown[]>; oldPartners?: number[] }) {
  const queries: string[] = [];
  const recomputed: number[][] = [];
  const created: unknown[] = [];
  const deletedWhere: unknown[] = [];
  let docsServed = false;

  const mssql = {
    query: async (_c: unknown, sql: string) => {
      queries.push(sql);
      if (sql.includes('FROM dbo.uniDocuments')) {
        if (docsServed) return [];
        docsServed = true;
        return [docRow(10), docRow(11)];
      }
      if (sql.includes('FROM dbo.uniDocGoods')) return [];
      if (sql.includes('FROM dbo.uniAMSettlement')) return opts.settlementQuery(sql);
      return [];
    },
  };
  const tx = {
    mirrorDocument: { deleteMany: async () => ({ count: 0 }), createMany: async () => ({ count: 2 }) },
    mirrorDocumentItem: { deleteMany: async () => ({ count: 0 }), createMany: async () => ({ count: 0 }) },
    mirrorSettlement: {
      findMany: async () => (opts.oldPartners ?? []).map((partnerId) => ({ partnerId })),
      deleteMany: async (a: unknown) => {
        deletedWhere.push(a);
        return { count: 0 };
      },
      createMany: async (a: unknown) => {
        created.push(a);
        return { count: 0 };
      },
    },
  };
  const prisma = {
    syncCursor: { findUnique: async () => null },
    $transaction: async (fn: (t: unknown) => unknown) => fn(tx),
  };
  const balances = {
    recompute: async (_t: string, _d: string, ids: number[]) => {
      recomputed.push(ids);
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
      service as unknown as { syncDocuments: (c: typeof ctx, cr: unknown) => Promise<{ read: number; written: number }> }
    ).syncDocuments(ctx, {});
  return { run, queries, recomputed, created, deletedWhere };
}

describe('syncDocuments: журнал розрахунків разом з документами', () => {
  it('тягне рядки журналу тієї ж порції документів', async () => {
    const h = makeHarness({ settlementQuery: async () => [] });
    await h.run();
    const q = h.queries.find((s) => s.includes('FROM dbo.uniAMSettlement'));
    expect(q).toContain('WHERE fDocId IN (10,11)');
  });

  it('перераховує баланси і старого, і нового клієнта без дублів', async () => {
    const h = makeHarness({
      settlementQuery: async () => [settlementRow(1, 7, 10), settlementRow(2, 7, 11)],
      oldPartners: [5, 7],
    });
    await h.run();
    expect(h.recomputed).toHaveLength(1);
    expect([...h.recomputed[0]!].sort((a, b) => a - b)).toEqual([5, 7]);
    expect(h.created).toHaveLength(1);
  });

  it('збій читання журналу не зупиняє синк документів', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const h = makeHarness({
      settlementQuery: async () => {
        throw new Error('timeout');
      },
    });
    const out = await h.run();
    expect(out.read).toBe(2);
    expect(out.written).toBe(2);
    expect(h.recomputed).toHaveLength(0);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('SettlementBalancesService', () => {
  function makeService() {
    const sqls: string[] = [];
    const prisma = {
      $executeRaw: async (q: { sql: string }) => {
        sqls.push(q.sql);
        return 0;
      },
    };
    return { service: new SettlementBalancesService(prisma as unknown as PrismaService), sqls };
  }

  it('без клієнтів нічого не робить', async () => {
    const { service, sqls } = makeService();
    await service.recompute('t', 'd', []);
    expect(sqls).toHaveLength(0);
  });

  it('450 клієнтів іде 3 порціями по 200, кожна: оновлення і прибирання порожніх', async () => {
    const { service, sqls } = makeService();
    await service.recompute('t', 'd', Array.from({ length: 450 }, (_, i) => i + 1));
    expect(sqls).toHaveLength(6);
    expect(sqls.filter((s) => s.includes('ON CONFLICT'))).toHaveLength(3);
    expect(sqls.filter((s) => s.includes('DELETE FROM customer_balances'))).toHaveLength(3);
  });

  it('recomputeAll рахує всіх клієнтів джерела без списку id', async () => {
    const { service, sqls } = makeService();
    await service.recomputeAll('t', 'd');
    expect(sqls).toHaveLength(2);
    expect(sqls[0]).toContain('ON CONFLICT');
    expect(sqls[0]).not.toContain(' IN (');
  });
});
