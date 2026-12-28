import type { PrismaService } from '@/prisma/prisma.module';
import type { SalesFactsService } from '../../shared/sales-facts.service';
import type { SalesFeedService } from '../../telegram/application/sales-feed.service';
import type { SettlementBalancesService } from './settlement-balances.service';
import type { MssqlAdapterService } from '../infrastructure/mssql-adapter.service';
import type { CredentialsCipherService } from './credentials-cipher.service';
import { UniproSyncService } from './unipro-sync.service';

interface Job {
  id: string;
  status: string;
  startedAt: Date;
  errorMessage?: string;
}

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

/** Фейк меж: таблиця sync_jobs у пам'яті та MSSQL, що ніколи не відповідає. */
const setup = (jobs: Job[]) => {
  const prisma = {
    dataSource: { findFirst: async () => ({ type: 'UNIPRO_MSSQL', credentialsCipher: '' }) },
    syncJob: {
      create: async ({ data }: { data: Job }) => {
        const job = { ...data, id: 'live' };
        jobs.push(job);
        return job;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { status: string; startedAt: { lt: Date }; id: { notIn: string[] } };
        data: Partial<Job>;
      }) => {
        const hit = jobs.filter(
          (j) =>
            j.status === where.status &&
            j.startedAt < where.startedAt.lt &&
            !where.id.notIn.includes(j.id),
        );
        hit.forEach((j) => Object.assign(j, data));
        return { count: hit.length };
      },
    },
  } as unknown as PrismaService;
  const mssql = new Proxy({}, { get: () => () => new Promise(() => undefined) });
  return new UniproSyncService(
    prisma,
    { decrypt: () => ({}) } as unknown as CredentialsCipherService,
    mssql as MssqlAdapterService,
    {} as SalesFactsService,
    { notifyNewSales: async () => undefined } as unknown as SalesFeedService,
    {} as SettlementBalancesService,
  );
};

describe('reapStaleJobs', () => {
  it('закриває завдання, покинуте перезапуском сервера', async () => {
    const jobs: Job[] = [{ id: 'orphan', status: 'RUNNING', startedAt: minutesAgo(60) }];
    await setup(jobs).reapStaleJobs();
    expect(jobs[0]?.status).toBe('FAILED');
    expect(jobs[0]?.errorMessage).toContain('Перервано');
  });

  it('не чіпає свіже завдання: його ще може виконувати попередній контейнер', async () => {
    const jobs: Job[] = [{ id: 'fresh', status: 'RUNNING', startedAt: minutesAgo(2) }];
    await setup(jobs).reapStaleJobs();
    expect(jobs[0]?.status).toBe('RUNNING');
  });

  it('не чіпає довге завдання, яке виконує цей процес', async () => {
    const jobs: Job[] = [];
    const service = setup(jobs);
    void service.runEntitySync('t', 'ds', 'ENTITIES');
    await new Promise((r) => setImmediate(r));
    jobs[0]!.startedAt = minutesAgo(60);
    await service.reapStaleJobs();
    expect(jobs[0]?.status).toBe('RUNNING');
  });
});
