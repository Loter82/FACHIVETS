/** Робочі години магазину за київським часом: з 8:00 до 20:00. */
const WORK_START_HOUR = 8;
const WORK_END_HOUR = 20;

const kyivHour = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Kyiv',
  hour: '2-digit',
  hourCycle: 'h23',
});

export function isWorkingHour(nowMs: number): boolean {
  const hour = Number(kyivHour.format(new Date(nowMs)));
  return hour >= WORK_START_HOUR && hour < WORK_END_HOUR;
}

export type SyncKind = 'full' | 'quick' | 'none';

/**
 * Що запускати на цьому такті:
 *  - full  — усі довідники + документи + залишки, за інтервалом з налаштувань джерела;
 *  - quick — лише документи й залишки, щохвилини в робочі години;
 *  - none  — зараз нічого.
 */
export function planSync(args: {
  now: number;
  lastFullAt: number;
  lastQuickAt: number;
  fullIntervalMs: number;
  quickIntervalMs: number;
}): SyncKind {
  const { now, lastFullAt, lastQuickAt, fullIntervalMs, quickIntervalMs } = args;
  if (now - lastFullAt >= fullIntervalMs) return 'full';
  if (isWorkingHour(now) && now - lastQuickAt >= quickIntervalMs) return 'quick';
  return 'none';
}
