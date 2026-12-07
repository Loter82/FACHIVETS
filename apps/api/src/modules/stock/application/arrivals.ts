import type {
  StockCardArrivalDto,
  StockCardDocRef,
  StockCardPeriod,
  StockGoodCardDto,
} from '@unipro-crm/shared-types';
import { PERIOD_DAYS } from './good-card';

/** Один прихідний документ (або повернення постачальнику) × цей товар. */
export interface ArrivalLine {
  doc: StockCardDocRef;
  dateTime: Date;
  isReturn: boolean;
  supplierName: string | null;
  qtty: number;
  sum: number;
}

const DAY_MS = 86_400_000;

export function buildArrivals(
  lines: ArrivalLine[],
  period: StockCardPeriod,
  now: Date,
): Pick<StockGoodCardDto, 'arrivals' | 'arrivalsSummary'> {
  const days = PERIOD_DAYS[period];
  const from = days === null ? -Infinity : now.getTime() - days * DAY_MS;

  const arrivals: StockCardArrivalDto[] = lines
    .filter((l) => l.dateTime.getTime() >= from)
    .sort((a, b) => b.dateTime.getTime() - a.dateTime.getTime())
    .map((l) => {
      const sign = l.isReturn ? -1 : 1;
      return {
        doc: l.doc,
        isReturn: l.isReturn,
        supplierName: l.supplierName ?? '—',
        qtty: sign * Math.abs(l.qtty),
        price: l.qtty === 0 ? 0 : Math.abs(l.sum / l.qtty),
        sum: l.sum === 0 ? 0 : sign * Math.abs(l.sum),
      };
    });

  // Середня ціна — лише за приходами з сумою: повернення й нульові суми її спотворюють.
  const priced = arrivals.filter((a) => !a.isReturn && a.sum > 0);
  const pricedQtty = priced.reduce((acc, a) => acc + a.qtty, 0);

  return {
    arrivals,
    arrivalsSummary: {
      qtty: arrivals.reduce((acc, a) => acc + a.qtty, 0),
      sum: arrivals.reduce((acc, a) => acc + a.sum, 0),
      avgPrice: pricedQtty > 0 ? priced.reduce((acc, a) => acc + a.sum, 0) / pricedQtty : null,
    },
  };
}
