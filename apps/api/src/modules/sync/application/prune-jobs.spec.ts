import type { PrismaService } from '@/prisma/prisma.module';
import type { SalesFactsService } from '../../shared/sales-facts.service';
import type { SalesFeedService } from '../../telegram/application/sales-feed.service';
import type { SettlementBalancesService } from './settlement-balances.service';
import type { MssqlAdapterService } from '../infrastructure/mssql-adapter.service';
import type { CredentialsCipherService } from './credentials-cipher.service';
import { UniproSyncService } from './unipro-sync.service';

describe('pruneOldJobs', () => {
  it('видаляє журнал старший за 30 днів, але не виконувані завдання', async () => {
    let where: { createdAt: { lt: Date }; status: { not: string } } | undefined;
    const prisma = {
      syncJob: {
        deleteMany: async (args: { where: typeof where }) => {
          where ??= args.where; // перший виклик — загальний 30-денний поріг
          return { count: 7 };
        },
      },
    } as unknown as PrismaService;
    const service = new UniproSyncService(
      prisma,
      {} as CredentialsCipherService,
      {} as MssqlAdapterService,
      {} as SalesFactsService,
      { notifyNewSales: async () => undefined } as unknown as SalesFeedService,
    {} as SettlementBalancesService,
    );
    await service.pruneOldJobs();
    const days = (Date.now() - where!.createdAt.lt.getTime()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThan(30.1);
    expect(where!.status).toEqual({ not: 'RUNNING' });
  });
});
