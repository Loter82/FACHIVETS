export interface SaleLine {
  name: string;
  qtty: number;
  sum: number;
}

export interface SaleForMessage {
  /** null / порожнє / «Покупець основний» → «Роздріб». */
  partnerName: string | null;
  dateTime: Date;
  lines: SaleLine[];
  total: number;
}

/** Ліміт Telegram на довжину одного повідомлення. */
export const TELEGRAM_MAX_LEN = 4096;

const MONEY = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const QTY = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 3, useGrouping: false });

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * mirror_documents.dateTime — це київський настінний час із Unipro, збережений як UTC
 * (перевірено: max(dateTime) випереджає createdAt на 2 години). Тому показуємо його
 * поля як є, без перетворення часового поясу.
 */
function wallClock(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')}.${get('month')}.${get('year')} ${get('hour')}:${get('minute')}`;
}

function isRetail(name: string | null): boolean {
  const n = (name ?? '').trim().toLowerCase();
  return n === '' || n === 'покупець основний';
}

/**
 * Збирає повідомлення ≤ 4096: шапка лише в першій частині, підсумок — в останній;
 * жоден рядок позиції не розрізається.
 */
function buildParts(header: string, lines: SaleLine[], footer: string): string[] {
  const budget = TELEGRAM_MAX_LEN - footer.length;
  const parts: string[] = [];
  let current = header;
  for (const l of lines) {
    let line = `• ${escapeHtml(l.name)} × ${QTY.format(l.qtty)}`;
    if (line.length + 1 > budget - header.length) line = line.slice(0, budget - header.length - 2);
    if (current.length + line.length + 1 > budget) {
      parts.push(current.trimEnd());
      current = '';
    }
    current += `${line}\n`;
  }
  parts.push(current.trimEnd() + footer);
  return parts;
}

/** Текст повідомлення(нь) про продаж для персоналу. */
export function formatSaleMessages(sale: SaleForMessage): string[] {
  const client = isRetail(sale.partnerName) ? 'Роздріб' : escapeHtml(sale.partnerName!.trim());
  const header = `🛒 <b>Новий продаж</b>\nКлієнт: ${client}\nЧас: ${wallClock(sale.dateTime)}\n`;
  return buildParts(header, sale.lines, `\n<b>Разом: ${MONEY.format(sale.total)} грн</b>`);
}

/** Чек для самого покупця: без назви партнера й службових полів. */
export function formatCustomerReceiptMessages(sale: SaleForMessage): string[] {
  const header = `🧾 <b>Дякуємо за покупку!</b>\nДата: ${wallClock(sale.dateTime)}\n`;
  return buildParts(header, sale.lines, `\n<b>Разом: ${MONEY.format(sale.total)} грн</b>`);
}
