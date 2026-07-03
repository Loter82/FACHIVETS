import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from '@/prisma/prisma.module';
import { SYNC_QUEUE_NAME } from '../infrastructure/sync-queue.module';

/** Payload одного sync-job'а. */
export interface SyncJobPayload {
  tenantId: string;
  dataSourceId: string;
  triggeredBy: 'scheduler' | 'manual';
}

const SCHEDULER_KEY_PREFIX = 'ds:';
/** Максимальний час на BullMQ операцію — щоб не зависнути, якщо Redis мертвий. */
const BULLMQ_OP_TIMEOUT_MS = 5_000;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(
        () => reject(new Error(`${label} timed out after ${ms}ms (Redis unreachable?)`)),
        ms,
      ),
    ),
  ]);
}

/**
 * SyncSchedulerService — керує repeatable BullMQ-jobами для DataSource'ів.
 *
 * УВАГА: основний планувальник тепер — це in-process AutoSyncCronService,
 * який не залежить від Redis. Цей клас лишається як legacy-шлях: якщо Redis
 * доступний, планувальники теж будуть, і BullMQ Worker паралельно
 * оброблятиме черги. Захист від подвійних runFullSync — через DB-lock
 * (SyncJob.status = 'RUNNING') всередині runEntitySync + перевірку в
 * AutoSyncCronService.
 *
 *  • enroll — створити/оновити розклад
 *  • unenroll — видалити розклад
 *  • bootstrap — на старті модуля синхронізувати стан із БД (актуалізує планувальники
 *    для всіх ACTIVE DataSource'ів з autoSyncEnabled=true)
 *
 * Всі методи мають внутрішній 5-сек. таймаут на BullMQ-операції, щоб виклики
 * не зависали, коли Redis недоступний.
 */
@Injectable()
export class SyncSchedulerService implements OnModuleInit {
  private readonly logger = new Logger(SyncSchedulerService.name);

  constructor(
    @InjectQueue(SYNC_QUEUE_NAME) private readonly queue: Queue<SyncJobPayload>,
    private readonly prisma: PrismaService,
  ) {}

  async onModuleInit(): Promise<void> {
    // Не блокуємо старт застосунку: bootstrap відпускаємо у фон із таймаутом.
    void this.bootstrap();
  }

  /** На старті додатку — синхронізувати планувальники з БД. */
  async bootstrap(): Promise<void> {
    try {
      const sources = await this.prisma.dataSource.findMany({
        where: { status: 'ACTIVE', autoSyncEnabled: true },
        include: { tenant: { select: { status: true } } },
      });
      // Паралельно, щоб N-таймаутів по 5 сек не додавалися послідовно.
      const results = await Promise.allSettled(
        sources
          .filter((s) => s.tenant.status === 'ACTIVE')
          .map((s) => this.enroll(s.tenantId, s.id, s.syncIntervalMinutes)),
      );
      const enrolled = results.filter((r) => r.status === 'fulfilled').length;
      this.logger.log(
        `Bootstrap: enrolled ${enrolled}/${sources.length} data sources via BullMQ ` +
          `(auto-sync also handled in-process by AutoSyncCronService).`,
      );
    } catch (err) {
      // Redis може бути недоступний — не валити застосунок; auto-sync працює через
      // AutoSyncCronService незалежно.
      this.logger.warn(
        `Bootstrap failed (Redis available?): ${(err as Error).message}`,
      );
    }
  }

  /** Створити/оновити repeatable-job для DataSource. */
  async enroll(tenantId: string, dataSourceId: string, intervalMinutes: number): Promise<void> {
    const clamped = Math.max(5, Math.min(1440, intervalMinutes));
    const every = clamped * 60_000;
    const key = SCHEDULER_KEY_PREFIX + dataSourceId;
    try {
      // upsertJobScheduler (BullMQ v5+) — атомарно створює/оновлює розклад.
      await withTimeout(
        this.queue.upsertJobScheduler(
          key,
          { every },
          {
            name: 'sync',
            data: { tenantId, dataSourceId, triggeredBy: 'scheduler' },
            opts: {
              removeOnComplete: 100,
              removeOnFail: 200,
              attempts: 1,
            },
          },
        ),
        BULLMQ_OP_TIMEOUT_MS,
        `enroll(ds=${dataSourceId})`,
      );
      await this.prisma.dataSource.update({
        where: { id: dataSourceId },
        data: { nextScheduledAt: new Date(Date.now() + every) },
      });
      this.logger.log(`Enrolled ds=${dataSourceId} every=${clamped}min`);
    } catch (err) {
      // Не блокуємо UI-flow: автосинк тепер тримається на AutoSyncCronService.
      this.logger.warn(
        `BullMQ enroll ds=${dataSourceId} skipped: ${(err as Error).message}`,
      );
    }
  }

  /** Видалити repeatable-job (при вимкненні auto-sync або видаленні джерела). */
  async unenroll(dataSourceId: string): Promise<void> {
    const key = SCHEDULER_KEY_PREFIX + dataSourceId;
    try {
      await withTimeout(
        this.queue.removeJobScheduler(key),
        BULLMQ_OP_TIMEOUT_MS,
        `unenroll(ds=${dataSourceId})`,
      );
      this.logger.log(`Unenrolled ds=${dataSourceId}`);
    } catch (err) {
      this.logger.warn(`Unenroll ds=${dataSourceId} skipped: ${(err as Error).message}`);
    }
    await this.prisma.dataSource
      .update({
        where: { id: dataSourceId },
        data: { nextScheduledAt: null },
      })
      .catch(() => undefined);
  }

  /** Виконати одноразовий job негайно (з UI-кнопки "Синхронізувати зараз"). */
  async triggerNow(tenantId: string, dataSourceId: string): Promise<string> {
    try {
      const job = await withTimeout(
        this.queue.add(
          'sync',
          { tenantId, dataSourceId, triggeredBy: 'manual' },
          { removeOnComplete: 100, removeOnFail: 200, attempts: 1 },
        ),
        BULLMQ_OP_TIMEOUT_MS,
        `triggerNow(ds=${dataSourceId})`,
      );
      return job.id ?? '';
    } catch (err) {
      this.logger.warn(
        `BullMQ triggerNow ds=${dataSourceId} failed: ${(err as Error).message}`,
      );
      return '';
    }
  }
}
