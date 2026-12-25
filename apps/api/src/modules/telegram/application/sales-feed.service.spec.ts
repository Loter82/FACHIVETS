import type { PrismaService } from '@/prisma/prisma.module';
import type { SendResult, TelegramApiService } from '../infrastructure/telegram-api.service';
import { findNewSales, type NewSale } from './new-sales.query';
import { SalesFeedService } from './sales-feed.service';
import type { SubscribersService } from './subscribers.service';

jest.mock('./new-sales.query');
const findNewSalesMock = findNewSales as jest.MockedFunction<typeof findNewSales>;

const sale = (id: number, lines = 1): NewSale => ({
  documentExternalId: BigInt(id),
  partnerName: 'ТОВ Ромашка',
  dateTime: new Date('2026-12-01T07:05:00Z'),
  total: 100,
  lines: Array.from({ length: lines }, (_, i) => ({ name: `Товар ${i}`, qtty: 1, sum: 1 })),
});

function setup(opts: { state?: boolean; chats?: bigint[]; send?: (chat: bigint, text: string) => SendResult }) {
  const created: unknown[] = [];
  const marked: bigint[] = [];
  const prisma = {
    telegramFeedState: {
      findUnique: async () => (opts.state === false ? null : { baselineAt: new Date('2026-12-01T00:00:00Z') }),
      create: async (a: unknown) => {
        created.push(a);
        return a;
      },
    },
    saleNotification: {
      createMany: async ({ data }: { data: Array<{ documentExternalId: bigint }> }) => {
        marked.push(...data.map((d) => d.documentExternalId));
        return { count: data.length };
      },
    },
  } as unknown as PrismaService;
  const sent: Array<{ chat: bigint; text: string }> = [];
  const revoked: bigint[] = [];
  const subscribers = {
    approvedChatIds: async () => opts.chats ?? [],
    revokeByChatId: async (_t: string, chat: bigint) => {
      revoked.push(chat);
    },
  } as unknown as SubscribersService;
  const api = {
    enabled: true,
    sendMessage: async (chat: bigint, text: string) => {
      sent.push({ chat, text });
      return opts.send ? opts.send(chat, text) : ({ ok: true } as SendResult);
    },
  } as unknown as TelegramApiService;
  return { service: new SalesFeedService(prisma, api, subscribers), created, marked, sent, revoked };
}

beforeEach(() => findNewSalesMock.mockReset());

describe('SalesFeedService.notifyNewSales', () => {
  it('перший запуск лише ставить baseline: нічого не шле й не шукає', async () => {
    const { service, created, sent } = setup({ state: false, chats: [1n] });
    await service.notifyNewSales('t', 'ds');
    expect(created).toHaveLength(1);
    expect(findNewSalesMock).not.toHaveBeenCalled();
    expect(sent).toHaveLength(0);
  });

  it('без схвалених підписників не шле й не позначає продажі надісланими', async () => {
    const { service, marked, sent } = setup({ chats: [] });
    findNewSalesMock.mockResolvedValue([sale(1)]);
    await service.notifyNewSales('t', 'ds');
    expect(sent).toHaveLength(0);
    expect(marked).toHaveLength(0);
  });

  it('2 продажі × 2 підписники: 4 повідомлення і 2 записи в журнал', async () => {
    const { service, marked, sent } = setup({ chats: [1n, 2n] });
    findNewSalesMock.mockResolvedValue([sale(10), sale(11)]);
    await service.notifyNewSales('t', 'ds');
    expect(sent).toHaveLength(4);
    expect(marked).toEqual([10n, 11n]);
  });

  it('великий продаж надсилається всіма частинами по порядку', async () => {
    const { service, sent } = setup({ chats: [1n] });
    findNewSalesMock.mockResolvedValue([sale(10, 400)]);
    await service.notifyNewSales('t', 'ds');
    expect(sent.length).toBeGreaterThan(1);
    expect(sent[0]!.text).toContain('Клієнт:');
    expect(sent[sent.length - 1]!.text).toContain('Разом:');
  });

  it('заблокований бот знімає схвалення, інший підписник отримує', async () => {
    const { service, revoked, sent, marked } = setup({
      chats: [1n, 2n],
      send: (chat) => (chat === 1n ? { ok: false, blocked: true, error: 'blocked' } : { ok: true }),
    });
    findNewSalesMock.mockResolvedValue([sale(10)]);
    await service.notifyNewSales('t', 'ds');
    expect(revoked).toEqual([1n]);
    expect(sent.some((s) => s.chat === 2n)).toBe(true);
    expect(marked).toEqual([10n]);
  });

  it('усі відправки невдалі: продаж лишається невідправленим', async () => {
    const { service, marked } = setup({
      chats: [1n, 2n],
      send: () => ({ ok: false, blocked: false, error: 'network' }),
    });
    findNewSalesMock.mockResolvedValue([sale(10)]);
    await service.notifyNewSales('t', 'ds');
    expect(marked).toHaveLength(0);
  });

  it('виняток усередині не пробивається назовні', async () => {
    const { service } = setup({ chats: [1n] });
    findNewSalesMock.mockRejectedValue(new Error('db down'));
    await expect(service.notifyNewSales('t', 'ds')).resolves.toBeUndefined();
  });

  it('паралельний виклик для того ж джерела пропускається', async () => {
    const { service } = setup({ chats: [1n] });
    let release!: () => void;
    findNewSalesMock.mockImplementationOnce(
      () => new Promise<NewSale[]>((resolve) => (release = () => resolve([]))),
    );
    const first = service.notifyNewSales('t', 'ds');
    await new Promise((r) => setImmediate(r));
    await service.notifyNewSales('t', 'ds');
    expect(findNewSalesMock).toHaveBeenCalledTimes(1);
    release();
    await first;
  });

  it('ліміт 20 продажів на цикл передається в пошук', async () => {
    const { service } = setup({ chats: [1n] });
    findNewSalesMock.mockResolvedValue([]);
    await service.notifyNewSales('t', 'ds');
    expect(findNewSalesMock.mock.calls[0]![4]).toBe(20);
  });
});
