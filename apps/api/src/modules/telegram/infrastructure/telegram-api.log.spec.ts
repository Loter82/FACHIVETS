import { Logger } from '@nestjs/common';
import { TelegramApiService } from './telegram-api.service';

const realFetch = global.fetch;

describe('TelegramApiService.getUpdates: діагностика збоїв', () => {
  beforeEach(() => {
    process.env.TELEGRAM_BOT_TOKEN = '123:SECRET';
  });
  afterEach(() => {
    global.fetch = realFetch;
    delete process.env.TELEGRAM_BOT_TOKEN;
    jest.restoreAllMocks();
  });

  it('неправильний токен (401) пишеться в лог, токен у лозі замаскований', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    global.fetch = (async () => ({
      ok: false,
      status: 401,
      json: async () => ({ ok: false, description: 'Unauthorized 123:SECRET' }),
    })) as unknown as typeof fetch;
    expect(await new TelegramApiService().getUpdates(0, 1)).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    const msg = String(warn.mock.calls[0]![0]);
    expect(msg).toContain('401');
    expect(msg).not.toContain('SECRET');
  });

  it('409 (накладання інстансів під час деплою) не засмічує лог', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    global.fetch = (async () => ({
      ok: false,
      status: 409,
      json: async () => ({ ok: false, description: 'Conflict: terminated by other getUpdates request' }),
    })) as unknown as typeof fetch;
    await new TelegramApiService().getUpdates(0, 1);
    expect(warn).not.toHaveBeenCalled();
  });

  it('однакова помилка підряд логується не частіше ніж раз на 10 хвилин', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    global.fetch = (async () => ({
      ok: false,
      status: 401,
      json: async () => ({ ok: false, description: 'Unauthorized' }),
    })) as unknown as typeof fetch;
    const api = new TelegramApiService();
    await api.getUpdates(0, 1);
    await api.getUpdates(0, 1);
    await api.getUpdates(0, 1);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
