import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.module';
import { TelegramApiService, type TelegramUpdate } from '../infrastructure/telegram-api.service';
import { normalizePhone } from './phone';

const SHARE_KEYBOARD = {
  keyboard: [[{ text: '📱 Поділитися номером', request_contact: true }]],
  resize_keyboard: true,
  one_time_keyboard: true,
};

export interface SubscriberDto {
  id: string;
  chatId: string;
  username: string | null;
  firstName: string | null;
  approved: boolean;
  createdAt: Date;
}

@Injectable()
export class SubscribersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly api: TelegramApiService,
  ) {}

  /** Обробляє оновлення від Telegram: /start, /stop і контакт (номер телефону). */
  async handleUpdate(tenantId: string, u: TelegramUpdate): Promise<void> {
    const msg = u.message;
    if (!msg) return;
    if (msg.contact) return this.handleContact(tenantId, msg);
    const text = msg.text?.trim();
    if (!text) return;
    if (/^\/stop(?:@\w+)?(?:\s|$)/.test(text)) return this.handleStop(tenantId, msg);
    if (!/^\/start(?:@\w+)?(?:\s|$)/.test(text)) return;

    const chatId = BigInt(msg.chat.id);
    const existing = await this.prisma.telegramSubscriber.findUnique({
      where: { tenantId_chatId: { tenantId, chatId } },
    });
    if (existing) {
      if (existing.approved) {
        await this.api.sendMessage(
          chatId,
          existing.partnerExternalId != null
            ? 'Ви вже підключені: чеки ваших покупок надходитимуть сюди.'
            : 'Ви вже підключені: нові продажі надходитимуть сюди.',
        );
      } else {
        await this.api.sendMessage(
          chatId,
          'Заявку вже подано. Очікуйте схвалення власника.',
          existing.phone ? undefined : { replyMarkup: SHARE_KEYBOARD },
        );
      }
      return;
    }
    await this.prisma.telegramSubscriber.create({
      data: {
        tenantId,
        chatId,
        username: msg.from?.username ?? null,
        firstName: msg.from?.first_name ?? null,
        approved: false,
      },
    });
    await this.api.sendMessage(
      chatId,
      'Дякую! Заявку надіслано, очікуйте схвалення власника. Щоб отримувати чеки своїх покупок, поділіться номером телефону кнопкою нижче.',
      { replyMarkup: SHARE_KEYBOARD },
    );
  }

  private async handleContact(tenantId: string, msg: NonNullable<TelegramUpdate['message']>): Promise<void> {
    const chatId = BigInt(msg.chat.id);
    const contact = msg.contact!;
    // Приймаємо лише власний контакт: user_id контакту має збігатися з відправником.
    if (contact.user_id === undefined || contact.user_id !== msg.from?.id) {
      await this.api.sendMessage(
        chatId,
        'Поділіться, будь ласка, власний номер кнопкою нижче: чужий контакт ми не приймаємо.',
        { replyMarkup: SHARE_KEYBOARD },
      );
      return;
    }
    const phone = normalizePhone(contact.phone_number);
    const existing = await this.prisma.telegramSubscriber.findUnique({
      where: { tenantId_chatId: { tenantId, chatId } },
    });
    if (existing) {
      await this.prisma.telegramSubscriber.update({
        where: { tenantId_chatId: { tenantId, chatId } },
        data: { phone },
      });
    } else {
      await this.prisma.telegramSubscriber.create({
        data: {
          tenantId,
          chatId,
          username: msg.from?.username ?? null,
          firstName: msg.from?.first_name ?? null,
          approved: false,
          phone,
        },
      });
    }
    await this.api.sendMessage(chatId, 'Дякуємо! Номер отримано, очікуйте підтвердження від магазину.', {
      replyMarkup: { remove_keyboard: true },
    });
  }

  private async handleStop(tenantId: string, msg: NonNullable<TelegramUpdate['message']>): Promise<void> {
    const chatId = BigInt(msg.chat.id);
    await this.revokeByChatId(tenantId, chatId);
    await this.api.sendMessage(chatId, 'Сповіщення вимкнено. Щоб підключитися знову, напишіть /start.', {
      replyMarkup: { remove_keyboard: true },
    });
  }

  async list(tenantId: string): Promise<SubscriberDto[]> {
    const rows = await this.prisma.telegramSubscriber.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      id: r.id,
      chatId: String(r.chatId),
      username: r.username,
      firstName: r.firstName,
      approved: r.approved,
      createdAt: r.createdAt,
    }));
  }

  async setApproved(tenantId: string, id: string, approved: boolean): Promise<void> {
    await this.prisma.telegramSubscriber.updateMany({ where: { tenantId, id }, data: { approved } });
  }

  async approvedChatIds(tenantId: string): Promise<bigint[]> {
    const rows = await this.prisma.telegramSubscriber.findMany({ where: { tenantId, approved: true } });
    return rows.map((r) => r.chatId);
  }

  async revokeByChatId(tenantId: string, chatId: bigint): Promise<void> {
    await this.prisma.telegramSubscriber.updateMany({
      where: { tenantId, chatId },
      data: { approved: false },
    });
  }
}
