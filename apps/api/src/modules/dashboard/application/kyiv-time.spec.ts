import { kyivWallClockNow } from './kyiv-time';

describe('kyivWallClockNow', () => {
  it('взимку додає 2 години (EET)', () => {
    const r = kyivWallClockNow(Date.UTC(2026, 11, 28, 8, 40, 0));
    expect(r.toISOString()).toBe('2026-12-28T10:40:00.000Z');
  });

  it('влітку додає 3 години (EEST)', () => {
    const r = kyivWallClockNow(Date.UTC(2026, 6, 1, 8, 40, 0));
    expect(r.toISOString()).toBe('2026-07-01T11:40:00.000Z');
  });

  it('після 22:00 UTC київська дата вже наступна', () => {
    const r = kyivWallClockNow(Date.UTC(2026, 11, 27, 22, 30, 0));
    expect(r.toISOString()).toBe('2026-12-28T00:30:00.000Z');
  });
});
