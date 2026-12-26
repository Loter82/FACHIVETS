import type { PrismaService } from '@/prisma/prisma.module';
import type { TelegramApiService, TelegramUpdate } from '../infrastructure/telegram-api.service';
import { SubscribersService } from './subscribers.service';

interface Row {
  id: string;
  tenantId: string;
  chatId: bigint;
  username: string | null;
  firstName: string | null;
  approved: boolean;
  phone?: string | null;
  partnerExternalId?: number | null;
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
        data: { approved: boolean };
      }) => {
        let count = 0;
        for (const r of rows) {
          if (r.tenantId !== where.tenantId) continue;
          if (where.id !== undefined && r.id !== where.id) continue;
          if (where.chatId !== undefined && r.chatId !== where.chatId) continue;
          r.approved = data.approved;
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
  return { rows, sent, service: new SubscribersService(prisma, api) };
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
    await service.setApproved('t1', rows[0]!.id, true);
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
    await service.setApproved('t1', rows[0]!.id, true);
    await service.revokeByChatId('t1', 100n);
    expect(rows[0]!.approved).toBe(false);
  });

  it('approvedChatIds повертає лише схвалених свого tenant', async () => {
    const { rows, service } = setup();
    await service.handleUpdate('t1', start(100));
    await service.handleUpdate('t1', start(200));
    await service.handleUpdate('t2', start(300));
    await service.setApproved('t1', rows[0]!.id, true);
    await service.setApproved('t2', rows[2]!.id, true);
    expect(await service.approvedChatIds('t1')).toEqual([100n]);
  });

  it('setApproved не чіпає підписника чужого tenant', async () => {
    const { rows, service } = setup();
    await service.handleUpdate('t2', start(300));
    await service.setApproved('t1', rows[0]!.id, true);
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
    await service.setApproved('t1', rows[0]!.id, true);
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
});
