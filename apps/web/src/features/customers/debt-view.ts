import type { DebtFilter, DebtLevel, DebtSort, LedgerKind } from '@unipro-crm/shared-types';

/** Лише відповідність поля відповіді сервера до класу й тексту; нічого не рахуємо. */
export function levelClass(level: DebtLevel): string {
  switch (level) {
    case 'never':
    case 'critical':
      return 'bg-error/10 text-error';
    case 'high':
      return 'bg-warning/20 text-warning';
    case 'warn':
      return 'bg-warning/10 text-warning';
    default:
      return '';
  }
}

export function levelText(level: DebtLevel, days: number | null): string {
  if (level === 'never' || days === null) return 'не платив';
  return `${days} дн. тому`;
}

export function kindClass(kind: LedgerKind): string {
  switch (kind) {
    case 'purchase':
      return 'text-error';
    case 'payment':
    case 'return':
      return 'text-success';
    default:
      return 'text-base-content/60';
  }
}

// Дати в базі — київський годинник, записаний як UTC: показуємо як є.
const D = new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
const DT = new Intl.DateTimeFormat('uk-UA', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
});

export const wallDate = (iso: string | null | undefined): string => (iso ? D.format(new Date(iso)) : '—');
export const wallDateTime = (iso: string | null | undefined): string => (iso ? DT.format(new Date(iso)) : '—');

export const DEBT_FILTERS: Array<{ value: DebtFilter; label: string }> = [
  { value: 'all', label: 'Усі' },
  { value: 'd10', label: '10+ дн.' },
  { value: 'd20', label: '20+ дн.' },
  { value: 'd30', label: '30+ дн.' },
  { value: 'never', label: 'Не платив' },
];

export const DEBT_SORTS: Array<{ value: DebtSort; label: string; defaultOrder: 'asc' | 'desc' }> = [
  { value: 'debt', label: 'Сума боргу', defaultOrder: 'desc' },
  { value: 'lastPayment', label: 'Давність оплати', defaultOrder: 'asc' },
  { value: 'lastPurchase', label: 'Остання покупка', defaultOrder: 'desc' },
  { value: 'name', label: "Ім'я", defaultOrder: 'asc' },
];

/** Колір тексту для темної теми за рівнем давності, що прийшов із сервера. */
export function levelTone(level: DebtLevel): string {
  switch (level) {
    case 'never':
    case 'critical':
      return 'text-[#FF8A8A]';
    case 'high':
      return 'text-[#FBBF24]';
    case 'warn':
      return 'text-[#FDE68A]';
    default:
      return 'text-[#A6A6AE]';
  }
}

/** Групування вже готових рядків за календарним днем (перші 10 символів ISO), порядок зберігається. */
export function groupByDay<T extends { at: string }>(rows: T[]): Array<{ day: string; rows: T[] }> {
  const out: Array<{ day: string; rows: T[] }> = [];
  for (const r of rows) {
    const day = r.at.slice(0, 10);
    const last = out[out.length - 1];
    if (last && last.day === day) last.rows.push(r);
    else out.push({ day, rows: [r] });
  }
  return out;
}

/** `tel:` лише для номера, де є хоча б 7 цифр; зберігаємо початковий «+». */
export function dialHref(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7) return null;
  return `tel:${phone.trim().startsWith('+') ? '+' : ''}${digits}`;
}

/** Наступна сторінка для «Показати ще»: undefined, коли все вже завантажено. */
export function nextPage(loaded: number, total: number, page: number): number | undefined {
  return loaded < total ? page + 1 : undefined;
}

/** Колір суми в журналі для темної теми. */
export function kindTone(kind: LedgerKind): string {
  switch (kind) {
    case 'purchase':
      return 'text-[#FF8A8A]';
    case 'payment':
    case 'return':
      return 'text-[#4ADE80]';
    default:
      return 'text-[#A6A6AE]';
  }
}
