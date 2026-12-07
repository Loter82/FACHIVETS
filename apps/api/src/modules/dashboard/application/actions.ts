/** Правила «Актуального на сьогодні»: docs/superpowers/specs/2026-12-07-mobile-dashboard-design.md */

const DAY_MS = 86_400_000;

const PACE_DAYS = 90;
const MIN_PACE_DAYS = 14;
const MIN_SALE_DAYS = 3;
const REORDER_DAYS = 14;

const MIN_RISE = 0.03;
const RISE_WINDOW_DAYS = 30;
const PRICE_BEFORE_DAYS = 30;
const SAME_PRICE = 1.01;

const MIN_PURCHASE_DAYS = 4;
const MIN_SILENCE_DAYS = 21;
const MAX_SILENCE_DAYS = 180;

const dayKey = (d: Date): string => d.toISOString().slice(0, 10);
const daysBetween = (from: Date, to: Date): number =>
  Math.round((Date.parse(dayKey(to)) - Date.parse(dayKey(from))) / DAY_MS);

export interface GoodPace {
  goodId: number;
  stock: number;
  /** Продано мінус повернуто за 90 днів. */
  sold90: number;
  saleDays90: number;
  profit90: number;
  /** null — приходів не було ніколи (послуга). */
  firstArrivalAt: Date | null;
}

export interface Reorder {
  goodId: number;
  stock: number;
  perDay: number;
  daysLeft: number;
}

export function buildReorder(goods: GoodPace[], now: Date): Reorder[] {
  const found: Array<Reorder & { profitPerDay: number }> = [];
  for (const g of goods) {
    if (!g.firstArrivalAt || g.saleDays90 < MIN_SALE_DAYS || g.sold90 <= 0) continue;
    const window = Math.min(
      PACE_DAYS,
      Math.max(MIN_PACE_DAYS, daysBetween(g.firstArrivalAt, now)),
    );
    const perDay = g.sold90 / window;
    const left = Math.max(0, g.stock) / perDay;
    if (left > REORDER_DAYS) continue;
    found.push({
      goodId: g.goodId,
      stock: g.stock,
      perDay,
      daysLeft: Math.floor(left),
      profitPerDay: g.profit90 / window,
    });
  }
  return found
    .sort((a, b) => b.profitPerDay - a.profitPerDay)
    .map(({ profitPerDay: _, ...r }) => r);
}

export interface TradeLine {
  goodId: number;
  at: Date;
  qtty: number;
  sum: number;
}

export interface Rise {
  goodId: number;
  buyPrev: number;
  buyLast: number;
  arrivedAt: Date;
}

/** Товари, чий останній прихід помітно дорожчий за попередній. */
export function findRises(arrivals: TradeLine[], now: Date): Rise[] {
  const goods = new Map<number, Map<string, { at: Date; qtty: number; sum: number }>>();
  for (const a of arrivals) {
    if (a.qtty <= 0 || a.sum <= 0) continue;
    let days = goods.get(a.goodId);
    if (!days) goods.set(a.goodId, (days = new Map()));
    const day = days.get(dayKey(a.at));
    if (!day) days.set(dayKey(a.at), { at: a.at, qtty: a.qtty, sum: a.sum });
    else {
      day.qtty += a.qtty;
      day.sum += a.sum;
      if (a.at < day.at) day.at = a.at;
    }
  }

  const rises: Rise[] = [];
  for (const [goodId, days] of goods) {
    const [last, prev] = [...days.values()].sort((a, b) => b.at.getTime() - a.at.getTime());
    if (!last || !prev || daysBetween(last.at, now) > RISE_WINDOW_DAYS) continue;
    const buyLast = last.sum / last.qtty;
    const buyPrev = prev.sum / prev.qtty;
    // Допуск, щоб рівно 3% не загубились у дробах.
    if (buyLast / buyPrev - 1 < MIN_RISE - 1e-9) continue;
    rises.push({ goodId, buyPrev, buyLast, arrivedAt: last.at });
  }
  return rises;
}

export interface PriceRise extends Rise {
  risePct: number;
  salePrice: number;
  marginBefore: number;
  marginAfter: number;
}

const priceOf = (lines: TradeLine[]): number | null => {
  const qtty = lines.reduce((acc, l) => acc + l.qtty, 0);
  return qtty > 0 ? lines.reduce((acc, l) => acc + l.sum, 0) / qtty : null;
};

const round1 = (v: number): number => Math.round(v * 10) / 10;

/** З подорожчалих лишає ті, де ціна продажу не зросла. */
export function buildPriceRises(
  rises: Rise[],
  sales: TradeLine[],
  listPrices: Map<number, number>,
  now: Date,
): PriceRise[] {
  const byGood = new Map<number, TradeLine[]>();
  for (const s of sales) {
    const lines = byGood.get(s.goodId);
    if (lines) lines.push(s);
    else byGood.set(s.goodId, [s]);
  }

  const found: Array<PriceRise & { loss: number }> = [];
  for (const r of rises) {
    const lines = byGood.get(r.goodId) ?? [];
    const from = r.arrivedAt.getTime() - PRICE_BEFORE_DAYS * DAY_MS;
    const before = priceOf(lines.filter((l) => l.at.getTime() >= from && l.at < r.arrivedAt));
    if (before === null || before <= 0) continue;
    const salePrice =
      priceOf(lines.filter((l) => l.at >= r.arrivedAt)) ?? listPrices.get(r.goodId) ?? 0;
    if (salePrice <= 0 || salePrice > before * SAME_PRICE) continue;

    const qtty30 = lines
      .filter((l) => l.at.getTime() >= now.getTime() - 30 * DAY_MS)
      .reduce((acc, l) => acc + l.qtty, 0);
    found.push({
      ...r,
      risePct: round1((r.buyLast / r.buyPrev - 1) * 100),
      salePrice,
      marginBefore: round1(((before - r.buyPrev) / before) * 100),
      marginAfter: round1(((salePrice - r.buyLast) / salePrice) * 100),
      loss: (before - r.buyPrev - (salePrice - r.buyLast)) * qtty30,
    });
  }
  return found.sort((a, b) => b.loss - a.loss).map(({ loss: _, ...r }) => r);
}

export interface Buyer {
  partnerId: number;
  /** Дні з покупками за останній рік. */
  days: Date[];
  revenue: number;
}

export interface LostBuyer {
  partnerId: number;
  usualDays: number;
  daysSince: number;
  revenue: number;
}

export function buildLostCustomers(buyers: Buyer[], now: Date): LostBuyer[] {
  const found: LostBuyer[] = [];
  for (const b of buyers) {
    if (b.days.length < MIN_PURCHASE_DAYS) continue;
    const days = [...b.days].sort((x, y) => x.getTime() - y.getTime());
    const gaps = days
      .slice(1)
      .map((d, i) => daysBetween(days[i]!, d))
      .sort((x, y) => x - y);
    const mid = Math.floor(gaps.length / 2);
    const usual = gaps.length % 2 ? gaps[mid]! : (gaps[mid - 1]! + gaps[mid]!) / 2;
    const daysSince = daysBetween(days[days.length - 1]!, now);
    if (daysSince < Math.max(MIN_SILENCE_DAYS, 2 * usual) || daysSince > MAX_SILENCE_DAYS) continue;
    found.push({
      partnerId: b.partnerId,
      usualDays: Math.round(usual),
      daysSince,
      revenue: b.revenue,
    });
  }
  return found.sort((a, b) => b.revenue - a.revenue);
}
