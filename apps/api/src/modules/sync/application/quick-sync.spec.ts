import type { PrismaService } from '@/prisma/prisma.module';
import type { SalesFactsService } from '../../shared/sales-facts.service';
import type { SalesFeedService } from '../../telegram/application/sales-feed.service';
import type { SettlementBalancesService } from './settlement-balances.service';
import type { MssqlAdapterService } from '../infrastructure/mssql-adapter.service';
import type { CredentialsCipherService } from './credentials-cipher.service';
import { UniproSyncService } from './unipro-sync.service';

function makeService(prisma: unknown): UniproSyncService {
  return new UniproSyncService(
    prisma as PrismaService,
    {} as CredentialsCipherService,
    {} as MssqlAdapterService,
    {} as SalesFactsService,
    { notifyNewSales: async () => undefined } as unknown as SalesFeedService,
    {} as SettlementBalancesService,
  );
}

describe('runQuickSync', () => {
  it('тягне лише документи й залишки, без довідників', async () => {
    const service = makeService({});
    const calls: string[] = [];
    jest.spyOn(service, 'runEntitySync').mockImplementation(async (_t, _d, entity) => {
      calls.push(entity);
      return { jobId: 'j', status: 'SUCCESS', recordsRead: 0, recordsWritten: 0, durationMs: 1 };
    });
    await service.runQuickSync('t', 'd');
    expect(calls).toEqual(['DOCUMENTS', 'STORE_STOCK']);
  });

  it('збій документів не заважає залишкам, а втрата зв’язку зупиняє', async () => {
    const service = makeService({});
    const calls: string[] = [];
    const spy = jest.spyOn(service, 'runEntitySync');
    spy.mockImplementation(async (_t, _d, entity) => {
      calls.push(entity);
      return {
        jobId: 'j',
        status: 'FAILED',
        recordsRead: 0,
        recordsWritten: 0,
        durationMs: 1,
        errorMessage: 'timeout',
      };
    });
    await service.runQuickSync('t', 'd');
    expect(calls).toEqual(['DOCUMENTS', 'STORE_STOCK']);

    calls.length = 0;
    spy.mockImplementation(async (_t, _d, entity) => {
      calls.push(entity);
      return {
        jobId: 'j',
        status: 'FAILED',
        recordsRead: 0,
        recordsWritten: 0,
        durationMs: 1,
        errorMessage: 'Failed to connect to 1.2.3.4:1433',
      };
    });
    await service.runQuickSync('t', 'd');
    expect(calls).toEqual(['DOCUMENTS']);
  });
});

describe('pruneOldJobs: порожні записи', () => {
  it('успішні записи без змін видаляються вже через 2 доби', async () => {
    const wheres: Array<Record<string, unknown>> = [];
    const prisma = {
      syncJob: {
        deleteMany: async (args: { where: Record<string, unknown> }) => {
          wheres.push(args.where);
          return { count: 0 };
        },
      },
    };
    await makeService(prisma).pruneOldJobs();
    const empty = wheres.find((w) => w.recordsWritten === 0);
    expect(empty).toBeDefined();
    expect(empty!.status).toBe('SUCCESS');
    const days = (Date.now() - (empty!.createdAt as { lt: Date }).lt.getTime()) / 86_400_000;
    expect(days).toBeGreaterThan(1.9);
    expect(days).toBeLessThan(2.1);
  });
});
