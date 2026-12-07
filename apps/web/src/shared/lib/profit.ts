import { fmt } from './format';

/** Копійки навколо нуля — це нуль, а не «-0 грн» червоним. */
const rounded = (v: number): number => Math.round(v) || 0;

/** «+100 грн» для прибутку, «-100 грн» для збитку. */
export function signedProfit(value: number): string {
  const v = rounded(value);
  return v > 0 ? `+${fmt.money(v)}` : fmt.money(v);
}

export function profitColor(value: number | null, positive = 'text-emerald-600'): string {
  return value !== null && rounded(value) < 0 ? 'text-rose-600' : positive;
}
