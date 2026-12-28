import type { DebtLevel, LedgerKind } from '@unipro-crm/shared-types';

/** Борг менший за цю суму (грн, за модулем) вважаємо нульовим. */
export const DEBT_MIN = 1;

const DAY_MS = 86_400_000;

/** Рівні за давністю останнього надходження: <10 ok, 10–19 warn, 20–29 high, 30+ critical. */
export function debtLevel(
  lastPaymentAt: Date | null,
  now: Date,
): { days: number | null; level: DebtLevel } {
  if (!lastPaymentAt) return { days: null, level: 'never' };
  const days = Math.max(0, Math.floor((now.getTime() - lastPaymentAt.getTime()) / DAY_MS));
  const level: DebtLevel = days >= 30 ? 'critical' : days >= 20 ? 'high' : days >= 10 ? 'warn' : 'ok';
  return { days, level };
}

/** Баланс у знаку Unipro: мінус означає, що клієнт винен. */
export function isDebtor(balance: number): boolean {
  return balance <= -DEBT_MIN;
}

const KIND_BY_OPER: Record<number, { kind: LedgerKind; label: string }> = {
  2: { kind: 'purchase', label: 'Продаж' },
  4: { kind: 'payment', label: 'Надходження коштів' },
  11: { kind: 'return', label: 'Повернення покупцеві' },
  1: { kind: 'supplier', label: 'Прихід' },
};

export function ledgerKind(operType: number): { kind: LedgerKind; label: string } {
  return KIND_BY_OPER[operType] ?? { kind: 'other', label: `Операція ${operType}` };
}
