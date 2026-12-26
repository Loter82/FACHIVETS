import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '@/prisma/prisma.module';
import type { SendResult, TelegramApiService } from '../../telegram/infrastructure/telegram-api.service';
import type { SubscribersService } from '../../telegram/application/subscribers.service';
import { CampaignSenderService } from './campaign-sender.service';

interface Camp {
  id: string;
  tenantId: string;
  title: string;
  body: string;
  linkUrl: string | null;
  linkLabel: string;
  items: unknown;
  photo: Buffer | null;
  photoMime: string | null;
  telegramFileId: string | null;
  status: string;
  total: number;
  delivered: number;
  failed: number;
  blocked: number;
  sentAt: Date | null;
}
interface Deliv {
  campaignId: string;
  chatId: bigint;
  status: string;
  sentAt: Date | null;
}

const camp = (over: Partial<Camp> = {}): Camp => ({
  id: 'c1',
  tenantId: 't1',
  title: 'Товар дня',
  body: 'Опис',
  linkUrl: null,
  linkLabel: 'Детальніше',
  items: [],
  photo: null,
  photoMime: null,
  telegramFileId: null,
  status: 'DRAFT',
  total: 0,
  delivered: 0,
  failed: 0,
  blocked: 0,
  sentAt: null,
  ...over,
});

interface Opts {
  campaigns?: Camp[];
  deliveries?: Deliv[];
  clients?: bigint[];
  staff?: bigint[];
  enabled?: boolean;
  sendMessage?: (chat: bigint, text: string, markup?: unknown) => SendResult | Promise<SendResult>;
  sendPhoto?: (chat: bigint, photo: unknown, caption: string, markup?: unknown) => SendResult | Promise<SendResult>;
}

function setup(o: Opts = {}) {
  const campaigns = o.campaigns ?? [];
  const deliveries = o.deliveries ?? [];
  const hooks = { raceUpdateZero: false };
  const calls = {
    messages: [] as Array<{ chat: bigint; text: string; markup?: unknown }>,
    photos: [] as Array<{ chat: bigint; photo: unknown; caption: string; markup?: unknown }>,
    revoked: [] as bigint[],
  };
  const matchC = (r: Camp, w: Partial<Camp>) => Object.entries(w).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v);
  const db = {
    campaign: {
      findFirst: async ({ where }: { where: Partial<Camp> }) => campaigns.find((r) => matchC(r, where)) ?? null,
      findMany: async ({ where }: { where: Partial<Camp> }) => campaigns.filter((r) => matchC(r, where)),
      updateMany: async ({ where, data }: { where: Partial<Camp>; data: Partial<Camp> }) => {
        if (hooks.raceUpdateZero) return { count: 0 };
        let count = 0;
        for (const r of campaigns) {
          if (!matchC(r, where)) continue;
          Object.assign(r, data);
          count++;
        }
        return { count };
      },
    },
    campaignDelivery: {
      createMany: async ({ data }: { data: Deliv[] }) => {
        for (const d of data) {
          if (!deliveries.some((x) => x.campaignId === d.campaignId && x.chatId === d.chatId)) {
            deliveries.push({ ...d, status: d.status ?? 'PENDING', sentAt: null });
          }
        }
        return { count: data.length };
      },
      findMany: async ({ where, take }: { where: { campaignId: string; status: string }; take?: number }) =>
        deliveries.filter((d) => d.campaignId === where.campaignId && d.status === where.status).slice(0, take),
      update: async ({ where, data }: { where: { campaignId_chatId: { campaignId: string; chatId: bigint } }; data: Partial<Deliv> }) => {
        const d = deliveries.find(
          (x) => x.campaignId === where.campaignId_chatId.campaignId && x.chatId === where.campaignId_chatId.chatId,
        )!;
        Object.assign(d, data);
        return d;
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<Deliv> }) => {
        let count = 0;
        for (const d of deliveries) {
          const rec = d as unknown as Record<string, unknown>;
          const ok = Object.entries(where).every(([k, v]) => {
            if (v && typeof v === 'object' && 'lt' in (v as object)) {
              const val = rec[k] as Date | null;
              return val != null && val < (v as { lt: Date }).lt;
            }
            return rec[k] === v;
          });
          if (!ok) continue;
          Object.assign(d, data);
          count++;
        }
        return { count };
      },
      count: async ({ where }: { where: { campaignId: string; status: string } }) =>
        deliveries.filter((d) => d.campaignId === where.campaignId && d.status === where.status).length,
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
  };
  const prisma = db as unknown as PrismaService;
  const api = {
    enabled: o.enabled ?? true,
    sendMessage: async (chat: bigint, text: string, opts?: { replyMarkup?: unknown }) => {
      calls.messages.push({ chat, text, markup: opts?.replyMarkup });
      return o.sendMessage ? o.sendMessage(chat, text, opts?.replyMarkup) : ({ ok: true } as SendResult);
    },
    sendPhoto: async (chat: bigint, photo: unknown, caption: string, opts?: { replyMarkup?: unknown }) => {
      calls.photos.push({ chat, photo, caption, markup: opts?.replyMarkup });
      return o.sendPhoto ? o.sendPhoto(chat, photo, caption, opts?.replyMarkup) : ({ ok: true, fileId: 'FID' } as SendResult);
    },
  } as unknown as TelegramApiService;
  const subscribers = {
    customerChatIds: async () => o.clients ?? [],
    staffChatIds: async () => o.staff ?? [],
    revokeByChatId: async (_t: string, chat: bigint) => {
      calls.revoked.push(chat);
    },
  } as unknown as SubscribersService;
  const make = () => {
    const s = new CampaignSenderService(prisma, api, subscribers);
    jest.spyOn(s as unknown as { sleep: () => Promise<void> }, 'sleep').mockResolvedValue();
    return s;
  };
  return { campaigns, deliveries, calls, hooks, service: make(), make };
}

describe('CampaignSenderService.start', () => {
  it('фіксує одержувачів (лише клієнти) і ставить SENDING', async () => {
    const { campaigns, deliveries, service } = setup({ campaigns: [camp()], clients: [1n, 2n], staff: [9n] });
    expect(await service.start('t1', 'c1')).toEqual({ total: 2 });
    expect(campaigns[0]).toMatchObject({ status: 'SENDING', total: 2 });
    expect(deliveries.map((d) => d.chatId)).toEqual([1n, 2n]);
    expect(deliveries.every((d) => d.status === 'PENDING')).toBe(true);
  });

  it('повторний старт того ж поста → Conflict, доставок не більшає', async () => {
    const { deliveries, service } = setup({ campaigns: [camp()], clients: [1n] });
    await service.start('t1', 'c1');
    await expect(service.start('t1', 'c1')).rejects.toThrow(ConflictException);
    expect(deliveries).toHaveLength(1);
  });

  it('гонка: перевірка статусу пройшла, але умовне оновлення нічого не змінило → Conflict без доставок', async () => {
    const { deliveries, hooks, service } = setup({ campaigns: [camp()], clients: [1n] });
    hooks.raceUpdateZero = true;
    await expect(service.start('t1', 'c1')).rejects.toThrow(ConflictException);
    expect(deliveries).toHaveLength(0);
  });

  it('інша розсилка tenant-а ще йде → Conflict; в іншому tenant не заважає', async () => {
    const { service } = setup({
      campaigns: [camp({ id: 'c0', status: 'SENDING' }), camp({ id: 'c1' }), camp({ id: 'x1', tenantId: 't2' })],
      clients: [1n],
    });
    await expect(service.start('t1', 'c1')).rejects.toThrow(ConflictException);
    await expect(service.start('t2', 'x1')).resolves.toEqual({ total: 1 });
  });

  it('без токена бота старт відхиляється, пост лишається чернеткою', async () => {
    const { campaigns, service } = setup({ campaigns: [camp()], clients: [1n], enabled: false });
    await expect(service.start('t1', 'c1')).rejects.toThrow(BadRequestException);
    expect(campaigns[0]!.status).toBe('DRAFT');
  });

  it('немає клієнтів → BadRequest, пост лишається чернеткою', async () => {
    const { campaigns, deliveries, service } = setup({ campaigns: [camp()], clients: [], staff: [9n] });
    await expect(service.start('t1', 'c1')).rejects.toThrow(BadRequestException);
    expect(campaigns[0]!.status).toBe('DRAFT');
    expect(deliveries).toHaveLength(0);
  });

  it('порожній пост (без товарів, опису й фото) → BadRequest', async () => {
    const { service } = setup({ campaigns: [camp({ body: '' })], clients: [1n] });
    await expect(service.start('t1', 'c1')).rejects.toThrow(BadRequestException);
  });

  it('чужий tenant / невідомий id → NotFound', async () => {
    const { service } = setup({ campaigns: [camp()], clients: [1n] });
    await expect(service.start('t2', 'c1')).rejects.toThrow(NotFoundException);
    await expect(service.start('t1', 'nope')).rejects.toThrow(NotFoundException);
  });
});

describe('CampaignSenderService.sendTest', () => {
  it('шле лише персоналу, не пише доставок і не змінює статус', async () => {
    const { campaigns, deliveries, calls, service } = setup({ campaigns: [camp()], clients: [1n], staff: [8n, 9n] });
    expect(await service.sendTest('t1', 'c1')).toEqual({ sent: 2 });
    expect(calls.messages.map((m) => m.chat)).toEqual([8n, 9n]);
    expect(deliveries).toHaveLength(0);
    expect(campaigns[0]!.status).toBe('DRAFT');
  });

  it('без персоналу → BadRequest; порожній пост → BadRequest', async () => {
    const a = setup({ campaigns: [camp()], staff: [] });
    await expect(a.service.sendTest('t1', 'c1')).rejects.toThrow(BadRequestException);
    const b = setup({ campaigns: [camp({ body: '' })], staff: [9n] });
    await expect(b.service.sendTest('t1', 'c1')).rejects.toThrow(BadRequestException);
  });
});

describe('CampaignSenderService.tick', () => {
  const sending = (over: Partial<Camp> = {}) => camp({ status: 'SENDING', total: 3, ...over });
  const pending = (...chats: bigint[]): Deliv[] =>
    chats.map((chatId) => ({ campaignId: 'c1', chatId, status: 'PENDING', sentAt: null }));

  it('доставляє всім, ведe лічильники й завершує як SENT', async () => {
    const { campaigns, deliveries, calls, service } = setup({
      campaigns: [sending()],
      deliveries: pending(1n, 2n, 3n),
      clients: [1n, 2n, 3n],
    });
    await service.tick();
    expect(calls.messages.map((m) => m.chat)).toEqual([1n, 2n, 3n]);
    expect(deliveries.every((d) => d.status === 'SENT' && d.sentAt)).toBe(true);
    expect(campaigns[0]).toMatchObject({ status: 'SENT', delivered: 3, failed: 0, blocked: 0 });
    expect(campaigns[0]!.sentAt).toBeInstanceOf(Date);
  });

  it('лічильники оновлюються після кожного батчу, а не лише наприкінці', async () => {
    const chats = Array.from({ length: 25 }, (_, i) => BigInt(i + 1));
    const { campaigns, service } = setup({ campaigns: [sending({ total: 25 })], deliveries: pending(...chats), clients: chats });
    const seen: number[] = [];
    (service as unknown as { sleep: jest.Mock }).sleep.mockImplementation(async () => {
      seen.push(campaigns[0]!.delivered);
    });
    await service.tick();
    expect(seen[0]).toBe(20);
    expect(campaigns[0]).toMatchObject({ status: 'SENT', delivered: 25 });
  });

  it('blocked → BLOCKED і зняття схвалення, інші отримують', async () => {
    const { campaigns, deliveries, calls, service } = setup({
      campaigns: [sending({ total: 2 })],
      deliveries: pending(1n, 2n),
      clients: [1n, 2n],
      sendMessage: (chat) => (chat === 1n ? { ok: false, blocked: true, error: 'blocked' } : { ok: true }),
    });
    await service.tick();
    expect(deliveries.map((d) => d.status)).toEqual(['BLOCKED', 'SENT']);
    expect(calls.revoked).toEqual([1n]);
    expect(campaigns[0]).toMatchObject({ status: 'SENT', delivered: 1, blocked: 1 });
  });

  it('тимчасова помилка: до 3 спроб, потім FAILED', async () => {
    const { campaigns, deliveries, calls, service } = setup({
      campaigns: [sending({ total: 1 })],
      deliveries: pending(1n),
      clients: [1n],
      sendMessage: () => ({ ok: false, blocked: false, error: 'network' }),
    });
    await service.tick();
    expect(deliveries[0]!.status).toBe('FAILED');
    expect(calls.messages).toHaveLength(3);
    expect(campaigns[0]).toMatchObject({ status: 'SENT', delivered: 0, failed: 1 });
  });

  it('збій мережі: після 3 поспіль збоїв прогін зупиняється, решта лишається PENDING', async () => {
    const { campaigns, deliveries, calls, service } = setup({
      campaigns: [sending({ total: 5 })],
      deliveries: pending(1n, 2n, 3n, 4n, 5n),
      clients: [1n, 2n, 3n, 4n, 5n],
      sendMessage: () => ({ ok: false, blocked: false, error: 'network' }),
    });
    await service.tick();
    expect(calls.messages).toHaveLength(3);
    expect(deliveries.every((d) => d.status === 'PENDING')).toBe(true);
    expect(campaigns[0]!.status).toBe('SENDING');
  });

  it('два екземпляри: рядок, який уже забрав інший, не надсилається вдруге', async () => {
    const { deliveries, calls, service } = setup({
      campaigns: [sending({ total: 2 })],
      deliveries: pending(1n, 2n),
      clients: [1n, 2n],
    });
    deliveries[0]!.status = 'INFLIGHT';
    deliveries[0]!.sentAt = new Date();
    await service.tick();
    expect(calls.messages.map((m) => m.chat)).toEqual([2n]);
    expect(deliveries[0]!.status).toBe('INFLIGHT');
  });

  it('INFLIGHT довше 5 хв (крах посеред відправки) → FAILED без повторної відправки, пост завершується', async () => {
    const { campaigns, deliveries, calls, service } = setup({
      campaigns: [sending({ total: 1 })],
      deliveries: [{ campaignId: 'c1', chatId: 1n, status: 'INFLIGHT', sentAt: new Date(Date.now() - 6 * 60_000) }],
      clients: [1n],
    });
    await service.tick();
    expect(calls.messages).toHaveLength(0);
    expect(deliveries[0]!.status).toBe('FAILED');
    expect(campaigns[0]).toMatchObject({ status: 'SENT', failed: 1 });
  });

  it('багаточастинний текст: 429 на другій частині не дублює першу', async () => {
    let n = 0;
    const { deliveries, calls, service } = setup({
      campaigns: [sending({ total: 1, body: Array.from({ length: 3000 }, (_, i) => `рядок ${i}`).join('\n') })],
      deliveries: pending(1n),
      clients: [1n],
      sendMessage: () => {
        n++;
        return n === 2 ? { ok: false, blocked: false, error: 'Too Many Requests', retryAfter: 2 } : { ok: true };
      },
    });
    await service.tick();
    const texts = calls.messages.map((m) => m.text);
    const times = (t: string) => texts.filter((x) => x === t).length;
    expect(times(texts[0]!)).toBe(1); // перша частина вже доставлена: не повторюється
    expect(texts[1]).toBe(texts[2]); // повторюється лише відхилена 429 друга частина
    expect(texts.length).toBeGreaterThanOrEqual(3);
    expect(deliveries[0]!.status).toBe('SENT');
  });

  it('429: доставка лишається PENDING, чекаємо retry_after, FAILED не ставимо', async () => {
    let first = true;
    const { campaigns, deliveries, service } = setup({
      campaigns: [sending({ total: 1 })],
      deliveries: pending(1n),
      clients: [1n],
      sendMessage: () => {
        if (first) {
          first = false;
          return { ok: false, blocked: false, error: 'Too Many Requests', retryAfter: 3 };
        }
        return { ok: true };
      },
    });
    const sleep = (service as unknown as { sleep: jest.Mock }).sleep;
    await service.tick();
    expect(deliveries[0]!.status).toBe('PENDING');
    expect(campaigns[0]!.status).toBe('SENDING');
    expect(sleep).toHaveBeenCalledWith(3000);
    await service.tick();
    expect(deliveries[0]!.status).toBe('SENT');
    expect(campaigns[0]!.status).toBe('SENT');
  });

  it('перезапуск: новий екземпляр дошле лише PENDING і не чіпає вже доставлені', async () => {
    const ctx = setup({
      campaigns: [sending({ total: 3 })],
      deliveries: [
        { campaignId: 'c1', chatId: 1n, status: 'SENT', sentAt: new Date() },
        ...pending(2n, 3n),
      ],
      clients: [1n, 2n, 3n],
    });
    await ctx.make().tick();
    expect(ctx.calls.messages.map((m) => m.chat)).toEqual([2n, 3n]);
    expect(ctx.campaigns[0]).toMatchObject({ status: 'SENT', delivered: 3 });
  });

  it('клієнт, якого відключили між стартом і відправкою, пропускається (SKIPPED) і не отримує пост', async () => {
    const { campaigns, deliveries, calls, service } = setup({
      campaigns: [sending({ total: 2 })],
      deliveries: pending(1n, 2n),
      clients: [2n],
    });
    await service.tick();
    expect(calls.messages.map((m) => m.chat)).toEqual([2n]);
    expect(deliveries.map((d) => d.status)).toEqual(['SKIPPED', 'SENT']);
    expect(campaigns[0]).toMatchObject({ status: 'SENT', delivered: 1, failed: 1 });
  });

  it('фото: перша відправка файлом, file_id кешується, далі за file_id', async () => {
    const { campaigns, calls, service } = setup({
      campaigns: [sending({ total: 2, photo: Buffer.from([1, 2, 3]), photoMime: 'image/jpeg' })],
      deliveries: pending(1n, 2n),
      clients: [1n, 2n],
    });
    await service.tick();
    expect(calls.photos).toHaveLength(2);
    expect(calls.photos[0]!.photo).toMatchObject({ mime: 'image/jpeg' });
    expect(calls.photos[1]!.photo).toEqual({ fileId: 'FID' });
    expect(campaigns[0]!.telegramFileId).toBe('FID');
    expect(calls.messages).toHaveLength(0);
  });

  it('збережений file_id використовується одразу', async () => {
    const { calls, service } = setup({
      campaigns: [sending({ total: 1, photo: Buffer.from([1]), photoMime: 'image/png', telegramFileId: 'CACHED' })],
      deliveries: pending(1n),
      clients: [1n],
    });
    await service.tick();
    expect(calls.photos[0]!.photo).toEqual({ fileId: 'CACHED' });
  });

  it('кнопка з посиланням іде з повідомленням; без фото вона лише на останній частині', async () => {
    const { calls, service } = setup({
      campaigns: [sending({ total: 1, linkUrl: 'https://a.ua', body: 'ф\n'.repeat(3000) })],
      deliveries: pending(1n),
      clients: [1n],
    });
    await service.tick();
    expect(calls.messages.length).toBeGreaterThan(1);
    const markups = calls.messages.map((m) => m.markup);
    expect(markups.slice(0, -1).every((m) => m === undefined)).toBe(true);
    expect(markups[markups.length - 1]).toEqual({ inline_keyboard: [[{ text: 'Детальніше', url: 'https://a.ua' }]] });
  });

  it('без токена нічого не робить', async () => {
    const { deliveries, calls, service } = setup({
      campaigns: [sending({ total: 1 })],
      deliveries: pending(1n),
      clients: [1n],
      enabled: false,
    });
    await service.tick();
    expect(calls.messages).toHaveLength(0);
    expect(deliveries[0]!.status).toBe('PENDING');
  });

  it('виняток усередині не пробивається назовні', async () => {
    const { service } = setup({
      campaigns: [sending({ total: 1 })],
      deliveries: pending(1n),
      clients: [1n],
      sendMessage: () => {
        throw new Error('boom');
      },
    });
    await expect(service.tick()).resolves.toBeUndefined();
  });

  it('одночасні tick не накладаються', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { calls, service } = setup({
      campaigns: [sending({ total: 1 })],
      deliveries: pending(1n),
      clients: [1n],
      sendMessage: async () => {
        await gate;
        return { ok: true };
      },
    });
    const first = service.tick();
    await new Promise((r) => setImmediate(r));
    await service.tick();
    release();
    await first;
    expect(calls.messages).toHaveLength(1);
  });
});
