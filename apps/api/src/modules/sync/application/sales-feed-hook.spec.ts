import type { PrismaService } from '@/prisma/prisma.module';
import type { SalesFactsService } from '../../shared/sales-facts.service';
import type { SalesFeedService } from '../../telegram/application/sales-feed.service';
import type { SettlementBalancesService } from './settlement-balances.service';
import type { MssqlAdapterService } from '../infrastructure/mssql-adapter.service';
import type { CredentialsCipherService } from './credentials-cipher.service';
import { type JobResult, UniproSyncService } from './unipro-sync.service';

const ok = (): JobResult => ({ jobId: 'j', status: 'SUCCESS', recordsRead: 0, recordsWritten: 0, durationMs: 1 });
const failed = (): JobResult => ({ ...ok(), status: 'FAILED', errorMessage: 'timeout' });

function setup(feed: Partial<SalesFeedService>, byEntity: Record<string, JobResult> = {}) {
  const service = new UniproSyncService(
    {} as PrismaService,
    {} as CredentialsCipherService,
    {} as MssqlAdapterService,
    {} as SalesFactsService,
    feed as SalesFeedService,
    {} as SettlementBalancesService,
  );
  jest
    .spyOn(service, 'runEntitySync')
    .mockImplementation(async (_t, _d, entity) => byEntity[entity] ?? ok());
  return service;
}

describe('стрічка продажів після синку документів', () => {
  it('успішний DOCUMENTS у швидкому циклі викликає notifyNewSales рівно раз', async () => {
    const notify = jest.fn(async () => undefined);
    await setup({ notifyNewSales: notify }).runQuickSync('t', 'd');
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith('t', 'd');
  });

  it('повний синк теж викликає її один раз (після DOCUMENTS)', async () => {
    const notify = jest.fn(async () => undefined);
    await setup({ notifyNewSales: notify }).runFullSync('t', 'd');
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('невдалий DOCUMENTS не викликає стрічку', async () => {
    const notify = jest.fn(async () => undefined);
    await setup({ notifyNewSales: notify }, { DOCUMENTS: failed() }).runQuickSync('t', 'd');
    expect(notify).not.toHaveBeenCalled();
  });

  it('збій стрічки (відхилений проміс чи синхронний виняток) не ламає синк', async () => {
    const rejecting = setup({ notifyNewSales: async () => Promise.reject(new Error('boom')) });
    await expect(rejecting.runQuickSync('t', 'd')).resolves.toHaveLength(2);
    const throwing = setup({
      notifyNewSales: () => {
        throw new Error('sync boom');
      },
    });
    await expect(throwing.runQuickSync('t', 'd')).resolves.toHaveLength(2);
  });
});
