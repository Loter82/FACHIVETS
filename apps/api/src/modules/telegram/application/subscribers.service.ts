import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.module';
import { TelegramApiService, type TelegramUpdate } from '../infrastructure/telegram-api.service';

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

  /** Обробляє оновлення від Telegram; цікавить лише /start. */
  async handleUpdate(tenantId: string, u: TelegramUpdate): Promise<void> {
    const msg = u.message;
    const text = msg?.text?.trim();
    if (!msg || !text || !/^\/start(?:@\w+)?(?:\s|$)/.test(text)) return;

    const chatId = BigInt(msg.chat.id);
    const existing = await this.prisma.telegramSubscriber.findUnique({
      where: { tenantId_chatId: { tenantId, chatId } },
    });
    if (existing) {
      await this.api.sendMessage(
        chatId,
        existing.approved
          ? 'Ви вже підключені: нові продажі надходитимуть сюди.'
          : 'Заявку вже подано. Очікуйте схвалення власника.',
      );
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
    await this.api.sendMessage(chatId, 'Дякую! Заявку надіслано. Очікуйте схвалення власника.');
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
