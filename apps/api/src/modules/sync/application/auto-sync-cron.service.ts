import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.module';
import { UniproSyncService } from './unipro-sync.service';

/**
 * AutoSyncCronService — in-process планувальник автосинку.
 *
 * Раз на хвилину переглядає активні `DataSource`-и з `autoSyncEnabled=true`
 * і запускає `runFullSync` для тих, чий `syncIntervalMinutes` минув з часу
 * `lastAutoRunAt`. Fire-and-forget: HTTP не залежить, повторні tick-и
 * пропускають вже запущені sync-и через два рівні захисту:
 *   1) in-memory `Set` — швидка перевірка в тому ж процесі
 *   2) БД: `SyncJob.status = 'RUNNING'` для цього dataSourceId — захист від
 *      гонки з ручним trigger endpoint або BullMQ-воркером, якщо той все ж
 *      колись оживе.
 *
 * Redis / BullMQ для роботи цього планувальника не потрібні.
 */
@Injectable()
export class AutoSyncCronService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AutoSyncCronService.name);
  /** Інтервал перевірки; сам синк відбувається у власному темпі кожного джерела. */
  private static readonly TICK_MS = 60_000;
  /** Затримка першого tick-у, щоб дати API нормально стартувати (міграції, DI). */
  private static readonly INITIAL_DELAY_MS = 15_000;
  private readonly running = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private starter: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: UniproSyncService,
  ) {}

  private lastPruneAt = 0;

  onModuleInit(): void {
    this.starter = setTimeout(() => {
      void this.tick();
    }, AutoSyncCronService.INITIAL_DELAY_MS);
    this.timer = setInterval(() => {
      void this.tick();
    }, AutoSyncCronService.TICK_MS);
    this.logger.log(
      `AutoSync cron enabled — tick every ${AutoSyncCronService.TICK_MS / 1000}s`,
    );
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.starter) clearTimeout(this.starter);
    this.timer = null;
    this.starter = null;
  }

  /**
   * Один tick — знайти всі due-джерела та стартувати їх fire-and-forget.
   * Одна помилка на одному джерелі не блокує решту.
   */
  private async tick(): Promise<void> {
    await this.sync.reapStaleJobs().catch((err: Error) => {
      this.logger.warn(`AutoSync tick — cannot close stale jobs: ${err.message}`);
    });

    if (Date.now() - this.lastPruneAt > 6 * 3_600_000) {
      this.lastPruneAt = Date.now();
      await this.sync.pruneOldJobs().catch((err: Error) => {
        this.logger.warn(`AutoSync tick — cannot prune old jobs: ${err.message}`);
      });
    }

    let sources;
    try {
      sources = await this.prisma.dataSource.findMany({
        where: { status: 'ACTIVE', autoSyncEnabled: true },
        include: { tenant: { select: { status: true } } },
      });
    } catch (err) {
      this.logger.warn(
        `AutoSync tick — cannot list data sources: ${(err as Error).message}`,
      );
      return;
    }

    const now = Date.now();
    for (const ds of sources) {
      if (ds.tenant.status !== 'ACTIVE') continue;
      if (this.running.has(ds.id)) continue;

      const intervalMs = Math.max(5, ds.syncIntervalMinutes) * 60_000;
      const lastRun = ds.lastAutoRunAt?.getTime() ?? 0;
      if (now - lastRun < intervalMs) continue;

      // Захист від подвійного запуску: якщо якийсь job вже в RUNNING (напр.
      // від ручного trigger або legacy BullMQ-воркера) — пропускаємо цей tick.
      const dbRunning = await this.prisma.syncJob
        .findFirst({
          where: {
            tenantId: ds.tenantId,
            dataSourceId: ds.id,
            status: 'RUNNING',
          },
          select: { id: true },
        })
        .catch(() => null);
      if (dbRunning) continue;

      this.running.add(ds.id);
      this.launchSync(ds.tenantId, ds.id);
    }
  }

  private launchSync(tenantId: string, dataSourceId: string): void {
    void (async () => {
      const startedAt = new Date();
      try {
        // Пишемо lastAutoRunAt ОДРАЗУ — щоб наступні tick-и не стартували
        // паралельний sync, навіть якщо цей займе довго.
        await this.prisma.dataSource.update({
          where: { id: dataSourceId },
          data: { lastAutoRunAt: startedAt },
        });
        this.logger.log(
          `AutoSync start tenant=${tenantId} ds=${dataSourceId}`,
        );
        await this.sync.runFullSync(tenantId, dataSourceId);
        const durMs = Date.now() - startedAt.getTime();
        this.logger.log(
          `AutoSync done tenant=${tenantId} ds=${dataSourceId} in ${durMs}ms`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.error(
          `AutoSync failed tenant=${tenantId} ds=${dataSourceId}: ${msg}`,
        );
      } finally {
        this.running.delete(dataSourceId);
      }
    })();
  }
}
