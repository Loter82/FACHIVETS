/**
 * Stock (залишки товарів) — DTO для UI.
 * Кожен товар має кілька рядків залишку (1 на склад).
 * Аналітика будується з MirrorStoreStock + MirrorGood (priceIn — собівартість, priceOut — ціна продажу).
 */

export type StockSort =
  | 'name'
  | 'qtty'
  | 'valueCost'
  | 'valueSale'
  | 'margin'
  | 'lastSaleAt';

export interface StockListQuery {
  sourceId?: string;
  search?: string;
  groupId?: number;
  storeId?: number;
  /** Фільтри по залишку: 'in' = qtty > 0, 'out' = qtty <= 0, 'negative' = qtty < 0. */
  presence?: 'all' | 'in' | 'out' | 'negative';
  sort?: StockSort;
  order?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export interface StockSummaryQuery {
  sourceId?: string;
}

export interface StockStoreRowDto {
  storeId: number;
  storeName: string | null;
  qtty: number;
}

export interface StockItemDto {
  goodId: number;
  goodCode: string | null;
  goodName: string;
  groupId: number | null;
  groupName: string | null;
  unit: string | null;
  priceIn: number;
  priceOut: number;
  totalQtty: number;
  valueCost: number;
  valueSale: number;
  marginAmount: number;
  marginPct: number;
  lastSaleAt: string | null;
  stores: StockStoreRowDto[];
}

export interface StockListResponse {
  rows: StockItemDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface StockSummaryDto {
  totalSkus: number;
  positiveSkus: number;
  zeroSkus: number;
  negativeSkus: number;
  totalQtty: number;
  totalValueCost: number;
  totalValueSale: number;
  potentialMarginAmount: number;
  potentialMarginPct: number;
  stores: Array<{
    storeId: number;
    storeName: string | null;
    skuCount: number;
    totalQtty: number;
    valueCost: number;
    valueSale: number;
  }>;
}

export interface StockGroupRowDto {
  groupId: number | null;
  groupName: string | null;
  skuCount: number;
  totalQtty: number;
  valueCost: number;
  valueSale: number;
  marginAmount: number;
  marginPct: number;
}

export interface StockGroupsResponse {
  rows: StockGroupRowDto[];
}

export interface StockAnalyticsQuery {
  sourceId?: string;
  /** Скільки днів дивимось «спалене з продажів» для визначення мертвого стоку / дефіциту. */
  windowDays?: number;
  limit?: number;
}

export interface StockTopValueRowDto {
  goodId: number;
  goodName: string;
  groupName: string | null;
  totalQtty: number;
  valueCost: number;
  valueSale: number;
}

export interface StockDeadRowDto {
  goodId: number;
  goodName: string;
  groupName: string | null;
  totalQtty: number;
  valueCost: number;
  lastSaleAt: string | null;
  daysSinceSale: number | null;
}

export interface StockShortageRowDto {
  goodId: number;
  goodName: string;
  groupName: string | null;
  totalQtty: number;
  qttySoldWindow: number;
  avgDailySales: number;
  daysOfStock: number | null;
  lastSaleAt: string | null;
}

export interface StockAnalyticsResponse {
  windowDays: number;
  topByValue: StockTopValueRowDto[];
  deadStock: StockDeadRowDto[];
  shortage: StockShortageRowDto[];
}

// ---------------------------------------------------------------------------
// Картка товару
// ---------------------------------------------------------------------------

export type StockCardPeriod = '90d' | 'year' | 'all';

/** Достатньо для шапки вікна перегляду документа. */
export interface StockCardDocRef {
  id: string;
  docNum: string | null;
  docTypeLabel: string;
  dateTime: string;
  docSum: number;
  storeName: string | null;
  description: string | null;
}

export interface StockCardSaleDto {
  doc: StockCardDocRef;
  isReturn: boolean;
  /** null → роздріб (покупця немає в базі клієнтів). */
  customerId: string | null;
  customerName: string;
  /** Для повернень qtty і sum від'ємні. */
  qtty: number;
  price: number;
  sum: number;
}

export interface StockCardArrivalDto {
  doc: StockCardDocRef;
  /** Повернення постачальнику. */
  isReturn: boolean;
  supplierName: string;
  /** Для повернень qtty і sum від'ємні. */
  qtty: number;
  price: number;
  sum: number;
}

export interface StockCardBuyerDto {
  customerId: string | null;
  customerName: string;
  purchases: number;
  qtty: number;
  sum: number;
  lastPurchaseAt: string | null;
}

export interface StockCardSummaryDto {
  soldQtty: number;
  revenue: number;
  margin: number;
  buyersCount: number;
  /** Повернення — додатні числа. */
  returnsQtty: number;
  returnsSum: number;
  /** Маржа за середньозваженою собівартістю; null — ще не пораховано. */
  marginAvg: number | null;
  /** Частка проданої кількості, де собівартість є оцінкою, %. */
  estimatedPct: number;
}

export interface StockCardMonthDto {
  /** YYYY-MM */
  month: string;
  qtty: number;
  revenue: number;
}

export interface StockGoodCardDto {
  good: {
    goodId: number;
    name: string;
    code: string | null;
    groupName: string | null;
    unit: string | null;
    priceOut: number;
    totalQtty: number;
    daysLeft: number | null;
  };
  period: StockCardPeriod;
  summary: StockCardSummaryDto;
  monthly: StockCardMonthDto[];
  buyers: StockCardBuyerDto[];
  sales: StockCardSaleDto[];
  arrivals: StockCardArrivalDto[];
  arrivalsSummary: {
    /** Надійшло мінус повернуто постачальнику. */
    qtty: number;
    sum: number;
    /** Середня закупівельна ціна приходів; null — приходів із сумою немає. */
    avgPrice: number | null;
  };
}
