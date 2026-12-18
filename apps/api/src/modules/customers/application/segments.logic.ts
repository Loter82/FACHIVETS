import type { SegmentKey, ValueTier } from '@unipro-crm/shared-types';

const DAY_MS = 86_400_000;

/** Межі давності останньої покупки, у днях (включно). */
export const NEW_DAYS = 30;
export const ACTIVE_DAYS = 30;
export const COOLING_DAYS = 90;
export const SLEEPING_DAYS = 365;

/** Частки клієнтів за виторгом: верхні 20% — A, до 50% — B, решта — C. */
const TIER_A_SHARE = 0.2;
const TIER_AB_SHARE = 0.5;

/** Збірні покупці (роздріб без картки) не є клієнтом, якого можна «повернути». */
const GENERIC_BUYERS = new Set(['покупець основний', 'база']); // «База» — внутрішнє споживання власника

export function isGenericBuyer(name: string | null | undefined): boolean {
  return GENERIC_BUYERS.has((name ?? '').trim().toLowerCase());
}

export interface SegmentInput {
  id: string;
  name: string;
  ordersCount: number;
  revenue: number;
  cogs: number;
  firstSaleAt: Date | null;
  lastSaleAt: Date | null;
}

export interface ClassifiedCustomer extends SegmentInput {
  segment: SegmentKey;
  tier: ValueTier;
  daysSince: number;
}

function segmentOf(firstSaleAt: Date, daysSince: number, now: number): SegmentKey {
  const sinceFirst = Math.floor((now - firstSaleAt.getTime()) / DAY_MS);
  if (sinceFirst <= NEW_DAYS) return 'new';
  if (daysSince <= ACTIVE_DAYS) return 'active';
  if (daysSince <= COOLING_DAYS) return 'cooling';
  if (daysSince <= SLEEPING_DAYS) return 'sleeping';
  return 'lost';
}

/** Відкидає збірних покупців і тих, хто нічого не купував, і розкладає решту по сегментах. */
export function classifyCustomers(rows: SegmentInput[], now: number): ClassifiedCustomer[] {
  const eligible = rows.filter(
    (r) => !isGenericBuyer(r.name) && r.lastSaleAt !== null && r.firstSaleAt !== null,
  );

  const byRevenue = [...eligible].sort((a, b) => b.revenue - a.revenue);
  const aCount = Math.ceil(eligible.length * TIER_A_SHARE);
  const abCount = Math.ceil(eligible.length * TIER_AB_SHARE);
  const tierById = new Map<string, ValueTier>();
  byRevenue.forEach((r, i) => {
    const tier: ValueTier = r.revenue <= 0 ? 'C' : i < aCount ? 'A' : i < abCount ? 'B' : 'C';
    tierById.set(r.id, tier);
  });

  return eligible.map((r) => {
    const daysSince = Math.max(0, Math.floor((now - r.lastSaleAt!.getTime()) / DAY_MS));
    return {
      ...r,
      daysSince,
      segment: segmentOf(r.firstSaleAt!, daysSince, now),
      tier: tierById.get(r.id) ?? 'C',
    };
  });
}
