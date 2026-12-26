import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.module';
import { TelegramApiService, type SendResult } from '../../telegram/infrastructure/telegram-api.service';
import { SubscribersService } from '../../telegram/application/subscribers.service';
import { buildCampaignMessage, type CampaignContent } from './campaign-message';
import type { CampaignItem } from './campaign-validation';

interface CampaignRow {
  id: string;
  tenantId: string;
  title: string;
  body: string;
  linkUrl: string | null;
  linkLabel: string;
  items: unknown;
  photo: Buffer | Uint8Array | null;
  photoMime: string | null;
  telegramFileId: string | null;
  status: string;
}

/** Фонова відправка рекламних постів клієнтам: чергу тримає таблиця campaign_deliveries, тому перезапуск нічого не губить. */
@Injectable()
export class CampaignSenderService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CampaignSenderService.name);
  private static readonly INITIAL_DELAY_MS = 20_000;
  private static readonly INTERVAL_MS = 3_000;
  private static readonly BATCH = 20;
  private static readonly BATCH_PAUSE_MS = 1_000;
  private static readonly MAX_ATTEMPTS = 3;
  private static readonly MAX_CONSECUTIVE_FAILS = 3;
  private static readonly INFLIGHT_STALE_MS = 5 * 60_000;
  private stopped = false;
  private running = false;
  private starter: NodeJS.Timeout | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly api: TelegramApiService,
    private readonly subscribers: SubscribersService,
  ) {}

  onModuleInit(): void {
    if (!this.api.enabled) {
      this.logger.log('TELEGRAM_BOT_TOKEN is not set — campaign sender disabled');
      return;
    }
    this.starter = setTimeout(() => {
      this.timer = setInterval(() => void this.tick(), CampaignSenderService.INTERVAL_MS);
      this.timer.unref?.();
    }, CampaignSenderService.INITIAL_DELAY_MS);
    this.starter.unref?.();
  }

  onModuleDestroy(): void {
    this.stopped = true;
    if (this.starter) clearTimeout(this.starter);
    if (this.timer) clearInterval(this.timer);
  }

  protected sleep(ms: number): Promise<void> {
    return new Promise((r) => {
      const t = setTimeout(r, ms);
      t.unref?.();
    });
  }

  private content(c: CampaignRow): CampaignContent {
    return {
      title: c.title,
      body: c.body,
      items: Array.isArray(c.items) ? (c.items as CampaignItem[]) : [],
      linkUrl: c.linkUrl,
      linkLabel: c.linkLabel,
    };
  }

  private isEmptyPost(c: CampaignRow): boolean {
    const content = this.content(c);
    return content.body.trim() === '' && content.items.length === 0 && !c.photo;
  }

  /** Фіксує одержувачів (лише клієнти) і ставить розсилку в чергу. Атомарно: два одночасні старти не дублюють доставки. */
  async start(tenantId: string, id: string): Promise<{ total: number }> {
    if (!this.api.enabled) throw new BadRequestException('Бот не підключено: додайте TELEGRAM_BOT_TOKEN');
    return this.prisma.$transaction(async (tx) => {
      const c = (await tx.campaign.findFirst({ where: { id, tenantId } })) as CampaignRow | null;
      if (!c) throw new NotFoundException('Розсилку не знайдено');
      if (c.status !== 'DRAFT') throw new ConflictException('Розсилку вже запущено');
      if (this.isEmptyPost(c)) throw new BadRequestException('Пост порожній: додайте опис, товари або фото');
      const busy = await tx.campaign.findMany({ where: { tenantId, status: 'SENDING' } });
      if (busy.length > 0) throw new ConflictException('Інша розсилка ще триває');
      const chats = [...new Set(await this.subscribers.customerChatIds(tenantId))];
      if (chats.length === 0) throw new BadRequestException('Немає схвалених клієнтів для розсилки');
      const upd = await tx.campaign.updateMany({
        where: { id, tenantId, status: 'DRAFT' },
        data: { status: 'SENDING', total: chats.length },
      });
      if (upd.count === 0) throw new ConflictException('Розсилку вже запущено');
      await tx.campaignDelivery.createMany({
        data: chats.map((chatId) => ({ campaignId: id, chatId, status: 'PENDING', sentAt: null })),
        skipDuplicates: true,
      });
      return { total: chats.length };
    });
  }

  /** Пробне надсилання персоналу: без доставок і без зміни статусу. */
  async sendTest(tenantId: string, id: string): Promise<{ sent: number }> {
    const c = (await this.prisma.campaign.findFirst({ where: { id, tenantId } })) as CampaignRow | null;
    if (!c) throw new NotFoundException('Розсилку не знайдено');
    if (this.isEmptyPost(c)) throw new BadRequestException('Пост порожній: додайте опис, товари або фото');
    const staff = await this.subscribers.staffChatIds(tenantId);
    if (staff.length === 0) throw new BadRequestException('Немає схвалених співробітників для тесту');
    let sent = 0;
    for (const chat of staff) {
      const res = await this.deliver(c, chat);
      if (res.ok) sent++;
    }
    return { sent };
  }

  /** Одне повідомлення одержувачу: фото (файл → file_id у кеш) або текст частинами; кнопка лише на останній частині. */
  private async deliver(c: CampaignRow, chat: bigint): Promise<SendResult> {
    const hasPhoto = !!c.photo && !!c.photoMime;
    const msg = buildCampaignMessage(this.content(c), hasPhoto);
    const markup = msg.replyMarkup as Record<string, unknown> | undefined;
    if (hasPhoto) {
      const photo = c.telegramFileId
        ? { fileId: c.telegramFileId }
        : { bytes: Buffer.from(c.photo as Uint8Array), mime: c.photoMime as string };
      const res = await this.api.sendPhoto(chat, photo, msg.parts[0] ?? '', markup ? { replyMarkup: markup } : undefined);
      if (res.ok && res.fileId && !c.telegramFileId) {
        c.telegramFileId = res.fileId;
        await this.prisma.campaign.updateMany({
          where: { id: c.id, tenantId: c.tenantId },
          data: { telegramFileId: res.fileId },
        });
      }
      return res;
    }
    let last: SendResult = { ok: true };
    for (let i = 0; i < msg.parts.length; i++) {
      const isLast = i === msg.parts.length - 1;
      const opts = isLast && markup ? { replyMarkup: markup } : undefined;
      last = await this.api.sendMessage(chat, msg.parts[i]!, opts);
      // 429 після першої частини: чекаємо й повторюємо лише цю частину, щоб не дублювати надіслані.
      for (let retry = 0; i > 0 && !last.ok && last.retryAfter !== undefined && retry < 3; retry++) {
        await this.sleep(last.retryAfter * 1000);
        last = await this.api.sendMessage(chat, msg.parts[i]!, opts);
      }
      if (!last.ok) return last;
    }
    return last;
  }

  /** Один прохід по активних розсилках. Ніколи не кидає виняток; паралельні виклики не накладаються. */
  async tick(): Promise<void> {
    if (this.running || this.stopped || !this.api.enabled) return;
    this.running = true;
    try {
      const active = (await this.prisma.campaign.findMany({ where: { status: 'SENDING' } })) as CampaignRow[];
      for (const c of active) {
        if (this.stopped) break;
        await this.processCampaign(c);
      }
    } catch (err) {
      this.logger.warn(`Campaign tick failed: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  private async processCampaign(c: CampaignRow): Promise<void> {
    const allowed = new Set((await this.subscribers.customerChatIds(c.tenantId)).map(String));
    const attempts = new Map<string, number>();
    let consecutiveFails = 0;
    let stop = false;
    while (!stop && !this.stopped) {
      const batch = await this.prisma.campaignDelivery.findMany({
        where: { campaignId: c.id, status: 'PENDING' },
        take: CampaignSenderService.BATCH,
      });
      if (batch.length === 0) break;
      for (const d of batch) {
        const key = { campaignId_chatId: { campaignId: c.id, chatId: d.chatId } };
        // Атомарно забираємо рядок: інший екземпляр API (накладання при деплої) його вже не візьме.
        const claim = await this.prisma.campaignDelivery.updateMany({
          where: { campaignId: c.id, chatId: d.chatId, status: 'PENDING' },
          data: { status: 'INFLIGHT', sentAt: new Date() },
        });
        if (claim.count === 0) continue;
        if (!allowed.has(String(d.chatId))) {
          await this.prisma.campaignDelivery.update({ where: key, data: { status: 'SKIPPED', sentAt: null } });
          continue;
        }
        const res = await this.deliver(c, d.chatId);
        if (res.ok) {
          consecutiveFails = 0;
          await this.prisma.campaignDelivery.update({ where: key, data: { status: 'SENT', sentAt: new Date() } });
        } else if (res.blocked) {
          consecutiveFails = 0;
          await this.prisma.campaignDelivery.update({ where: key, data: { status: 'BLOCKED', sentAt: null } });
          await this.subscribers.revokeByChatId(c.tenantId, d.chatId);
        } else if (res.retryAfter !== undefined) {
          await this.prisma.campaignDelivery.update({ where: key, data: { status: 'PENDING', sentAt: null } });
          await this.sleep(res.retryAfter * 1000);
          stop = true;
          break;
        } else {
          this.logger.warn(`Campaign ${c.id}: send failed: ${res.error}`);
          const attemptKey = String(d.chatId);
          const n = (attempts.get(attemptKey) ?? 0) + 1;
          attempts.set(attemptKey, n);
          consecutiveFails++;
          if (n >= CampaignSenderService.MAX_ATTEMPTS) {
            await this.prisma.campaignDelivery.update({ where: key, data: { status: 'FAILED', sentAt: null } });
          } else {
            await this.prisma.campaignDelivery.update({ where: key, data: { status: 'PENDING', sentAt: null } });
          }
          // Кілька збоїв поспіль — схоже на мережу/Telegram: не спалюємо решту, повернемось на наступному tick.
          if (consecutiveFails >= CampaignSenderService.MAX_CONSECUTIVE_FAILS) {
            stop = true;
            break;
          }
        }
      }
      await this.finalize(c); // лічильники й завершення видно в CRM одразу, а не після всієї розсилки
      if (!stop) await this.sleep(CampaignSenderService.BATCH_PAUSE_MS);
    }
    await this.finalize(c);
  }

  /** Перераховує лічильники з доставок; без PENDING/INFLIGHT розсилка завершена. */
  private async finalize(c: CampaignRow): Promise<void> {
    // INFLIGHT довше за ліміт — процес упав посеред відправки: результат невідомий, повторно НЕ надсилаємо.
    await this.prisma.campaignDelivery.updateMany({
      where: {
        campaignId: c.id,
        status: 'INFLIGHT',
        sentAt: { lt: new Date(Date.now() - CampaignSenderService.INFLIGHT_STALE_MS) },
      },
      data: { status: 'FAILED', sentAt: null },
    });
    const count = (status: string) =>
      this.prisma.campaignDelivery.count({ where: { campaignId: c.id, status } });
    const [pending, inflight, sent, failed, skipped, blocked] = await Promise.all([
      count('PENDING'),
      count('INFLIGHT'),
      count('SENT'),
      count('FAILED'),
      count('SKIPPED'),
      count('BLOCKED'),
    ]);
    await this.prisma.campaign.updateMany({
      where: { id: c.id, tenantId: c.tenantId, status: 'SENDING' },
      data: {
        delivered: sent,
        failed: failed + skipped,
        blocked,
        ...(pending + inflight === 0 ? { status: 'SENT', sentAt: new Date() } : {}),
      },
    });
  }
}
