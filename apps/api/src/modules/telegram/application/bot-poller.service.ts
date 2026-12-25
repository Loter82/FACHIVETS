import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.module';
import { TelegramApiService } from '../infrastructure/telegram-api.service';
import { SubscribersService } from './subscribers.service';

/** Long polling getUpdates: приймає /start від майбутніх підписників. Без токена не стартує. */
@Injectable()
export class BotPollerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BotPollerService.name);
  private static readonly INITIAL_DELAY_MS = 20_000;
  private static readonly POLL_TIMEOUT_SEC = 25;
  private static readonly ERROR_PAUSE_MS = 5_000;
  private stopped = false;
  private starter: NodeJS.Timeout | null = null;
  private offset = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly api: TelegramApiService,
    private readonly subscribers: SubscribersService,
  ) {}

  onModuleInit(): void {
    if (!this.api.enabled) {
      this.logger.log('TELEGRAM_BOT_TOKEN is not set — bot polling disabled');
      return;
    }
    this.starter = setTimeout(() => void this.loop(), BotPollerService.INITIAL_DELAY_MS);
    this.starter.unref?.();
  }

  onModuleDestroy(): void {
    this.stopped = true;
    if (this.starter) clearTimeout(this.starter);
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((r) => {
      const t = setTimeout(r, ms);
      t.unref?.();
    });
  }

  private async loop(): Promise<void> {
    this.logger.log('Telegram bot polling started');
    while (!this.stopped) {
      const started = Date.now();
      try {
        const tenant = await this.prisma.tenant.findFirst({
          where: { status: 'ACTIVE' },
          orderBy: { createdAt: 'asc' },
          select: { id: true },
        });
        const updates = await this.api.getUpdates(this.offset, BotPollerService.POLL_TIMEOUT_SEC);
        for (const u of updates) {
          this.offset = Math.max(this.offset, u.update_id + 1);
          if (tenant) await this.subscribers.handleUpdate(tenant.id, u);
        }
        // getUpdates ковтає помилки й повертає []: швидка порожня відповідь = збій, не крутимо цикл упритул.
        if (updates.length === 0 && Date.now() - started < 2_000) {
          await this.sleep(BotPollerService.ERROR_PAUSE_MS);
        }
      } catch (err) {
        this.logger.warn(`Bot polling error: ${(err as Error).message}`);
        await this.sleep(BotPollerService.ERROR_PAUSE_MS);
      }
    }
  }
}
