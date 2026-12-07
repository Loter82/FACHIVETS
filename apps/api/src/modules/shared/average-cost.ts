/**
 * Ковзна середньозважена собівартість одного товару (спільна для всіх складів).
 * Середню змінює лише прихід; продажі та повернення отримують ту, що діяла на
 * дату документа.
 */

export type MoveKind = 'ARRIVAL' | 'SALE' | 'CUSTOMER_RETURN' | 'OUT';

export interface StockMove {
  itemId: bigint;
  docId: bigint;
  dateTime: Date;
  kind: MoveKind;
  qtty: number;
  sum: number;
}

export interface CostedLine {
  itemId: bigint;
  docId: bigint;
  qtty: number;
  cogs: number;
  /** Середньої на дату ще не було: узято перший прихід або довідник. */
  estimated: boolean;
}

/** При однаковому часі спершу те, що поповнює залишок. */
const ORDER: Record<MoveKind, number> = { ARRIVAL: 0, CUSTOMER_RETURN: 0, SALE: 1, OUT: 1 };

const compare = (a: StockMove, b: StockMove): number =>
  a.dateTime.getTime() - b.dateTime.getTime() ||
  ORDER[a.kind] - ORDER[b.kind] ||
  (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0);

/** Повертає рядки лише для SALE та CUSTOMER_RETURN; qtty і cogs повернень додатні. */
export function averageCost(moves: StockMove[], fallbackPrice: number): CostedLine[] {
  const sorted = [...moves].sort(compare);
  const firstArrival = sorted.find((m) => m.kind === 'ARRIVAL' && m.sum !== 0 && m.qtty !== 0);
  const estimate = firstArrival
    ? Math.abs(firstArrival.sum / firstArrival.qtty)
    : fallbackPrice;

  let stock = 0;
  let average: number | null = null;
  const lines: CostedLine[] = [];

  for (const m of sorted) {
    const qtty = m.kind === 'SALE' ? m.qtty : Math.abs(m.qtty);

    if (m.kind === 'ARRIVAL') {
      const sum = Math.abs(m.sum);
      // Прихід без суми лише поповнює залишок.
      if (sum > 0 && qtty > 0) {
        average =
          average === null || stock <= 0
            ? sum / qtty
            : (stock * average + sum) / (stock + qtty);
      }
      stock += qtty;
      continue;
    }

    stock += m.kind === 'CUSTOMER_RETURN' ? qtty : -qtty;
    if (m.kind === 'OUT') continue;

    lines.push({
      itemId: m.itemId,
      docId: m.docId,
      qtty,
      cogs: qtty * (average ?? estimate),
      estimated: average === null,
    });
  }
  return lines;
}
