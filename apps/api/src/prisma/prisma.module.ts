import { Global, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

const MIN_POOL_SIZE = 10;

/**
 * Prisma за замовчуванням бере пул із (CPU*2+1) з'єднань, а на контейнері це
 * може бути 1: тоді одна довга операція (перебудова фактів, синк) блокує всі
 * запити (P2024 «Timed out fetching a new connection»). Гарантуємо розумний
 * мінімум, не чіпаючи DATABASE_URL у налаштуваннях.
 */
function datasourceUrlWithPool(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    const current = Number(url.searchParams.get('connection_limit') ?? 0);
    if (!(current >= MIN_POOL_SIZE)) url.searchParams.set('connection_limit', String(MIN_POOL_SIZE));
    const timeout = Number(url.searchParams.get('pool_timeout') ?? 0);
    if (!(timeout >= 20)) url.searchParams.set('pool_timeout', '20');
    return url.toString();
  } catch {
    return undefined;
  }
}

class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    const url = datasourceUrlWithPool(process.env.DATABASE_URL);
    super(url ? { datasourceUrl: url } : undefined);
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}

export { PrismaService };
