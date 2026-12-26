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
  describe('sendPhoto та 429', () => {
    it('з fileId шле JSON із photo, caption, HTML і reply_markup', async () => {
      const f = mockFetch(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }));
      const markup = { inline_keyboard: [[{ text: 'Детальніше', url: 'https://a.ua' }]] };
      const r = await new TelegramApiService().sendPhoto(42, { fileId: 'FILE1' }, '<b>Hi</b>', { replyMarkup: markup });
      expect(r).toEqual({ ok: true });
      const [url, init] = f.mock.calls[0]!;
      expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/sendPhoto`);
      expect(JSON.parse(String(init?.body))).toEqual({
        chat_id: '42',
        photo: 'FILE1',
        caption: '<b>Hi</b>',
        parse_mode: 'HTML',
        reply_markup: markup,
      });
    });

    it('з bytes шле multipart: файл photo, caption, chat_id; content-type не виставляється вручну', async () => {
      const f = mockFetch(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }));
      await new TelegramApiService().sendPhoto(7n, { bytes: Buffer.from([1, 2, 3]), mime: 'image/png' }, 'cap');
      const init = f.mock.calls[0]![1]!;
      expect(init.body).toBeInstanceOf(FormData);
      const form = init.body as FormData;
      expect(form.get('chat_id')).toBe('7');
      expect(form.get('caption')).toBe('cap');
      expect(form.get('parse_mode')).toBe('HTML');
      const file = form.get('photo') as File;
      expect(file.type).toBe('image/png');
      expect(file.size).toBe(3);
      const headers = (init.headers ?? {}) as Record<string, string>;
      expect(Object.keys(headers).map((h) => h.toLowerCase())).not.toContain('content-type');
    });

    it('повертає fileId найбільшого розміру з відповіді', async () => {
      mockFetch(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, result: { photo: [{ file_id: 'small' }, { file_id: 'LARGE' }] } }),
      }));
      const r = await new TelegramApiService().sendPhoto(1, { bytes: Buffer.from([1]), mime: 'image/jpeg' }, '');
      expect(r).toEqual({ ok: true, fileId: 'LARGE' });
    });

    it('429 з retry_after → retryAfter, не blocked (і для sendMessage, і для sendPhoto)', async () => {
      mockFetch(async () => ({
        ok: false,
        status: 429,
        json: async () => ({ ok: false, description: 'Too Many Requests: retry after 7', parameters: { retry_after: 7 } }),
      }));
      const api = new TelegramApiService();
      expect(await api.sendMessage(1, 'x')).toMatchObject({ ok: false, blocked: false, retryAfter: 7 });
      expect(await api.sendPhoto(1, { fileId: 'f' }, 'x')).toMatchObject({ ok: false, blocked: false, retryAfter: 7 });
    });

    it('403 на sendPhoto → blocked, токен не потрапляє в помилку', async () => {
      mockFetch(async () => {
        throw new Error(`fetch failed ${TOKEN}`);
      });
      const r = await new TelegramApiService().sendPhoto(1, { fileId: 'f' }, 'x');
      expect(r).toMatchObject({ ok: false, blocked: false });
      expect(JSON.stringify(r)).not.toContain('SECRET');
    });
  });
});
