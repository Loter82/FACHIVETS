import { TelegramApiService } from './telegram-api.service';

const TOKEN = '123:SECRET';
const realFetch = global.fetch;

function mockFetch(impl: (url: string, init?: RequestInit) => Promise<Partial<Response>>) {
  const fn = jest.fn(impl);
  global.fetch = fn as unknown as typeof fetch;
  return fn;
}

describe('TelegramApiService', () => {
  beforeEach(() => {
    process.env.TELEGRAM_BOT_TOKEN = TOKEN;
  });
  afterEach(() => {
    global.fetch = realFetch;
    delete process.env.TELEGRAM_BOT_TOKEN;
  });

  it('sendMessage шле HTML у sendMessage-ендпоінт', async () => {
    const f = mockFetch(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }));
    const r = await new TelegramApiService().sendMessage(42, '<b>hi</b>');
    expect(r).toEqual({ ok: true });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(JSON.parse(String(init?.body))).toEqual({
      chat_id: '42',
      text: '<b>hi</b>',
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    });
  });

  it('sendMessage з replyMarkup кладе reply_markup у запит', async () => {
    const f = mockFetch(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }));
    await new TelegramApiService().sendMessage(42, 'x', { replyMarkup: { remove_keyboard: true } });
    const body = JSON.parse(String(f.mock.calls[0]![1]?.body));
    expect(body.reply_markup).toEqual({ remove_keyboard: true });
  });

  it('403 → blocked', async () => {
    mockFetch(async () => ({
      ok: false,
      status: 403,
      json: async () => ({ ok: false, description: 'Forbidden: bot was blocked by the user' }),
    }));
    const r = await new TelegramApiService().sendMessage(1, 'x');
    expect(r).toMatchObject({ ok: false, blocked: true });
  });

  it('мережева помилка → не blocked, токен не витікає в текст помилки', async () => {
    mockFetch(async () => {
      throw new Error(`fetch failed for https://api.telegram.org/bot${TOKEN}/sendMessage`);
    });
    const r = await new TelegramApiService().sendMessage(1, 'x');
    expect(r).toMatchObject({ ok: false, blocked: false });
    expect(JSON.stringify(r)).not.toContain('SECRET');
  });

  it('без токена: enabled=false і fetch не викликається', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    const f = mockFetch(async () => ({ ok: true, json: async () => ({}) }));
    const api = new TelegramApiService();
    expect(api.enabled).toBe(false);
    expect(await api.sendMessage(1, 'x')).toMatchObject({ ok: false, blocked: false });
    expect(await api.getUpdates(0, 1)).toEqual([]);
    expect(f).not.toHaveBeenCalled();
  });

  it('getUpdates повертає result з offset і timeout', async () => {
    const f = mockFetch(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, result: [{ update_id: 7 }] }),
    }));
    const r = await new TelegramApiService().getUpdates(7, 25);
    expect(r).toEqual([{ update_id: 7 }]);
    expect(JSON.parse(String(f.mock.calls[0]![1]?.body))).toMatchObject({ offset: 7, timeout: 25 });
  });
});
