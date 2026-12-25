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
  const sent: Array<{ chatId: number | bigint; text: string }> = [];
  const api = {
    sendMessage: async (chatId: number | bigint, text: string) => {
      sent.push({ chatId, text });
      return { ok: true as const };
    },
  } as unknown as TelegramApiService;
  return { rows, sent, service: new SubscribersService(prisma, api) };
}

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
});
