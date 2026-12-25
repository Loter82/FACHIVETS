import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.module';
import { TelegramApiService } from '../infrastructure/telegram-api.service';
import { findNewSales } from './new-sales.query';
import { formatSaleMessages } from './sale-message';
import { SubscribersService } from './subscribers.service';

/** Скільки продажів надсилаємо за один цикл; решту забере наступний. */
const MAX_SALES_PER_CYCLE = 20;

@Injectable()
export class SalesFeedService {
  private readonly logger = new Logger(SalesFeedService.name);
  private readonly running = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly api: TelegramApiService,
    private readonly subscribers: SubscribersService,
  ) {}

  /** Викликається після синку документів. Ніколи не кидає виняток: стрічка не ламає синк. */
  async notifyNewSales(tenantId: string, dataSourceId: string): Promise<void> {
    if (!this.api.enabled) return;
    const key = `${tenantId}:${dataSourceId}`;
    if (this.running.has(key)) return;
    this.running.add(key);
    try {
      await this.run(tenantId, dataSourceId);
    } catch (err) {
      this.logger.warn(`Sales feed failed for ${dataSourceId}: ${(err as Error).message}`);
    } finally {
      this.running.delete(key);
    }
  }

  private async run(tenantId: string, dataSourceId: string): Promise<void> {
    const state = await this.prisma.telegramFeedState.findUnique({
      where: { tenantId_dataSourceId: { tenantId, dataSourceId } },
    });
    if (!state) {
      // Перший запуск: історію не розсилаємо, лише фіксуємо точку відліку.
      await this.prisma.telegramFeedState.create({
        data: { tenantId, dataSourceId, baselineAt: new Date() },
      });
      this.logger.log(`Telegram sales feed initialised for ${dataSourceId}`);
      return;
    }

    const chats = await this.subscribers.approvedChatIds(tenantId);
    if (chats.length === 0) return;

    const sales = await findNewSales(
      this.prisma,
      tenantId,
      dataSourceId,
      state.baselineAt,
      MAX_SALES_PER_CYCLE,
    );
    for (const sale of sales) {
      const parts = formatSaleMessages(sale);
      let delivered = false;
      for (const chat of chats) {
        let ok = true;
        for (const text of parts) {
          const r = await this.api.sendMessage(chat, text);
          if (!r.ok) {
            ok = false;
            if (r.blocked) await this.subscribers.revokeByChatId(tenantId, chat);
            else this.logger.warn(`Telegram send to ${chat} failed: ${r.error}`);
            break;
          }
        }
        if (ok) delivered = true;
      }
      if (delivered) {
        await this.prisma.saleNotification.createMany({
          data: [{ tenantId, dataSourceId, documentExternalId: sale.documentExternalId }],
          skipDuplicates: true,
        });
      }
    }
  }
}
