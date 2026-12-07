import { buildGoodCard, type GoodLine } from './good-card';

const NOW = new Date('2026-12-07T12:00:00Z');

const line = (day: string, o: Partial<GoodLine> = {}): GoodLine => ({
  doc: {
    id: day,
    docNum: '1',
    docTypeLabel: 'Чек',
    dateTime: `${day}T10:00:00.000Z`,
    docSum: 0,
    storeName: null,
    description: null,
  },
  dateTime: new Date(`${day}T10:00:00Z`),
  isReturn: false,
  customerId: 'c1',
  customerName: 'ТОВ Один',
  qtty: 1,
  sum: 100,
  cogs: 60,
  avgCogs: 60,
  estimatedQtty: 0,
  ...o,
});

describe('buildGoodCard', () => {
  it.each([1, -1])('віднімає повернення незалежно від знаку в базі (%i)', (s) => {
    const r = buildGoodCard(
      [
        line('2026-12-01', { qtty: 5, sum: 500, cogs: 300, avgCogs: 250 }),
        line('2026-12-02', { isReturn: true, qtty: 2 * s, sum: 200 * s, cogs: 120 * s, avgCogs: 100 * s }),
      ],
      10,
      'year',
      NOW,
    );
    expect(r.summary).toEqual({
      soldQtty: 3,
      revenue: 300,
      margin: 120,
      buyersCount: 1,
      returnsQtty: 2,
      returnsSum: 200,
      marginAvg: 150, // (500 − 250) − (200 − 100)
      estimatedPct: 0,
    });
    expect(r.buyers[0]).toMatchObject({ purchases: 1, qtty: 3, sum: 300 });
    expect(r.sales[0]).toMatchObject({ isReturn: true, qtty: -2, sum: -200, price: 100 });
  });

  it('товар без продажів', () => {
    const r = buildGoodCard([], 10, 'all', NOW);
    expect(r.summary).toEqual({
      soldQtty: 0,
      revenue: 0,
      margin: 0,
      buyersCount: 0,
      returnsQtty: 0,
      returnsSum: 0,
      marginAvg: 0,
      estimatedPct: 0,
    });
    expect([r.monthly, r.buyers, r.sales, r.daysLeft]).toEqual([[], [], [], null]);
  });

  it('роздріб — один рядок і не рахується як покупець', () => {
    const anon = { customerId: null, customerName: null };
    const r = buildGoodCard(
      [line('2026-12-01', anon), line('2026-12-02', anon), line('2026-12-03')],
      0,
      'year',
      NOW,
    );
    expect(r.summary.buyersCount).toBe(1);
    expect(r.buyers[0]).toMatchObject({
      customerId: null,
      customerName: 'Роздріб',
      purchases: 2,
      sum: 200,
    });
  });

  it('період обрізає підсумки, але не daysLeft', () => {
    const lines = [line('2025-01-10', { qtty: 100 }), line('2026-11-01', { qtty: 9 })];
    expect(buildGoodCard(lines, 20, '90d', NOW).summary.soldQtty).toBe(9);
    expect(buildGoodCard(lines, 20, 'all', NOW).summary.soldQtty).toBe(109);
    expect(buildGoodCard(lines, 20, 'all', NOW).daysLeft).toBe(200);
  });

  it.each([0, -3])('залишок %i → daysLeft 0', (stock) => {
    expect(buildGoodCard([line('2026-12-01')], stock, 'year', NOW).daysLeft).toBe(0);
  });

  it('заповнює порожні місяці', () => {
    const r = buildGoodCard([line('2026-10-05')], 1, 'all', NOW);
    expect(r.monthly).toEqual([
      { month: '2026-10', qtty: 1, revenue: 100 },
      { month: '2026-11', qtty: 0, revenue: 0 },
      { month: '2026-12', qtty: 0, revenue: 0 },
    ]);
  });
});

describe('buildGoodCard: загальний покупець Unipro', () => {
  it.each(['Покупець основний', ' покупець ОСНОВНИЙ '])('«%s» — це роздріб', (customerName) => {
    const r = buildGoodCard(
      [
        line('2026-12-01', { customerId: 'main', customerName }),
        line('2026-12-02', { customerId: null, customerName: null }),
        line('2026-12-03'),
      ],
      0,
      'year',
      NOW,
    );
    expect(r.summary.buyersCount).toBe(1);
    expect(r.buyers[0]).toMatchObject({ customerId: null, customerName: 'Роздріб', purchases: 2 });
    expect(r.sales[2]).toMatchObject({ customerId: null, customerName: 'Роздріб' });
  });
});

describe('buildGoodCard: середньозважена собівартість', () => {
  it('рахує нову маржу поруч зі старою', () => {
    const r = buildGoodCard(
      [
        line('2026-12-01', { qtty: 3, sum: 300, cogs: 180, avgCogs: 150, estimatedQtty: 1 }),
        line('2026-12-02', { isReturn: true, qtty: 1, sum: 100, cogs: 60, avgCogs: 50 }),
      ],
      0,
      'year',
      NOW,
    );
    expect(r.summary).toMatchObject({ margin: 80, marginAvg: 100, estimatedPct: 33 });
  });

  it('навіть крихітна частка оцінки видна', () => {
    const r = buildGoodCard(
      [line('2026-12-01', { qtty: 1000, estimatedQtty: 1 })],
      0,
      'year',
      NOW,
    );
    expect(r.summary.estimatedPct).toBe(1);
  });

  it('неповний розрахунок → marginAvg null', () => {
    const r = buildGoodCard(
      [line('2026-12-01'), line('2026-12-02', { avgCogs: null })],
      0,
      'year',
      NOW,
    );
    expect(r.summary.marginAvg).toBeNull();
  });
});
