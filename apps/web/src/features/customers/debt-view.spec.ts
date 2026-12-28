import { describe, expect, it } from 'vitest';
import { levelClass, levelText, wallDate, wallDateTime } from './debt-view';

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
});
