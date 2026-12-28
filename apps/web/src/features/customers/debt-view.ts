import type { DebtLevel, LedgerKind } from '@unipro-crm/shared-types';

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
