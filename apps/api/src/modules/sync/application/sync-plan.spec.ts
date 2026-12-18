import { isWorkingHour, planSync } from './sync-plan';

const MIN = 60_000;
// 2026-12-18 10:00 за Києвом (UTC+2 узимку) = 08:00 UTC.
const WORK = new Date('2026-12-18T08:00:00Z').getTime();
// 23:00 за Києвом.
const NIGHT = new Date('2026-12-18T21:00:00Z').getTime();

describe('isWorkingHour (Київ, 8:00–20:00)', () => {
  it('день — так, ніч — ні', () => {
    expect(isWorkingHour(WORK)).toBe(true);
    expect(isWorkingHour(NIGHT)).toBe(false);
  });

  it('межі: 8:00 вже робочий, 20:00 вже ні', () => {
    expect(isWorkingHour(new Date('2026-12-18T06:00:00Z').getTime())).toBe(true); // 8:00 Київ
    expect(isWorkingHour(new Date('2026-12-18T05:59:00Z').getTime())).toBe(false); // 7:59
    expect(isWorkingHour(new Date('2026-12-18T17:59:00Z').getTime())).toBe(true); // 19:59
    expect(isWorkingHour(new Date('2026-12-18T18:00:00Z').getTime())).toBe(false); // 20:00
  });

  it('влітку (UTC+3) теж рахує за київським часом', () => {
    expect(isWorkingHour(new Date('2026-07-01T05:00:00Z').getTime())).toBe(true); // 8:00
    expect(isWorkingHour(new Date('2026-07-01T04:59:00Z').getTime())).toBe(false);
  });
});

describe('planSync', () => {
  const base = { fullIntervalMs: 15 * MIN, quickIntervalMs: MIN };

  it('повний синк, коли минув його інтервал', () => {
    expect(planSync({ ...base, now: WORK, lastFullAt: WORK - 15 * MIN, lastQuickAt: WORK - 10 })).toBe(
      'full',
    );
  });

  it('вдень між повними — швидкий раз на хвилину', () => {
    expect(planSync({ ...base, now: WORK, lastFullAt: WORK - 3 * MIN, lastQuickAt: WORK - MIN })).toBe(
      'quick',
    );
  });

  it('швидкий ще не час — нічого', () => {
    expect(
      planSync({ ...base, now: WORK, lastFullAt: WORK - 3 * MIN, lastQuickAt: WORK - 30_000 }),
    ).toBe('none');
  });

  it('вночі швидких немає, лише повний за розкладом', () => {
    expect(planSync({ ...base, now: NIGHT, lastFullAt: NIGHT - 3 * MIN, lastQuickAt: 0 })).toBe('none');
    expect(planSync({ ...base, now: NIGHT, lastFullAt: NIGHT - 15 * MIN, lastQuickAt: 0 })).toBe(
      'full',
    );
  });

  it('після перезапуску (нічого не відомо) — повний', () => {
    expect(planSync({ ...base, now: WORK, lastFullAt: 0, lastQuickAt: 0 })).toBe('full');
  });
});
