import type { PrismaService } from '@/prisma/prisma.module';
import type { SalesFactsService } from '../../shared/sales-facts.service';
import type { SalesFeedService } from '../../telegram/application/sales-feed.service';
import type { SettlementBalancesService } from './settlement-balances.service';
import type { MssqlAdapterService } from '../infrastructure/mssql-adapter.service';
import type { CredentialsCipherService } from './credentials-cipher.service';
import { type JobResult, UniproSyncService } from './unipro-sync.service';

const build = (prisma: unknown = {}) =>
  new UniproSyncService(
    prisma as PrismaService,
    {} as CredentialsCipherService,
    {} as MssqlAdapterService,
    {} as SalesFactsService,
    { notifyNewSales: async () => undefined } as unknown as SalesFeedService,
    {} as SettlementBalancesService,
  );

const result = (status: 'SUCCESS' | 'FAILED', errorMessage?: string): JobResult => ({
  jobId: 'j',
  status,
  recordsRead: 0,
  recordsWritten: 0,
  durationMs: 1,
  errorMessage,
});

describe('runFullSync: збій однієї сутності', () => {
  const run = async (failure: string) => {
    const service = build();
    const called: string[] = [];
    jest.spyOn(service, 'runEntitySync').mockImplementation(async (_t, _d, entity) => {
      called.push(entity);
      return entity === 'GOODS' ? result('FAILED', failure) : result('SUCCESS');
    });
    await service.runFullSync('t', 'ds');
    return called;
  };

  it('помилка бази на товарах не зупиняє документи й залишки', async () => {
    const called = await run('canceling statement due to statement timeout');
    expect(called).toContain('DOCUMENTS');
    expect(called).toContain('STORE_STOCK');
  });

  it('якщо SQL Server клієнта недоступний, решту не пробуємо: усе впаде так само', async () => {
    const called = await run('Failed to connect to 94.130.237.199:1433');
    expect(called).toEqual(['ENTITIES', 'STORES', 'USERS', 'PARTNER_GROUPS', 'PARTNERS', 'GOODS_GROUPS', 'GOODS']);
  });
});

describe('запис довідника частинами', () => {
  it('великий запис іде кількома короткими транзакціями, а не однією на 120 с', async () => {
    const transaction = jest.fn(async (run: (tx: unknown) => Promise<void>) =>
      run({ mirrorStoreStock: { deleteMany: async () => undefined, createMany: async () => undefined } }),
    );
    const prisma = {
      mirrorStoreStock: { findMany: async () => [] },
      $transaction: transaction,
    };
    const rows = Array.from({ length: 2500 }, (_, i) => ({ externalId: i + 1, payload: { n: i } }));
    const service = build(prisma) as unknown as {
      runHashDiff: (ctx: unknown, model: string, rows: unknown[]) => Promise<{ written: number }>;
    };
    const out = await service.runHashDiff({ tenantId: 't', dataSourceId: 's' }, 'mirrorStoreStock', rows);
    expect(out.written).toBe(2500);
    expect(transaction.mock.calls.length).toBeGreaterThanOrEqual(3);
  });
});
