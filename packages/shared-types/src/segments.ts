export type SegmentKey = 'new' | 'active' | 'cooling' | 'sleeping' | 'lost';
export type ValueTier = 'A' | 'B' | 'C';

export interface SegmentCustomerDto {
  id: string;
  name: string;
  ordersCount: number;
  revenue: number;
  profit: number;
  firstSaleAt: string | null;
  lastSaleAt: string | null;
  daysSince: number;
  segment: SegmentKey;
  tier: ValueTier;
}

export interface SegmentSummaryDto {
  key: SegmentKey;
  label: string;
  hint: string;
  count: number;
  revenue: number;
  /** Кількість по цінності: A/B/C. */
  tiers: Record<ValueTier, number>;
}

export interface SegmentsQuery {
  segment?: SegmentKey;
  tier?: ValueTier;
  search?: string;
  page?: number;
  pageSize?: number;
  sourceId?: string;
}

export interface SegmentsResponse {
  summary: SegmentSummaryDto[];
  items: SegmentCustomerDto[];
  total: number;
  page: number;
  pageSize: number;
}
