import { describe, expect, it } from 'vitest';
import { fmt } from './format';
import { profitColor, signedProfit } from './profit';

describe('signedProfit', () => {
  it('прибуток із плюсом, збиток лише з мінусом', () => {
    expect(signedProfit(100)).toBe(`+${fmt.money(100)}`);
    expect(signedProfit(-100)).toBe(fmt.money(-100));
  });

  it('нуль і копійки навколо нуля — без знака', () => {
    expect(signedProfit(0)).toBe(fmt.money(0));
    expect(signedProfit(-0.3)).toBe(fmt.money(0));
  });
});

describe('profitColor', () => {
  it('збиток червоний, решта — переданим кольором', () => {
    expect(profitColor(-135355)).toBe('text-rose-600');
    expect(profitColor(5, 'text-emerald-700')).toBe('text-emerald-700');
    expect(profitColor(-0.3)).toBe('text-emerald-600');
    expect(profitColor(null, '')).toBe('');
  });
});
