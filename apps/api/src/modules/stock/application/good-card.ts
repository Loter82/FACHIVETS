import type {
  StockCardBuyerDto,
  StockCardDocRef,
  StockCardMonthDto,
  StockCardPeriod,
  StockCardSaleDto,
  StockCardSummaryDto,
  StockGoodCardDto,
} from '@unipro-crm/shared-types';

/** Один документ × цей товар. */
export interface GoodLine {
  doc: StockCardDocRef;
  dateTime: Date;
  isReturn: boolean;
  customerId: string | null;
  customerName: string | null;
  qtty: number;
  sum: number;
  cogs: number;
  /** Собівартість за середньою; null — розрахунку для документа ще немає. */
  avgCogs: number | null;
  /** Скільки з qtty пораховано оцінкою. */
  estimatedQtty: number;
}

/** Без надходжень: їх додає buildArrivals. */
export type GoodCardData = Pick<StockGoodCardDto, 'summary' | 'monthly' | 'buyers' | 'sales'> & {
  daysLeft: number | null;
};

const DAY_MS = 86_400_000;
const RETAIL_NAME = 'Роздріб';
/** Загальний контрагент Unipro, на якого оформлюють продажі без імені. */
const WALK_IN_PARTNER = 'покупець основний';
export const PERIOD_DAYS: Record<StockCardPeriod, number | null> = { '90d': 90, year: 365, all: null };
/** Вікно для «вистачить на», незалежно від обраного періоду. */
const PACE_DAYS = 90;

const monthKey = (d: Date): string => d.toISOString().slice(0, 7);

export function buildGoodCard(
  lines: GoodLine[],
  totalQtty: number,
  period: StockCardPeriod,
  now: Date,
): GoodCardData {
  // Повернення віднімаємо незалежно від того, з яким знаком вони лежать у базі.
  const signed = lines
    .map((l) =>
      l.customerName?.trim().toLowerCase() === WALK_IN_PARTNER
        ? { ...l, customerId: null, customerName: null }
        : l,
    )
    .map((l) =>
      l.isReturn
        ? {
            ...l,
            qtty: -Math.abs(l.qtty),
            sum: -Math.abs(l.sum),
            cogs: -Math.abs(l.cogs),
            avgCogs: l.avgCogs === null ? null : -Math.abs(l.avgCogs),
          }
        : l,
    )
    .sort((a, b) => b.dateTime.getTime() - a.dateTime.getTime());

  const since = (days: number) => {
    const from = now.getTime() - days * DAY_MS;
    return signed.filter((l) => l.dateTime.getTime() >= from);
  };
  const days = PERIOD_DAYS[period];
  const inPeriod = days === null ? signed : since(days);

  const paceQtty = since(PACE_DAYS).reduce((acc, l) => acc + l.qtty, 0);
  const daysLeft =
    paceQtty > 0 ? Math.round(Math.max(0, totalQtty) / (paceQtty / PACE_DAYS)) : null;

  const summary: StockCardSummaryDto = {
    soldQtty: 0,
    revenue: 0,
    margin: 0,
    buyersCount: 0,
    returnsQtty: 0,
    returnsSum: 0,
    marginAvg: 0,
    estimatedPct: 0,
  };
  let salesQtty = 0;
  let estimatedQtty = 0;
  const buyers = new Map<string | null, StockCardBuyerDto>();
  const sales: StockCardSaleDto[] = [];

  for (const l of inPeriod) {
    summary.soldQtty += l.qtty;
    summary.revenue += l.sum;
    summary.margin += l.sum - l.cogs;
    // Одна непорахована лінія робить усю суму невідомою, а не завищеною.
    summary.marginAvg =
      summary.marginAvg === null || l.avgCogs === null
        ? null
        : summary.marginAvg + l.sum - l.avgCogs;
    if (!l.isReturn) {
      salesQtty += l.qtty;
      estimatedQtty += l.estimatedQtty;
    }
    if (l.isReturn) {
      summary.returnsQtty -= l.qtty;
      summary.returnsSum -= l.sum;
    }

    const customerName = l.customerId === null ? RETAIL_NAME : (l.customerName ?? RETAIL_NAME);
    let buyer = buyers.get(l.customerId);
    if (!buyer) {
      buyer = {
        customerId: l.customerId,
        customerName,
        purchases: 0,
        qtty: 0,
        sum: 0,
        lastPurchaseAt: null,
      };
      buyers.set(l.customerId, buyer);
    }
    buyer.qtty += l.qtty;
    buyer.sum += l.sum;
    if (!l.isReturn) {
      buyer.purchases += 1;
      // lines відсортовані від нових, тому перший продаж — останній за часом.
      buyer.lastPurchaseAt ??= l.dateTime.toISOString();
    }

    sales.push({
      doc: l.doc,
      isReturn: l.isReturn,
      customerId: l.customerId,
      customerName,
      qtty: l.qtty,
      price: l.qtty === 0 ? 0 : Math.abs(l.sum / l.qtty),
      sum: l.sum,
    });
  }

  // Вгору, щоб навіть крихітна частка оцінки не зникла з картки.
  summary.estimatedPct =
    salesQtty > 0 && estimatedQtty > 0
      ? Math.max(1, Math.round((estimatedQtty / salesQtty) * 100))
      : 0;
  summary.buyersCount = [...buyers.keys()].filter((id) => id !== null).length;

  return {
    summary,
    monthly: monthlySeries(inPeriod, days, now),
    buyers: [...buyers.values()].sort((a, b) => b.sum - a.sum),
    sales,
    daysLeft,
  };
}

/** Місяці (UTC) від початку періоду до поточного включно; порожні — з нулями. */
function monthlySeries(
  linesNewestFirst: GoodLine[],
  days: number | null,
  now: Date,
): StockCardMonthDto[] {
  const oldest = linesNewestFirst[linesNewestFirst.length - 1];
  const start = days === null ? oldest?.dateTime : new Date(now.getTime() - days * DAY_MS);
  if (!start) return [];

  const months = new Map<string, StockCardMonthDto>();
  const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  while (cursor.getTime() <= now.getTime()) {
    const month = monthKey(cursor);
    months.set(month, { month, qtty: 0, revenue: 0 });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  for (const l of linesNewestFirst) {
    const m = months.get(monthKey(l.dateTime));
    if (!m) continue;
    m.qtty += l.qtty;
    m.revenue += l.sum;
  }
  return [...months.values()];
}
