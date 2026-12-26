import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.module';
import { TelegramApiService, type TelegramUpdate } from '../infrastructure/telegram-api.service';
import type { PartnerCandidate } from './partner-match.service';
import { PartnerMatchService } from './partner-match.service';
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
  phone: string | null;
  /** Прив'язаний партнер Unipro (клієнт); null = персонал або ще не прив'язано. */
  partner: PartnerCandidate | null;
  /** Підказки за телефоном — лише для неприв'язаних підписників з телефоном. */
  candidates: PartnerCandidate[];
  createdAt: Date;
}

@Injectable()
export class SubscribersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly api: TelegramApiService,
    private readonly match: PartnerMatchService,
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
    const out: SubscriberDto[] = [];
    for (const r of rows) {
      const linked = r.partnerExternalId != null && r.dataSourceId != null;
      const partner = linked ? await this.match.get(tenantId, r.dataSourceId!, r.partnerExternalId!) : null;
      const candidates = !linked && r.phone ? await this.match.byPhone(tenantId, r.phone) : [];
      out.push({
        id: r.id,
        chatId: String(r.chatId),
        username: r.username,
        firstName: r.firstName,
        approved: r.approved,
        phone: r.phone ?? null,
        partner,
        candidates,
        createdAt: r.createdAt,
      });
    }
    return out;
  }

  private async mustFind(tenantId: string, id: string) {
    const sub = await this.prisma.telegramSubscriber.findFirst({ where: { tenantId, id } });
    if (!sub) throw new NotFoundException('Підписника не знайдено');
    return sub;
  }

  /**
   * Схвалення. Підписника з телефоном (потенційний клієнт) без прив'язки схвалити не можна,
   * інакше він отримав би стрічку всіх продажів; для співробітника є явний asStaff.
   */
  async setApproved(
    tenantId: string,
    id: string,
    approved: boolean,
    opts?: { asStaff?: boolean },
  ): Promise<void> {
    const sub = await this.mustFind(tenantId, id);
    if (!approved) {
      await this.prisma.telegramSubscriber.updateMany({ where: { tenantId, id }, data: { approved: false } });
      return;
    }
    const isClient = sub.partnerExternalId != null;
    if (!isClient && sub.phone && !opts?.asStaff) {
      throw new BadRequestException(
        'Спершу прив’яжіть підписника до клієнта або схваліть його як персонал.',
      );
    }
    const data: { approved: boolean; clientSinceAt?: Date; historySentAt?: null } = { approved: true };
    if (isClient && !sub.approved) {
      data.clientSinceAt = new Date();
      data.historySentAt = null;
    }
    await this.prisma.telegramSubscriber.updateMany({ where: { tenantId, id }, data });
  }

  /** Прив'язка до партнера (null — зняття). Будь-яка зміна прив'язки знімає схвалення. */
  async link(
    tenantId: string,
    id: string,
    target: { dataSourceId: string; partnerExternalId: number } | null,
  ): Promise<void> {
    await this.mustFind(tenantId, id);
    if (target) {
      const partner = await this.match.get(tenantId, target.dataSourceId, target.partnerExternalId);
      if (!partner) throw new NotFoundException('Партнера не знайдено');
    }
    await this.prisma.telegramSubscriber.updateMany({
      where: { tenantId, id },
      data: {
        dataSourceId: target?.dataSourceId ?? null,
        partnerExternalId: target?.partnerExternalId ?? null,
        approved: false,
        clientSinceAt: null,
        historySentAt: null,
      },
    });
  }

  /** Схвалений персонал без прив'язки до клієнта: отримує стрічку всіх продажів. */
  async staffChatIds(tenantId: string): Promise<bigint[]> {
    const rows = await this.prisma.telegramSubscriber.findMany({ where: { tenantId, approved: true } });
    return rows.filter((r) => r.partnerExternalId == null).map((r) => r.chatId);
  }

  /** Схвалені клієнти цього джерела: отримують лише чеки своїх покупок. */
  async customerSubscribers(
    tenantId: string,
    dataSourceId: string,
  ): Promise<
    Array<{ id: string; chatId: bigint; partnerExternalId: number; since: Date; historySent: boolean }>
  > {
    const rows = await this.prisma.telegramSubscriber.findMany({ where: { tenantId, approved: true } });
    const out: Array<{ id: string; chatId: bigint; partnerExternalId: number; since: Date; historySent: boolean }> = [];
    for (const r of rows) {
      if (r.partnerExternalId == null || r.dataSourceId !== dataSourceId || !r.clientSinceAt) continue;
      out.push({
        id: r.id,
        chatId: r.chatId,
        partnerExternalId: r.partnerExternalId,
        since: r.clientSinceAt,
        historySent: r.historySentAt != null,
      });
    }
    return out;
  }

  async markHistorySent(tenantId: string, id: string): Promise<void> {
    await this.prisma.telegramSubscriber.updateMany({
      where: { tenantId, id },
      data: { historySentAt: new Date() },
    });
  }

  async revokeByChatId(tenantId: string, chatId: bigint): Promise<void> {
    await this.prisma.telegramSubscriber.updateMany({
      where: { tenantId, chatId },
      data: { approved: false },
    });
  }
}
