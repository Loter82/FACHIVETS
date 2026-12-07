import { buildArrivals, type ArrivalLine } from './arrivals';

const NOW = new Date('2026-12-07T12:00:00Z');

const line = (date: string, over: Partial<ArrivalLine> = {}): ArrivalLine => ({
  doc: {
    id: date,
    docNum: '1',
    docTypeLabel: 'Прихід',
    dateTime: `${date}T10:00:00.000Z`,
    docSum: 0,
    storeName: null,
    description: null,
  },
  dateTime: new Date(`${date}T10:00:00Z`),
  isReturn: false,
  supplierName: 'ТОВ Постач',
  qtty: 10,
  sum: 1000,
  ...over,
});

describe('buildArrivals', () => {
  it('новіші зверху, ціна = сума / кількість', () => {
    const r = buildArrivals([line('2026-11-01'), line('2026-12-01', { qtty: 4, sum: 600 })], 'year', NOW);
    expect(r.arrivals.map((a) => [a.doc.id, a.price])).toEqual([
      ['2026-12-01', 150],
      ['2026-11-01', 100],
    ]);
  });

  it('повернення постачальнику віднімається, але не змінює середню ціну', () => {
    const r = buildArrivals(
      [line('2026-12-01'), line('2026-12-02', { isReturn: true, qtty: 2, sum: 300 })],
      'year',
      NOW,
    );
    expect(r.arrivals[0]).toMatchObject({ qtty: -2, sum: -300, price: 150, isReturn: true });
    expect(r.arrivalsSummary).toEqual({ qtty: 8, sum: 700, avgPrice: 100 });
  });

  it('прихід із сумою 0 не занижує середню ціну', () => {
    const r = buildArrivals([line('2026-12-01'), line('2026-12-02', { sum: 0 })], 'year', NOW);
    expect(r.arrivalsSummary).toEqual({ qtty: 20, sum: 1000, avgPrice: 100 });
  });

  it('період відсікає старі; без надходжень середньої немає', () => {
    const r = buildArrivals([line('2026-01-01')], '90d', NOW);
    expect(r.arrivals).toEqual([]);
    expect(r.arrivalsSummary).toEqual({ qtty: 0, sum: 0, avgPrice: null });
  });

  it('без постачальника — прочерк, а не порожньо', () => {
    const r = buildArrivals([line('2026-12-01', { supplierName: null })], 'all', NOW);
    expect(r.arrivals[0]?.supplierName).toBe('—');
  });
});
