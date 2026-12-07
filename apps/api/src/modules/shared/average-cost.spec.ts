import { averageCost, type MoveKind, type StockMove } from './average-cost';

let id = 0n;
const mv = (day: string, kind: MoveKind, qtty: number, sum = 0): StockMove => ({
  itemId: ++id,
  docId: id,
  dateTime: new Date(`${day}T10:00:00Z`),
  kind,
  qtty,
  sum,
});
const cogs = (m: StockMove[], fallback = 0) =>
  averageCost(m, fallback).map((l) => [l.cogs, l.estimated]);

describe('averageCost', () => {
  it('середня змінюється лише приходом', () => {
    expect(
      cogs([
        mv('2026-01-01', 'ARRIVAL', 100, 16000),
        mv('2026-01-02', 'SALE', 10),
        mv('2026-01-03', 'ARRIVAL', 90, 16200), // (90×160 + 16200) / 180 = 170
        mv('2026-01-04', 'SALE', 10),
      ]),
    ).toEqual([
      [1600, false],
      [1700, false],
    ]);
  });

  it('мінусовий залишок перед приходом: середня = ціна приходу', () => {
    expect(
      cogs([
        mv('2026-01-01', 'ARRIVAL', 10, 1000),
        mv('2026-01-02', 'SALE', 15),
        mv('2026-01-03', 'ARRIVAL', 10, 2000),
        mv('2026-01-04', 'SALE', 1),
      ]),
    ).toEqual([
      [1500, false],
      [200, false],
    ]);
  });

  it('продаж до першого приходу — оцінка за першим приходом', () => {
    expect(cogs([mv('2026-01-01', 'SALE', 2), mv('2026-01-05', 'ARRIVAL', 10, 500)], 999)).toEqual([
      [100, true],
    ]);
  });

  it('без приходів — оцінка за довідником', () => {
    expect(cogs([mv('2026-01-01', 'SALE', 3)], 40)).toEqual([[120, true]]);
  });

  it('прихід із сумою 0 не чіпає середню', () => {
    expect(
      cogs([
        mv('2026-01-01', 'ARRIVAL', 10, 1000),
        mv('2026-01-02', 'ARRIVAL', 10, 0),
        mv('2026-01-03', 'SALE', 1),
      ]),
    ).toEqual([[100, false]]);
  });

  it('повернення й видаток рухають залишок за середньою', () => {
    const r = averageCost(
      [
        mv('2026-01-01', 'ARRIVAL', 10, 1000),
        mv('2026-01-02', 'SALE', 10),
        mv('2026-01-03', 'CUSTOMER_RETURN', -2), // знак у базі не важливий
        mv('2026-01-04', 'OUT', 1),
        mv('2026-01-05', 'ARRIVAL', 1, 300), // (1×100 + 300) / 2 = 200
        mv('2026-01-06', 'SALE', 1),
      ],
      0,
    );
    expect(r.map((l) => [l.qtty, l.cogs])).toEqual([
      [10, 1000],
      [2, 200],
      [1, 200],
    ]);
  });

  it('при однаковому часі прихід іде першим', () => {
    expect(cogs([mv('2026-01-01', 'SALE', 1), mv('2026-01-01', 'ARRIVAL', 5, 500)])).toEqual([
      [100, false],
    ]);
  });
});
