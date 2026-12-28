import { debtLevel, isDebtor, ledgerKind } from './debt-logic';

const NOW = new Date('2026-12-28T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

describe('debtLevel', () => {
  it('без надходжень: never', () => {
    expect(debtLevel(null, NOW)).toEqual({ days: null, level: 'never' });
  });

  it.each([
    [0, 'ok'],
    [9, 'ok'],
    [10, 'warn'],
    [19, 'warn'],
    [20, 'high'],
    [29, 'high'],
    [30, 'critical'],
    [200, 'critical'],
  ])('%i днів: %s', (days, level) => {
    expect(debtLevel(daysAgo(days), NOW)).toEqual({ days, level });
  });

  it('дата з майбутнього дає 0 днів і ok', () => {
    expect(debtLevel(new Date(NOW.getTime() + 3_600_000), NOW)).toEqual({ days: 0, level: 'ok' });
  });
});

describe('isDebtor', () => {
  it('борг від 1 грн', () => {
    expect(isDebtor(-1)).toBe(true);
    expect(isDebtor(-22335)).toBe(true);
  });
  it('мізерна сума, нуль і переплата не борг', () => {
    expect(isDebtor(-0.99)).toBe(false);
    expect(isDebtor(0)).toBe(false);
    expect(isDebtor(500)).toBe(false);
  });
});

describe('ledgerKind', () => {
  it.each([
    [2, 'purchase', 'Продаж'],
    [4, 'payment', 'Надходження коштів'],
    [11, 'return', 'Повернення покупцеві'],
    [1, 'supplier', 'Прихід'],
    [99, 'other', 'Операція 99'],
  ])('тип %i', (op, kind, label) => {
    expect(ledgerKind(op)).toEqual({ kind, label });
  });
});
