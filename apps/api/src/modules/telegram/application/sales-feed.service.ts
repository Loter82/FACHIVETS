import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.module';
import { TelegramApiService } from '../infrastructure/telegram-api.service';
import { findCustomerSales, findLatestCustomerSale, findNewSales, type NewSale } from './new-sales.query';
import { formatCustomerReceiptMessages, formatSaleMessages } from './sale-message';
import { SubscribersService } from './subscribers.service';

/** Скільки продажів надсилаємо за один цикл; решту забере наступний. */
const MAX_SALES_PER_CYCLE = 20;
/** Скільки нових чеків надсилаємо одному клієнту за цикл. */
const MAX_CUSTOMER_SALES_PER_CYCLE = 10;

/**
 * Історія (останній чек) стартує не раніше ніж через 2 хвилини після схвалення: чек, пробитий
 * біля каси, має встигнути синхронізуватись і «відлежатись» (1 хв), інакше він випаде з історії.
 */
const HISTORY_SETTLE_MS = 120_000;

type CustomerSub = Awaited<ReturnType<SubscribersService['customerSubscribers']>>[number];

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

    try {
      await this.notifyStaff(tenantId, dataSourceId, state.baselineAt);
    } catch (err) {
      // Збій стрічки персоналу не повинен блокувати чеки клієнтам.
      this.logger.warn(`Staff feed failed for ${dataSourceId}: ${(err as Error).message}`);
    }
    await this.notifyCustomers(tenantId, dataSourceId);
  }

  private async notifyStaff(tenantId: string, dataSourceId: string, baselineAt: Date): Promise<void> {
    const chats = await this.subscribers.staffChatIds(tenantId);
    if (chats.length === 0) return;

    const sales = await findNewSales(this.prisma, tenantId, dataSourceId, baselineAt, MAX_SALES_PER_CYCLE);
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

  /** Надсилає всі частини чеку; 'blocked' — чат недоступний, 'failed' — тимчасова помилка. */
  private async sendReceipt(chat: bigint, sale: NewSale): Promise<'ok' | 'blocked' | 'failed'> {
    for (const text of formatCustomerReceiptMessages(sale)) {
      const r = await this.api.sendMessage(chat, text);
      if (!r.ok) {
        if (!r.blocked) this.logger.warn(`Telegram send to ${chat} failed: ${r.error}`);
        return r.blocked ? 'blocked' : 'failed';
      }
    }
    return 'ok';
  }

  private async markCustomerSent(tenantId: string, dataSourceId: string, sale: NewSale, chat: bigint): Promise<void> {
    await this.prisma.customerSaleNotification.createMany({
      data: [{ tenantId, dataSourceId, documentExternalId: sale.documentExternalId, chatId: chat }],
      skipDuplicates: true,
    });
  }

  private async notifyCustomers(tenantId: string, dataSourceId: string): Promise<void> {
    const customers = await this.subscribers.customerSubscribers(tenantId, dataSourceId);
    for (const c of customers) {
      try {
        await this.notifyCustomer(tenantId, dataSourceId, c);
      } catch (err) {
        this.logger.warn(`Customer receipts failed for chat ${c.chatId}: ${(err as Error).message}`);
      }
    }
  }

  private async notifyCustomer(tenantId: string, dataSourceId: string, c: CustomerSub): Promise<void> {
    // До історії нові чеки не шлемо: інакше порядок «історія → нові» зламається.
    if (!c.historySent && Date.now() - c.since.getTime() < HISTORY_SETTLE_MS) return;
    if (!c.historySent) {
      // Історія: останній чек будь-якого віку (клієнт міг зареєструватись уже після покупки).
      const last = await findLatestCustomerSale(this.prisma, tenantId, dataSourceId, c.partnerExternalId, c.chatId);
      if (last) {
        const r = await this.sendReceipt(c.chatId, last);
        if (r === 'blocked') return void (await this.subscribers.revokeByChatId(tenantId, c.chatId));
        if (r === 'failed') return;
        await this.markCustomerSent(tenantId, dataSourceId, last, c.chatId);
      }
      await this.subscribers.markHistorySent(tenantId, c.id);
    }
    const sales = await findCustomerSales(
      this.prisma,
      tenantId,
      dataSourceId,
      c.partnerExternalId,
      c.chatId,
      c.since,
      MAX_CUSTOMER_SALES_PER_CYCLE,
    );
    for (const sale of sales) {
      const r = await this.sendReceipt(c.chatId, sale);
      if (r === 'blocked') return void (await this.subscribers.revokeByChatId(tenantId, c.chatId));
      if (r === 'failed') return; // зберігаємо порядок: повторимо з цього чеку в наступному циклі
      await this.markCustomerSent(tenantId, dataSourceId, sale, c.chatId);
    }
  }
}
