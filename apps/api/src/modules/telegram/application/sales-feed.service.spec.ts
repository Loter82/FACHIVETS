import type { PrismaService } from '@/prisma/prisma.module';
import type { SendResult, TelegramApiService } from '../infrastructure/telegram-api.service';
import { findCustomerSales, findLatestCustomerSale, findNewSales, type NewSale } from './new-sales.query';
import { SalesFeedService } from './sales-feed.service';
import type { SubscribersService } from './subscribers.service';

jest.mock('./new-sales.query');
const findNewSalesMock = findNewSales as jest.MockedFunction<typeof findNewSales>;
const findCustomerSalesMock = findCustomerSales as jest.MockedFunction<typeof findCustomerSales>;
const findLatestMock = findLatestCustomerSale as jest.MockedFunction<typeof findLatestCustomerSale>;

interface Cust {
  id: string;
  chatId: bigint;
  partnerExternalId: number;
  since: Date;
  historySent: boolean;
}

const sale = (id: number, lines = 1): NewSale => ({
  documentExternalId: BigInt(id),
  partnerName: 'ТОВ Ромашка',
  dateTime: new Date('2026-12-01T07:05:00Z'),
  total: 100,
  lines: Array.from({ length: lines }, (_, i) => ({ name: `Товар ${i}`, qtty: 1, sum: 1 })),
});

function setup(opts: { state?: boolean; chats?: bigint[]; customers?: Cust[]; send?: (chat: bigint, text: string) => SendResult }) {
  const created: unknown[] = [];
  const marked: bigint[] = [];
  const customerMarked: Array<{ doc: bigint; chat: bigint }> = [];
  const historyMarked: string[] = [];
  const prisma = {
    telegramFeedState: {
      findUnique: async () => (opts.state === false ? null : { baselineAt: new Date('2026-12-01T00:00:00Z') }),
      create: async (a: unknown) => {
        created.push(a);
        return a;
      },
    },
    customerSaleNotification: {
      createMany: async ({ data }: { data: Array<{ documentExternalId: bigint; chatId: bigint }> }) => {
        customerMarked.push(...data.map((d) => ({ doc: d.documentExternalId, chat: d.chatId })));
        return { count: data.length };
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
    staffChatIds: async () => opts.chats ?? [],
    customerSubscribers: async () => opts.customers ?? [],
    markHistorySent: async (_t: string, id: string) => {
      historyMarked.push(id);
    },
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
  return {
    service: new SalesFeedService(prisma, api, subscribers),
    created,
    marked,
    customerMarked,
    historyMarked,
    sent,
    revoked,
  };
}

beforeEach(() => {
  findNewSalesMock.mockReset();
  findCustomerSalesMock.mockReset();
  findLatestMock.mockReset();
  findNewSalesMock.mockResolvedValue([]);
  findCustomerSalesMock.mockResolvedValue([]);
  findLatestMock.mockResolvedValue(null);
});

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
  describe('чеки клієнтам', () => {
    const since = new Date(Date.now() - 3_600_000);
    const cust = (over: Partial<Cust> = {}): Cust => ({
      id: 'c1',
      chatId: 5n,
      partnerExternalId: 7,
      since,
      historySent: true,
      ...over,
    });

    it('клієнт отримує свій чек у клієнтському форматі, персонал — стрічку; не навпаки', async () => {
      const { service, sent, customerMarked } = setup({ chats: [1n], customers: [cust()] });
      findNewSalesMock.mockResolvedValue([sale(10)]);
      findCustomerSalesMock.mockResolvedValue([sale(20)]);
      await service.notifyNewSales('t', 'ds');
      const staffTexts = sent.filter((s) => s.chat === 1n).map((s) => s.text);
      const custTexts = sent.filter((s) => s.chat === 5n).map((s) => s.text);
      expect(staffTexts).toHaveLength(1);
      expect(staffTexts[0]).toContain('Новий продаж');
      expect(custTexts).toHaveLength(1);
      expect(custTexts[0]).toContain('Дякуємо за покупку');
      expect(custTexts[0]).not.toContain('Ромашка');
      expect(customerMarked).toEqual([{ doc: 20n, chat: 5n }]);
      expect(findCustomerSalesMock.mock.calls[0]!.slice(2, 6)).toEqual(['ds', 7, 5n, since]);
    });

    it('клієнти обслуговуються і без жодного підписника-персоналу', async () => {
      const { service, sent } = setup({ chats: [], customers: [cust()] });
      findCustomerSalesMock.mockResolvedValue([sale(20)]);
      await service.notifyNewSales('t', 'ds');
      expect(sent.map((s) => s.chat)).toEqual([5n]);
    });

    it('заблокований клієнт знімається зі схвалення, інший клієнт отримує своє', async () => {
      const { service, revoked, sent, customerMarked } = setup({
        customers: [cust({ id: 'a', chatId: 5n }), cust({ id: 'b', chatId: 6n, partnerExternalId: 8 })],
        send: (chat) => (chat === 5n ? { ok: false, blocked: true, error: 'blocked' } : { ok: true }),
      });
      findCustomerSalesMock.mockResolvedValue([sale(20)]);
      await service.notifyNewSales('t', 'ds');
      expect(revoked).toEqual([5n]);
      expect(sent.some((s) => s.chat === 6n)).toBe(true);
      expect(customerMarked).toEqual([{ doc: 20n, chat: 6n }]);
    });

    it('часткова доставка (друга частина впала): маркер не ставиться', async () => {
      let n = 0;
      const { service, customerMarked } = setup({
        customers: [cust()],
        send: () => (++n === 2 ? { ok: false, blocked: false, error: 'network' } : { ok: true }),
      });
      findCustomerSalesMock.mockResolvedValue([{ ...sale(20), lines: sale(20, 400).lines }]);
      await service.notifyNewSales('t', 'ds');
      expect(customerMarked).toHaveLength(0);
    });

    it('збій на першому чеку зупиняє чергу цього клієнта (порядок зберігається), інші клієнти йдуть далі', async () => {
      const { service, sent } = setup({
        customers: [cust({ id: 'a', chatId: 5n }), cust({ id: 'b', chatId: 6n })],
        send: (chat) => (chat === 5n ? { ok: false, blocked: false, error: 'network' } : { ok: true }),
      });
      findCustomerSalesMock.mockResolvedValue([sale(20), sale(21)]);
      await service.notifyNewSales('t', 'ds');
      expect(sent.filter((s) => s.chat === 5n)).toHaveLength(1);
      expect(sent.filter((s) => s.chat === 6n)).toHaveLength(2);
    });

    it('після схвалення надсилається останній чек (історія) і позначається', async () => {
      const { service, sent, customerMarked, historyMarked } = setup({ customers: [cust({ historySent: false })] });
      findLatestMock.mockResolvedValue(sale(15));
      await service.notifyNewSales('t', 'ds');
      expect(sent).toHaveLength(1);
      expect(customerMarked).toEqual([{ doc: 15n, chat: 5n }]);
      expect(historyMarked).toEqual(['c1']);
      expect(findLatestMock.mock.calls[0]!.slice(2, 5)).toEqual(['ds', 7, 5n]);
    });

    it('історія: збій доставки не позначає історію надісланою (повтор у наступному циклі)', async () => {
      const { service, historyMarked, customerMarked } = setup({
        customers: [cust({ historySent: false })],
        send: () => ({ ok: false, blocked: false, error: 'network' }),
      });
      findLatestMock.mockResolvedValue(sale(15));
      await service.notifyNewSales('t', 'ds');
      expect(historyMarked).toHaveLength(0);
      expect(customerMarked).toHaveLength(0);
      expect(findCustomerSalesMock).not.toHaveBeenCalled();
    });

    it('історії немає (покупок не було): історія позначається, нічого не надсилається', async () => {
      const { service, sent, historyMarked } = setup({ customers: [cust({ historySent: false })] });
      findLatestMock.mockResolvedValue(null);
      await service.notifyNewSales('t', 'ds');
      expect(sent).toHaveLength(0);
      expect(historyMarked).toEqual(['c1']);
    });

    it('історія чекає, поки чек, пробитий біля каси, встигне синхронізуватись і «відлежатись»', async () => {
      const { service, sent, historyMarked } = setup({
        customers: [cust({ historySent: false, since: new Date(Date.now() - 30_000) })],
      });
      findLatestMock.mockResolvedValue(sale(15));
      findCustomerSalesMock.mockResolvedValue([sale(16)]);
      await service.notifyNewSales('t', 'ds');
      expect(findLatestMock).not.toHaveBeenCalled();
      expect(findCustomerSalesMock).not.toHaveBeenCalled();
      expect(sent).toHaveLength(0);
      expect(historyMarked).toHaveLength(0);
    });

    it('якщо історія вже надіслана, останній чек повторно не шукається', async () => {
      const { service } = setup({ customers: [cust({ historySent: true })] });
      await service.notifyNewSales('t', 'ds');
      expect(findLatestMock).not.toHaveBeenCalled();
    });

    it('помилка запиту одного клієнта не зупиняє інших', async () => {
      const { service, sent } = setup({
        customers: [cust({ id: 'a', chatId: 5n, partnerExternalId: 7 }), cust({ id: 'b', chatId: 6n, partnerExternalId: 8 })],
      });
      findCustomerSalesMock.mockImplementation(async (_p, _t, _d, partner) => {
        if (partner === 7) throw new Error('db down');
        return [sale(30)];
      });
      await service.notifyNewSales('t', 'ds');
      expect(sent.map((s) => s.chat)).toEqual([6n]);
    });
  });
});
