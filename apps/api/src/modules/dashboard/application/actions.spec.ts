import { buildLostCustomers, buildPriceRises, buildReorder, findRises } from './actions';

const NOW = new Date('2026-12-07T18:00:00Z');
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000);

const good = (over: Partial<Parameters<typeof buildReorder>[0][number]> = {}) => ({
  goodId: 1,
  stock: 100,
  sold90: 900,
  saleDays90: 30,
  profit90: 9000,
  firstArrivalAt: ago(400) as Date | null,
  ...over,
});

describe('buildReorder', () => {
  const ids = (goods: ReturnType<typeof good>[]) => buildReorder(goods, NOW).map((r) => r.goodId);

  it('темп за 90 днів; у списку, коли вистачить на 14 днів або менше', () => {
    expect(buildReorder([good({ stock: 140 })], NOW)).toEqual([
      { goodId: 1, stock: 140, perDay: 10, daysLeft: 14 },
    ]);
    expect(ids([good({ stock: 141 })])).toEqual([]);
  });

  it('мінусовий залишок — нуль днів', () => {
    expect(buildReorder([good({ stock: -5 })], NOW)[0]).toMatchObject({ stock: -5, daysLeft: 0 });
  });

  it('новий товар ділимо на дні від першого приходу, але не менш ніж на 14', () => {
    const r = buildReorder([good({ stock: 10, sold90: 60, firstArrivalAt: ago(30) })], NOW);
    expect(r[0]?.perDay).toBe(2);
    const fresh = buildReorder([good({ stock: 10, sold90: 28, firstArrivalAt: ago(3) })], NOW);
    expect(fresh[0]?.perDay).toBe(2);
  });

  it('без приходів (послуги), з рідкими продажами чи без чистих продажів — не показуємо', () => {
    expect(
      ids([
        good({ goodId: 1, stock: 0, firstArrivalAt: null }),
        good({ goodId: 2, stock: 0, saleDays90: 2 }),
        good({ goodId: 3, stock: 0, sold90: 0 }),
      ]),
    ).toEqual([]);
  });

  it('спершу ті, що дають більше прибутку на день', () => {
    expect(
      ids([good({ goodId: 1, stock: 0, profit90: 10 }), good({ goodId: 2, stock: 0, profit90: 500 })]),
    ).toEqual([2, 1]);
  });
});

const arrival = (daysAgo: number, price: number, qtty = 10, goodId = 1) => ({
  goodId,
  at: ago(daysAgo),
  qtty,
  sum: price * qtty,
});

describe('findRises', () => {
  it('останній прихід дорожчий за попередній на 3% і більше, не старший за 30 днів', () => {
    expect(findRises([arrival(60, 100), arrival(10, 103)], NOW)).toEqual([
      { goodId: 1, buyPrev: 100, buyLast: 103, arrivedAt: ago(10) },
    ]);
    expect(findRises([arrival(60, 100), arrival(10, 102)], NOW)).toEqual([]);
    expect(findRises([arrival(60, 100), arrival(31, 120)], NOW)).toEqual([]);
  });

  it('приходи одного дня об’єднуються, без суми — пропускаються', () => {
    const rises = findRises(
      [arrival(60, 100), arrival(10, 100, 10), arrival(10, 120, 10), arrival(5, 0)],
      NOW,
    );
    expect(rises).toMatchObject([{ buyPrev: 100, buyLast: 110 }]);
  });
});

describe('buildPriceRises', () => {
  const rise = { goodId: 1, buyPrev: 100, buyLast: 110, arrivedAt: ago(10) };
  const sale = (daysAgo: number, price: number, qtty = 5) => ({
    goodId: 1,
    at: ago(daysAgo),
    qtty,
    sum: price * qtty,
  });

  it('ціна продажу не зросла: показує маржу «була» і «стала»', () => {
    const r = buildPriceRises([rise], [sale(20, 125), sale(2, 125)], new Map(), NOW);
    expect(r[0]).toMatchObject({ goodId: 1, salePrice: 125, marginBefore: 20, marginAfter: 12 });
  });

  it('ціну продажу підняли більш ніж на 1% — не показуємо', () => {
    expect(buildPriceRises([rise], [sale(20, 125), sale(2, 130)], new Map(), NOW)).toEqual([]);
  });

  it('після приходу ще не продавали — беремо ціну з довідника', () => {
    const r = buildPriceRises([rise], [sale(20, 125)], new Map([[1, 125]]), NOW);
    expect(r[0]?.salePrice).toBe(125);
  });

  it('без продажів за 30 днів до приходу порівнювати нема з чим', () => {
    expect(buildPriceRises([rise], [sale(2, 125)], new Map([[1, 125]]), NOW)).toEqual([]);
  });

  it('спершу найбільша втрата в гривнях з урахуванням обсягу', () => {
    const second = { ...rise, goodId: 2 };
    const r = buildPriceRises(
      [rise, second],
      [sale(20, 125, 1), { ...sale(20, 125, 100), goodId: 2 }],
      new Map([[1, 125], [2, 125]]),
      NOW,
    );
    expect(r.map((x) => x.goodId)).toEqual([2, 1]);
  });
});

describe('buildLostCustomers', () => {
  const buyer = (customer: number, daysAgo: number[], revenue = 1000) => ({
    partnerId: customer,
    days: daysAgo.map(ago),
    revenue,
  });
  const ids = (b: ReturnType<typeof buyer>[]) => buildLostCustomers(b, NOW).map((c) => c.partnerId);

  it('мовчить удвічі довше за свій звичний інтервал', () => {
    // купував раз на 15 днів, не було 30
    expect(buildLostCustomers([buyer(1, [30, 45, 60, 75])], NOW)).toEqual([
      { partnerId: 1, usualDays: 15, daysSince: 30, revenue: 1000 },
    ]);
    expect(ids([buyer(1, [29, 44, 59, 74])])).toEqual([]);
  });

  it('але не раніше ніж через 21 день і не пізніше ніж через 180', () => {
    expect(ids([buyer(1, [20, 22, 24, 26])])).toEqual([]);
    expect(ids([buyer(2, [21, 23, 25, 27])])).toEqual([2]);
    expect(ids([buyer(3, [181, 183, 185, 187])])).toEqual([]);
  });

  it('потрібно 4 дні покупок; порядок за виторгом', () => {
    expect(ids([buyer(1, [30, 32, 34])])).toEqual([]);
    expect(ids([buyer(1, [30, 32, 34, 36], 10), buyer(2, [30, 32, 34, 36], 99)])).toEqual([2, 1]);
  });
});
