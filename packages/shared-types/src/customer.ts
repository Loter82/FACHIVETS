/// Запис у списку клієнтів (агрегат поверх mirror_partners + mirror_documents).
export interface CustomerListItemDto {
  id: string;
  externalId: number;
  code: string | null;
  displayName: string;
  cardNumber: string | null;
  groupId: number | null;
  groupName: string | null;
  phones: string[];
  ordersCount: number;
  salesSum: number;
  returnsSum: number;
  netRevenue: number;
  avgOrderValue: number;
  cogs: number;
  grossProfit: number;
  marginPct: number | null;
  firstPurchaseAt: string | null;
  lastPurchaseAt: string | null;
}

export interface CustomerListResponse {
  items: CustomerListItemDto[];
  total: number;
  page: number;
  pageSize: number;
}

export type CustomerSort =
  | 'name'
  | 'lastPurchase'
  | 'revenue'
  | 'profit'
  | 'ordersCount'
  | 'firstPurchase';

export interface CustomerListQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  groupId?: number;
  hasPurchases?: boolean;
  sort?: CustomerSort;
  order?: 'asc' | 'desc';
  /// Фільтрує агрегати (виторг/прибуток/чеки) за датою документа. Формат ISO (YYYY-MM-DD).
  from?: string;
  to?: string;
}

/// Динаміка продажів клієнта по місяцях.
export interface CustomerMonthlyMetricDto {
  month: string; // ISO першого дня місяця
  ordersCount: number;
  salesSum: number;
  returnsSum: number;
  netRevenue: number;
  cogs: number;
  grossProfit: number;
  marginPct: number | null;
  avgOrderValue: number;
}

export interface CustomerMonthlyResponse {
  from: string;
  to: string;
  months: CustomerMonthlyMetricDto[];
}

export interface CustomerMonthlyQuery {
  from?: string;
  to?: string;
  months?: number;
  sourceId?: string;
}

export interface CustomerProfileDto {
  id: string;
  externalId: number;
  code: string | null;
  displayName: string;
  namePrint: string | null;
  cardNumber: string | null;
  groupId: number | null;
  groupName: string | null;
  phones: string[];
  addresses: string[];
  dates: string[];
  edrpou: string | null;
  inn: string | null;
  description: string | null;
  state: number | null;
  syncedAt: string;
  stats: CustomerStatsDto;
}

export interface CustomerStatsDto {
  ordersCount: number;
  salesSum: number;
  returnsSum: number;
  netRevenue: number;
  avgOrderValue: number;
  cogs: number;
  grossProfit: number;
  marginPct: number | null;
  firstPurchaseAt: string | null;
  lastPurchaseAt: string | null;
  daysSinceLastPurchase: number | null;
  uniqueStores: number;
}

export interface CustomerOrderDto {
  id: string;
  externalId: string;
  docNum: string | null;
  docType: number;
  docTypeLabel: string;
  dateTime: string;
  docSum: number;
  storeId: number | null;
  storeName: string | null;
  itemsCount: number;
  description: string | null;
}

export interface CustomerOrdersResponse {
  items: CustomerOrderDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CustomerOrderItemDto {
  id: string;
  externalId: string;
  goodId: string;
  goodName: string | null;
  goodCode: string | null;
  qtty: number;
  priceOut: number;
  discount: number;
  sum: number;
}

export interface CustomerOrderDetailsDto {
  order: CustomerOrderDto;
  items: CustomerOrderItemDto[];
}

/** Давність останнього надходження від боржника. */
export type DebtLevel = 'never' | 'ok' | 'warn' | 'high' | 'critical';

/** Вид рядка журналу розрахунків клієнта. */
export type LedgerKind = 'purchase' | 'payment' | 'return' | 'supplier' | 'other';

export type DebtSort = 'debt' | 'lastPayment' | 'lastPurchase' | 'name';

export type DebtFilter = 'all' | 'd10' | 'd20' | 'd30' | 'never';

export interface DebtListQuery {
  sourceId?: string;
  search?: string;
  sort?: DebtSort;
  order?: 'asc' | 'desc';
  filter?: DebtFilter;
  page?: number;
  pageSize?: number;
}

export interface DebtListItemDto {
  partnerId: number;
  name: string;
  phones: string[];
  /** Додатне число: скільки клієнт винен. */
  debt: number;
  lastPaymentAt: string | null;
  lastPaymentSum: number | null;
  daysSincePayment: number | null;
  level: DebtLevel;
  lastPurchaseAt: string | null;
}

export interface DebtListResponse {
  /** false, поки журнал розрахунків ще завантажується: сум не показуємо. */
  ready: boolean;
  items: DebtListItemDto[];
  total: number;
  totalDebt: number;
  /** Коли востаннє перераховувались баланси (ISO), null якщо даних немає. */
  dataAsOf: string | null;
}

export interface DebtSummaryDto {
  ready: boolean;
  debtors: number;
  totalDebt: number;
  /** Боржники, що не платили 30+ днів або ніколи. */
  overdue30: number;
  dataAsOf: string | null;
}

export interface DebtLedgerRowDto {
  id: string;
  at: string;
  kind: LedgerKind;
  label: string;
  docNum: string | null;
  amount: number;
  /** Сальдо після цього рядка в знаку Unipro: мінус = клієнт винен. */
  balanceAfter: number;
}

export interface DebtDetailQuery {
  sourceId?: string;
  page?: number;
  pageSize?: number;
}

export interface DebtDetailDto {
  ready: boolean;
  partnerId: number;
  name: string;
  phones: string[];
  debt: number;
  totalPurchased: number;
  totalPaid: number;
  totalReturned: number;
  lastPaymentAt: string | null;
  daysSincePayment: number | null;
  level: DebtLevel;
  rows: DebtLedgerRowDto[];
  total: number;
}
