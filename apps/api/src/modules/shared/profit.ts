/**
 * Прибуток з урахуванням повернень. revenue — продажі без вирахувань,
 * returnsSum — сума повернень (додатна), netCogs — собівартість проданого
 * мінус собівартість повернутого.
 */
export function netProfit(
  revenue: number,
  returnsSum: number,
  netCogs: number,
): { grossProfit: number; marginPct: number | null } {
  const netRevenue = revenue - returnsSum;
  const grossProfit = netRevenue - netCogs;
  return { grossProfit, marginPct: netRevenue > 0 ? (grossProfit / netRevenue) * 100 : null };
}
