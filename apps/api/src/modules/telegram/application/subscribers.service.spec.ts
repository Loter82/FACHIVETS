import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '@/prisma/prisma.module';
import type { TelegramApiService, TelegramUpdate } from '../infrastructure/telegram-api.service';
import type { PartnerCandidate, PartnerMatchService } from './partner-match.service';
import { SubscribersService } from './subscribers.service';

interface Row {
  id: string;
  tenantId: string;
  chatId: bigint;
  username: string | null;
  firstName: string | null;
  approved: boolean;
  phone?: string | null;
  dataSourceId?: string | null;
  partnerExternalId?: number | null;
  clientSinceAt?: Date | null;
  historySentAt?: Date | null;
  createdAt: Date;
}

function setup() {
  const rows: Row[] = [];
  const prisma = {
    telegramSubscriber: {
      findUnique: async ({ where }: { where: { tenantId_chatId: { tenantId: string; chatId: bigint } } }) =>
        rows.find(
          (r) =>
            r.tenantId === where.tenantId_chatId.tenantId && r.chatId === where.tenantId_chatId.chatId,
        ) ?? null,
      create: async ({ data }: { data: Omit<Row, 'id' | 'createdAt'> }) => {
        const row = { ...data, id: `id${rows.length + 1}`, createdAt: new Date() };
        rows.push(row);
        return row;
      },
      findFirst: async ({ where }: { where: { tenantId: string; id: string } }) =>
        rows.find((r) => r.tenantId === where.tenantId && r.id === where.id) ?? null,
      findMany: async ({ where }: { where: { tenantId: string; approved?: boolean } }) =>
        rows.filter(
          (r) => r.tenantId === where.tenantId && (where.approved === undefined || r.approved === where.approved),
        ),
      update: async ({
        where,
        data,
      }: {
        where: { tenantId_chatId: { tenantId: string; chatId: bigint } };
        data: Partial<Row>;
      }) => {
        const r = rows.find(
          (x) =>
            x.tenantId === where.tenantId_chatId.tenantId && x.chatId === where.tenantId_chatId.chatId,
        )!;
        Object.assign(r, data);
        return r;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { tenantId: string; id?: string; chatId?: bigint };
        data: Partial<Row>;
      }) => {
        let count = 0;
        for (const r of rows) {
          if (r.tenantId !== where.tenantId) continue;
          if (where.id !== undefined && r.id !== where.id) continue;
          if (where.chatId !== undefined && r.chatId !== where.chatId) continue;
          Object.assign(r, data);
          count++;
        }
        return { count };
      },
    },
  } as unknown as PrismaService;
  const sent: Array<{ chatId: number | bigint; text: string; opts?: { replyMarkup?: Record<string, unknown> } }> = [];
  const api = {
    sendMessage: async (
      chatId: number | bigint,
      text: string,
      opts?: { replyMarkup?: Record<string, unknown> },
    ) => {
      sent.push({ chatId, text, opts });
      return { ok: true as const };
    },
  } as unknown as TelegramApiService;
  const partners: PartnerCandidate[] = [];
  const byPhone: Record<string, PartnerCandidate[]> = {};
  const match = {
    byPhone: async (_t: string, phone: string) => byPhone[phone] ?? [],
    get: async (_t: string, ds: string, id: number) =>
      partners.find((p) => p.dataSourceId === ds && p.partnerExternalId === id) ?? null,
  } as unknown as PartnerMatchService;
  return { rows, sent, partners, byPhone, service: new SubscribersService(prisma, api, match) };
}

const contactMsg = (chatId: number, fromId: number, contactUserId: number | undefined, phone: string): TelegramUpdate => ({
  update_id: 3,
  message: {
    chat: { id: chatId },
    from: { id: fromId, username: 'ivan', first_name: 'Іван' },
    contact: { phone_number: phone, user_id: contactUserId },
  },
});

const start = (chatId: number, text = '/start'): TelegramUpdate => ({
  update_id: 1,
  message: { chat: { id: chatId }, text, from: { username: 'ivan', first_name: 'Іван' } },
});

describe('SubscribersService', () => {
  it('/start від нового чату створює неcхваленого підписника і відповідає про очікування', async () => {
    const { rows, sent, service } = setup();
    await service.handleUpdate('t1', start(100));
    expect(rows).toHaveLength(1);
    expect(rows[0]!).toMatchObject({ chatId: 100n, approved: false, username: 'ivan', firstName: 'Іван' });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toMatch(/схвален/i);
  });

  it('повторний /start не скидає схвалення', async () => {
    const { rows, sent, service } = setup();
    await service.handleUpdate('t1', start(100));
    await service.setApproved('t1', rows[0]!.id, true, { asStaff: true });
    await service.handleUpdate('t1', start(100, '/start'));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.approved).toBe(true);
    expect(sent[sent.length - 1]!.text).toMatch(/вже підключені/i);
  });

  it('текст без /start ігнорується', async () => {
    const { rows, sent, service } = setup();
    await service.handleUpdate('t1', start(100, 'привіт'));
    await service.handleUpdate('t1', { update_id: 2 });
    expect(rows).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it('revokeByChatId знімає схвалення', async () => {
    const { rows, service } = setup();
    await service.handleUpdate('t1', start(100));
    await service.setApproved('t1', rows[0]!.id, true, { asStaff: true });
    await service.revokeByChatId('t1', 100n);
    expect(rows[0]!.approved).toBe(false);
  });

  it('staffChatIds повертає лише схвалених свого tenant без прив’язки до клієнта', async () => {
    const { rows, service } = setup();
    await service.handleUpdate('t1', start(100));
    await service.handleUpdate('t1', start(200));
    await service.handleUpdate('t2', start(300));
    await service.setApproved('t1', rows[0]!.id, true, { asStaff: true });
    await service.setApproved('t2', rows[2]!.id, true, { asStaff: true });
    rows[1]!.approved = true;
    rows[1]!.partnerExternalId = 7;
    expect(await service.staffChatIds('t1')).toEqual([100n]);
  });

  it('setApproved для підписника чужого tenant → NotFound і нічого не змінює', async () => {
    const { rows, service } = setup();
    await service.handleUpdate('t2', start(300));
    await expect(service.setApproved('t1', rows[0]!.id, true)).rejects.toThrow(NotFoundException);
    expect(rows[0]!.approved).toBe(false);
  });
  it('/start нового чату просить поділитися номером кнопкою request_contact', async () => {
    const { sent, service } = setup();
    await service.handleUpdate('t1', start(100));
    const kb = sent[0]!.opts?.replyMarkup as { keyboard: Array<Array<{ request_contact?: boolean }>> };
    expect(kb.keyboard[0]![0]!.request_contact).toBe(true);
  });

  it('контакт власного акаунта зберігає телефон цифрами і прибирає клавіатуру', async () => {
    const { rows, sent, service } = setup();
    await service.handleUpdate('t1', start(100));
    await service.handleUpdate('t1', contactMsg(100, 100, 100, '+380 67 123-45-67'));
    expect(rows[0]!.phone).toBe('380671234567');
    const last = sent[sent.length - 1]!;
    expect(last.text).toMatch(/очікуйте/i);
    expect(last.opts?.replyMarkup).toEqual({ remove_keyboard: true });
  });

  it('чужий контакт (user_id інший) не зберігається', async () => {
    const { rows, sent, service } = setup();
    await service.handleUpdate('t1', start(100));
    await service.handleUpdate('t1', contactMsg(100, 100, 999, '+380671234567'));
    expect(rows[0]!.phone ?? null).toBeNull();
    expect(sent[sent.length - 1]!.text).toMatch(/свій номер|власний/i);
  });

  it('контакт без user_id не зберігається', async () => {
    const { rows, service } = setup();
    await service.handleUpdate('t1', start(100));
    await service.handleUpdate('t1', contactMsg(100, 100, undefined, '+380671234567'));
    expect(rows[0]!.phone ?? null).toBeNull();
  });

  it('контакт від невідомого чату створює запис із телефоном', async () => {
    const { rows, service } = setup();
    await service.handleUpdate('t1', contactMsg(100, 100, 100, '0671234567'));
    expect(rows).toHaveLength(1);
    expect(rows[0]!).toMatchObject({ chatId: 100n, approved: false, phone: '0671234567' });
  });

  it('/stop знімає схвалення', async () => {
    const { rows, sent, service } = setup();
    await service.handleUpdate('t1', start(100));
    await service.setApproved('t1', rows[0]!.id, true, { asStaff: true });
    await service.handleUpdate('t1', start(100, '/stop'));
    expect(rows[0]!.approved).toBe(false);
    expect(sent[sent.length - 1]!.text).toMatch(/вимкнен|більше не/i);
  });

  it('/start для схваленого клієнта з прив’язкою відповідає про чеки', async () => {
    const { rows, sent, service } = setup();
    await service.handleUpdate('t1', start(100));
    rows[0]!.approved = true;
    rows[0]!.partnerExternalId = 7;
    await service.handleUpdate('t1', start(100));
    expect(sent[sent.length - 1]!.text).toMatch(/чек/i);
  });
  describe('прив’язка і схвалення клієнтів', () => {
    const partner: PartnerCandidate = { dataSourceId: 'ds', partnerExternalId: 7, name: 'Іваненко', cardNumber: '123' };

    async function withPhone() {
      const ctx = setup();
      await ctx.service.handleUpdate('t1', contactMsg(100, 100, 100, '0671234567'));
      return ctx;
    }

    it('підписника з телефоном без прив’язки не можна схвалити', async () => {
      const { rows, service } = await withPhone();
      await expect(service.setApproved('t1', rows[0]!.id, true)).rejects.toThrow(BadRequestException);
      expect(rows[0]!.approved).toBe(false);
    });

    it('asStaff дозволяє схвалити підписника з телефоном без прив’язки', async () => {
      const { rows, service } = await withPhone();
      await service.setApproved('t1', rows[0]!.id, true, { asStaff: true });
      expect(rows[0]!.approved).toBe(true);
    });

    it('будь-який непривʼязаний підписник (і без телефону) схвалюється лише явно як персонал', async () => {
      const { rows, service } = setup();
      await service.handleUpdate('t1', start(100));
      await expect(service.setApproved('t1', rows[0]!.id, true)).rejects.toThrow(BadRequestException);
      expect(rows[0]!.approved).toBe(false);
      await service.setApproved('t1', rows[0]!.id, true, { asStaff: true });
      expect(rows[0]!.approved).toBe(true);
    });

    it('link на неіснуючого партнера → NotFound', async () => {
      const { rows, service } = await withPhone();
      await expect(
        service.link('t1', rows[0]!.id, { dataSourceId: 'ds', partnerExternalId: 99 }),
      ).rejects.toThrow(NotFoundException);
    });

    it('link ставить прив’язку, але не схвалює; схвалення клієнта фіксує clientSinceAt і скидає історію', async () => {
      const { rows, partners, service } = await withPhone();
      partners.push(partner);
      rows[0]!.historySentAt = new Date(0);
      await service.link('t1', rows[0]!.id, { dataSourceId: 'ds', partnerExternalId: 7 });
      expect(rows[0]!).toMatchObject({ dataSourceId: 'ds', partnerExternalId: 7, approved: false });
      const before = Date.now();
      await service.setApproved('t1', rows[0]!.id, true);
      expect(rows[0]!.approved).toBe(true);
      expect(rows[0]!.clientSinceAt!.getTime()).toBeGreaterThanOrEqual(before);
      expect(rows[0]!.historySentAt).toBeNull();
    });

    it('link(null) знімає прив’язку і схвалення', async () => {
      const { rows, partners, service } = await withPhone();
      partners.push(partner);
      await service.link('t1', rows[0]!.id, { dataSourceId: 'ds', partnerExternalId: 7 });
      await service.setApproved('t1', rows[0]!.id, true);
      await service.link('t1', rows[0]!.id, null);
      expect(rows[0]!).toMatchObject({ partnerExternalId: null, dataSourceId: null, approved: false });
    });

    it('list: кандидати лише для неприв’язаних з телефоном; кілька кандидатів не прив’язуються самі', async () => {
      const { rows, partners, byPhone, service } = await withPhone();
      const other = { ...partner, partnerExternalId: 8, name: 'Іваненко Др.' };
      byPhone['0671234567'] = [partner, other];
      let list = await service.list('t1');
      expect(list[0]!.candidates).toHaveLength(2);
      expect(list[0]!.partner).toBeNull();
      expect(rows[0]!.partnerExternalId ?? null).toBeNull();
      partners.push(partner);
      await service.link('t1', rows[0]!.id, { dataSourceId: 'ds', partnerExternalId: 7 });
      list = await service.list('t1');
      expect(list[0]!.candidates).toEqual([]);
      expect(list[0]!.partner).toEqual(partner);
    });

    it('зняття схвалення завжди дозволене', async () => {
      const { rows, service } = await withPhone();
      rows[0]!.approved = true;
      await service.setApproved('t1', rows[0]!.id, false);
      expect(rows[0]!.approved).toBe(false);
    });
  });
  it('customerSubscribers: лише схвалені клієнти цього джерела з clientSinceAt', async () => {
    const { rows, service } = setup();
    for (const c of [100, 200, 300, 400]) await service.handleUpdate('t1', start(c));
    const since = new Date('2026-12-26T10:00:00Z');
    Object.assign(rows[0]!, { approved: true, dataSourceId: 'ds', partnerExternalId: 7, clientSinceAt: since, historySentAt: null });
    Object.assign(rows[1]!, { approved: true, dataSourceId: 'other', partnerExternalId: 8, clientSinceAt: since });
    Object.assign(rows[2]!, { approved: false, dataSourceId: 'ds', partnerExternalId: 9, clientSinceAt: since });
    Object.assign(rows[3]!, { approved: true, dataSourceId: 'ds', partnerExternalId: 10, clientSinceAt: null });
    expect(await service.customerSubscribers('t1', 'ds')).toEqual([
      { id: rows[0]!.id, chatId: 100n, partnerExternalId: 7, since, historySent: false },
    ]);
  });

  it('markHistorySent ставить historySentAt', async () => {
    const { rows, service } = setup();
    await service.handleUpdate('t1', start(100));
    await service.markHistorySent('t1', rows[0]!.id);
    expect(rows[0]!.historySentAt).toBeInstanceOf(Date);
  });
  describe('повідомлення клієнту', () => {
    const partner: PartnerCandidate = { dataSourceId: 'ds', partnerExternalId: 7, name: 'Іваненко', cardNumber: '123' };

    async function linked() {
      const ctx = setup();
      ctx.partners.push(partner);
      await ctx.service.handleUpdate('t1', contactMsg(100, 100, 100, '0671234567'));
      await ctx.service.link('t1', ctx.rows[0]!.id, { dataSourceId: 'ds', partnerExternalId: 7 });
      ctx.sent.length = 0;
      return ctx;
    }

    it('привітання при /start пояснює, що тут будуть чеки, і просить номер', async () => {
      const { sent, service } = setup();
      await service.handleUpdate('t1', start(100));
      expect(sent[0]!.text).toMatch(/Вітаємо/);
      expect(sent[0]!.text).toMatch(/чек/i);
      expect(sent[0]!.text).toMatch(/номер/i);
    });

    it('після отримання номера клієнт знає, що його перевірять і повідомлять', async () => {
      const { sent, service } = setup();
      await service.handleUpdate('t1', contactMsg(100, 100, 100, '0671234567'));
      expect(sent[sent.length - 1]!.text).toMatch(/повідомимо/i);
    });

    it('схвалення клієнта надсилає йому повідомлення про підтвердження номера', async () => {
      const { rows, sent, service } = await linked();
      await service.setApproved('t1', rows[0]!.id, true);
      expect(sent).toHaveLength(1);
      expect(sent[0]!.chatId).toBe(100n);
      expect(sent[0]!.text).toMatch(/підтверджено/i);
      expect(sent[0]!.text).toMatch(/чек/i);
    });

    it('повторне схвалення вже схваленого не дублює повідомлення', async () => {
      const { rows, sent, service } = await linked();
      await service.setApproved('t1', rows[0]!.id, true);
      await service.setApproved('t1', rows[0]!.id, true);
      expect(sent).toHaveLength(1);
    });

    it('схвалення персоналу повідомляє про підключення до стрічки продажів', async () => {
      const { rows, sent, service } = setup();
      await service.handleUpdate('t1', start(100));
      sent.length = 0;
      await service.setApproved('t1', rows[0]!.id, true, { asStaff: true });
      expect(sent).toHaveLength(1);
      expect(sent[0]!.text).toMatch(/продаж/i);
    });

    it('зняття схвалення нічого не надсилає', async () => {
      const { rows, sent, service } = await linked();
      await service.setApproved('t1', rows[0]!.id, true);
      sent.length = 0;
      await service.setApproved('t1', rows[0]!.id, false);
      expect(sent).toHaveLength(0);
    });

    it('збій відправки повідомлення не ламає схвалення', async () => {
      const ctx = await linked();
      (ctx.service as unknown as { api: { sendMessage: () => Promise<never> } }).api.sendMessage = async () => {
        throw new Error('network');
      };
      await expect(ctx.service.setApproved('t1', ctx.rows[0]!.id, true)).resolves.toBeUndefined();
      expect(ctx.rows[0]!.approved).toBe(true);
    });
  });
  describe('виправлення за результатами рев’ю', () => {
    const partner: PartnerCandidate = { dataSourceId: 'ds', partnerExternalId: 7, name: 'Іваненко', cardNumber: '123' };

    it('повторне схвалення після /stop НЕ скидає історію (інакше піде «останній неотриманий» старий чек)', async () => {
      const { rows, partners, service } = setup();
      partners.push(partner);
      await service.handleUpdate('t1', contactMsg(100, 100, 100, '0671234567'));
      await service.link('t1', rows[0]!.id, { dataSourceId: 'ds', partnerExternalId: 7 });
      await service.setApproved('t1', rows[0]!.id, true);
      const sentAt = new Date('2026-12-26T10:00:00Z');
      rows[0]!.historySentAt = sentAt;
      await service.setApproved('t1', rows[0]!.id, false);
      await service.setApproved('t1', rows[0]!.id, true);
      expect(rows[0]!.historySentAt).toEqual(sentAt);
    });

    it.each(['Покупець основний', 'база', ' БАЗА ', ''])('партнера «%s» не можна привʼязати як клієнта', async (name) => {
      const { rows, partners, service } = setup();
      partners.push({ ...partner, name });
      await service.handleUpdate('t1', start(100));
      await expect(
        service.link('t1', rows[0]!.id, { dataSourceId: 'ds', partnerExternalId: 7 }),
      ).rejects.toThrow(BadRequestException);
    });
  });
  it('customerChatIds: лише схвалені клієнти (з прив’язкою) свого tenant', async () => {
    const { rows, service } = setup();
    for (const c of [100, 200, 300]) await service.handleUpdate('t1', start(c));
    await service.handleUpdate('t2', start(400));
    Object.assign(rows[0]!, { approved: true, partnerExternalId: 7 });
    Object.assign(rows[1]!, { approved: true, partnerExternalId: null });
    Object.assign(rows[2]!, { approved: false, partnerExternalId: 9 });
    Object.assign(rows[3]!, { approved: true, partnerExternalId: 5 });
    expect(await service.customerChatIds('t1')).toEqual([100n]);
  });
});
