import { Injectable, Logger } from '@nestjs/common';

export interface TelegramUpdate {
  update_id: number;
  message?: {
    chat: { id: number };
    text?: string;
    from?: { id?: number; username?: string; first_name?: string };
    contact?: { phone_number: string; user_id?: number };
  };
}

export type SendResult = { ok: true } | { ok: false; blocked: boolean; error: string };

interface ApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
}

/** Тонкий клієнт Telegram Bot API на fetch. Без TELEGRAM_BOT_TOKEN вимкнений. */
@Injectable()
export class TelegramApiService {
  private readonly logger = new Logger(TelegramApiService.name);
  private readonly token = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  readonly enabled = this.token !== '';
  private lastWarnAt = new Map<string, number>();

  private scrub(text: string): string {
    return this.token ? text.split(this.token).join('***') : text;
  }

  private async call<T>(
    method: string,
    body: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<{ status: number; data: ApiResponse<T> }> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`https://api.telegram.org/bot${this.token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as ApiResponse<T>;
      return { status: res.status, data };
    } finally {
      clearTimeout(timer);
    }
  }

  private warnOnce(message: string): void {
    const text = this.scrub(message);
    const last = this.lastWarnAt.get(text) ?? 0;
    if (Date.now() - last < 10 * 60_000) return;
    this.lastWarnAt.set(text, Date.now());
    this.logger.warn(text);
  }

  async sendMessage(
    chatId: number | bigint,
    html: string,
    opts?: { replyMarkup?: Record<string, unknown> },
  ): Promise<SendResult> {
    if (!this.enabled) return { ok: false, blocked: false, error: 'Telegram bot token is not set' };
    try {
      const { status, data } = await this.call(
        'sendMessage',
        {
          chat_id: String(chatId),
          text: html,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
          ...(opts?.replyMarkup ? { reply_markup: opts.replyMarkup } : {}),
        },
        15_000,
      );
      if (data.ok) return { ok: true };
      const description = data.description ?? `HTTP ${status}`;
      const blocked = status === 403 || /chat not found/i.test(description);
      return { ok: false, blocked, error: this.scrub(description) };
    } catch (err) {
      return { ok: false, blocked: false, error: this.scrub((err as Error).message) };
    }
  }

  async getUpdates(offset: number, timeoutSec: number): Promise<TelegramUpdate[]> {
    if (!this.enabled) return [];
    try {
      const { status, data } = await this.call<TelegramUpdate[]>(
        'getUpdates',
        { offset, timeout: timeoutSec, allowed_updates: ['message'] },
        (timeoutSec + 10) * 1000,
      );
      if (!data.ok) {
        // 409 — норма під час накладання інстансів при деплої; решту (неправильний токен,
        // активний webhook) показуємо, але не частіше ніж раз на 10 хвилин.
        if (status !== 409) this.warnOnce(`getUpdates HTTP ${status}: ${data.description ?? 'unknown error'}`);
        return [];
      }
      return data.result ?? [];
    } catch (err) {
      this.logger.warn(`getUpdates failed: ${this.scrub((err as Error).message)}`);
      return [];
    }
  }
}
