import { describe, expect, it } from 'vitest';
import {
  DEBT_FILTERS,
  DEBT_SORTS,
  dialHref,
  groupByDay,
  kindTone,
  levelClass,
  levelText,
  levelTone,
  nextPage,
  wallDate,
  wallDateTime,
} from './debt-view';

describe('debt-view', () => {
  it('levelClass для п’яти рівнів', () => {
    expect(levelClass('never')).toBe('bg-error/10 text-error');
    expect(levelClass('critical')).toBe('bg-error/10 text-error');
    expect(levelClass('high')).toBe('bg-warning/20 text-warning');
    expect(levelClass('warn')).toBe('bg-warning/10 text-warning');
    expect(levelClass('ok')).toBe('');
  });

  it('levelText', () => {
    expect(levelText('never', null)).toBe('не платив');
    expect(levelText('high', 25)).toBe('25 дн. тому');
  });

  it('дати показуються як є, без зсуву часового поясу', () => {
    expect(wallDate('2026-12-27T23:30:00.000Z')).toBe('27.12.2026');
    expect(wallDateTime('2026-12-27T13:06:00.000Z')).toContain('13:06');
    expect(wallDate(null)).toBe('—');
  });

  it('levelTone для п’яти рівнів', () => {
    expect(levelTone('never')).toBe('text-[#FF8A8A]');
    expect(levelTone('critical')).toBe('text-[#FF8A8A]');
    expect(levelTone('high')).toBe('text-[#FBBF24]');
    expect(levelTone('warn')).toBe('text-[#FDE68A]');
    expect(levelTone('ok')).toBe('text-[#A6A6AE]');
  });

  it('groupByDay групує по даті й зберігає порядок', () => {
    const rows = [
      { at: '2026-12-28T10:00:00.000Z', n: 1 },
      { at: '2026-12-28T08:00:00.000Z', n: 2 },
      { at: '2026-12-27T13:06:00.000Z', n: 3 },
    ];
    const g = groupByDay(rows);
    expect(g.map((x) => x.day)).toEqual(['2026-12-28', '2026-12-27']);
    expect(g[0]!.rows.map((r) => r.n)).toEqual([1, 2]);
    expect(groupByDay([])).toEqual([]);
  });

  it('dialHref', () => {
    expect(dialHref('+38 (050) 111-22-33')).toBe('tel:+380501112233');
    expect(dialHref('050 111 22 33')).toBe('tel:0501112233');
    expect(dialHref('12')).toBeNull();
    expect(dialHref('')).toBeNull();
  });

  it('списки сортувань і фільтрів', () => {
    expect(DEBT_SORTS[0]!.value).toBe('debt');
    expect(DEBT_SORTS.map((s) => s.defaultOrder)).toEqual(['desc', 'asc', 'desc', 'asc']);
    expect(DEBT_FILTERS.map((f) => f.value)).toEqual(['all', 'd10', 'd20', 'd30', 'never']);
  });

  it('nextPage: наступна сторінка або undefined', () => {
    expect(nextPage(25, 60, 1)).toBe(2);
    expect(nextPage(50, 60, 2)).toBe(3);
    expect(nextPage(60, 60, 3)).toBeUndefined();
    expect(nextPage(0, 0, 1)).toBeUndefined();
  });

  it('kindTone для видів операцій', () => {
    expect(kindTone('purchase')).toBe('text-[#FF8A8A]');
    expect(kindTone('payment')).toBe('text-[#4ADE80]');
    expect(kindTone('return')).toBe('text-[#4ADE80]');
    expect(kindTone('supplier')).toBe('text-[#A6A6AE]');
    expect(kindTone('other')).toBe('text-[#A6A6AE]');
  });
});
