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

export type SendResult =
  | { ok: true; fileId?: string }
  | { ok: false; blocked: boolean; error: string; retryAfter?: number };

interface ApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
  parameters?: { retry_after?: number };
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
    body: Record<string, unknown> | FormData,
    timeoutMs: number,
  ): Promise<{ status: number; data: ApiResponse<T> }> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`https://api.telegram.org/bot${this.token}/${method}`, {
        method: 'POST',
        // Для FormData content-type (з boundary) виставляє сам fetch.
        ...(body instanceof FormData ? {} : { headers: { 'content-type': 'application/json' } }),
        body: body instanceof FormData ? body : JSON.stringify(body),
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

  /** Спільний розбір відповіді sendMessage/sendPhoto: blocked на 403, retryAfter на 429. */
  private interpretSend(
    status: number,
    data: ApiResponse<unknown>,
  ): SendResult {
    if (data.ok) {
      const photos = (data.result as { photo?: Array<{ file_id: string }> } | undefined)?.photo;
      const fileId = photos && photos.length > 0 ? photos[photos.length - 1]!.file_id : undefined;
      return fileId ? { ok: true, fileId } : { ok: true };
    }
    const description = data.description ?? `HTTP ${status}`;
    if (status === 429) {
      return {
        ok: false,
        blocked: false,
        error: this.scrub(description),
        retryAfter: data.parameters?.retry_after ?? 5,
      };
    }
    const blocked = status === 403 || /chat not found/i.test(description);
    return { ok: false, blocked, error: this.scrub(description) };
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
      return this.interpretSend(status, data);
    } catch (err) {
      return { ok: false, blocked: false, error: this.scrub((err as Error).message) };
    }
  }

  /** Фото за file_id (JSON) або файлом (multipart); у відповіді повертає file_id для повторного використання. */
  async sendPhoto(
    chatId: number | bigint,
    photo: { fileId: string } | { bytes: Buffer; mime: string },
    caption: string,
    opts?: { replyMarkup?: Record<string, unknown> },
  ): Promise<SendResult> {
    if (!this.enabled) return { ok: false, blocked: false, error: 'Telegram bot token is not set' };
    try {
      let body: Record<string, unknown> | FormData;
      if ('fileId' in photo) {
        body = {
          chat_id: String(chatId),
          photo: photo.fileId,
          caption,
          parse_mode: 'HTML',
          ...(opts?.replyMarkup ? { reply_markup: opts.replyMarkup } : {}),
        };
      } else {
        const form = new FormData();
        form.set('chat_id', String(chatId));
        form.set('caption', caption);
        form.set('parse_mode', 'HTML');
        if (opts?.replyMarkup) form.set('reply_markup', JSON.stringify(opts.replyMarkup));
        form.set('photo', new Blob([new Uint8Array(photo.bytes)], { type: photo.mime }), `photo.${photo.mime.split('/')[1] ?? 'jpg'}`);
        body = form;
      }
      const { status, data } = await this.call<{ photo?: Array<{ file_id: string }> }>('sendPhoto', body, 30_000);
      return this.interpretSend(status, data);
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
