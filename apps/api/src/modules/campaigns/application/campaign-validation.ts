/** Позиція рекламного поста: товар з CRM і (необов'язково) ціни для реклами. */
export interface CampaignItem {
  dataSourceId: string;
  goodExternalId: number;
  name: string;
  oldPrice?: number;
  newPrice?: number;
}

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const MAX_ITEMS = 30;
const MAX_NAME = 200;
const MAX_URL = 2000;

/** Тип зображення за сигнатурою байтів: заявленому розширенню/типу не віримо. */
export function detectImageMime(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

/** Лише абсолютні http(s)-посилання: без javascript:, data:, tg:// тощо. */
export function isHttpUrl(s: string): boolean {
  if (!s || s.length > MAX_URL) return false;
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

const price = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;

/** Приводить довільний вхід до безпечного списку позицій (≤ 30, назви ≤ 200, ціни ≥ 0). */
export function sanitizeItems(raw: unknown): CampaignItem[] {
  if (!Array.isArray(raw)) return [];
  const out: CampaignItem[] = [];
  for (const r of raw) {
    if (out.length >= MAX_ITEMS) break;
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const name = typeof o.name === 'string' ? o.name.trim().slice(0, MAX_NAME) : '';
    const dataSourceId = typeof o.dataSourceId === 'string' ? o.dataSourceId.trim() : '';
    const id = o.goodExternalId;
    if (!name || !dataSourceId || typeof id !== 'number' || !Number.isInteger(id)) continue;
    const item: CampaignItem = { dataSourceId, goodExternalId: id, name };
    const oldPrice = price(o.oldPrice);
    const newPrice = price(o.newPrice);
    if (oldPrice !== undefined) item.oldPrice = oldPrice;
    if (newPrice !== undefined) item.newPrice = newPrice;
    out.push(item);
  }
  return out;
}
