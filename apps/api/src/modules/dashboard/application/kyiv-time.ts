const kyivParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Kyiv',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/**
 * Київський «настінний» час, записаний як UTC. Саме так Unipro зберігає
 * mirror_documents.dateTime, тож межі періодів дашборда треба рахувати в ньому.
 */
export function kyivWallClockNow(nowMs: number = Date.now()): Date {
  const p: Record<string, number> = {};
  for (const part of kyivParts.formatToParts(new Date(nowMs))) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  const n = (k: string) => p[k] ?? 0;
  return new Date(Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')));
}
