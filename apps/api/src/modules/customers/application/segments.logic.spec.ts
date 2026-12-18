import { classifyCustomers, isGenericBuyer, type SegmentInput } from './segments.logic';

const DAY = 86_400_000;
const NOW = new Date('2026-12-18T12:00:00Z').getTime();
const ago = (days: number) => new Date(NOW - days * DAY);

function c(id: number, o: Partial<SegmentInput> = {}): SegmentInput {
  return {
    id: String(id),
    name: `Клієнт ${id}`,
    ordersCount: 3,
    revenue: 1000,
    cogs: 700,
    firstSaleAt: ago(400),
    lastSaleAt: ago(10),
    ...o,
  };
}

describe('сегмент за давністю останньої покупки', () => {
  const seg = (o: Partial<SegmentInput>) => classifyCustomers([c(1, o)], NOW)[0]!.segment;

  it('перша покупка в останні 30 днів — новий, навіть якщо купував кілька разів', () => {
    expect(seg({ firstSaleAt: ago(5), lastSaleAt: ago(1) })).toBe('new');
    expect(seg({ firstSaleAt: ago(30), lastSaleAt: ago(2) })).toBe('new');
  });

  it('межі: 30 / 90 / 365 днів', () => {
    expect(seg({ lastSaleAt: ago(30) })).toBe('active');
    expect(seg({ lastSaleAt: ago(31) })).toBe('cooling');
    expect(seg({ lastSaleAt: ago(90) })).toBe('cooling');
    expect(seg({ lastSaleAt: ago(91) })).toBe('sleeping');
    expect(seg({ lastSaleAt: ago(365) })).toBe('sleeping');
    expect(seg({ lastSaleAt: ago(366) })).toBe('lost');
  });

  it('повертає кількість днів без покупки', () => {
    expect(classifyCustomers([c(1, { lastSaleAt: ago(45) })], NOW)[0]!.daysSince).toBe(45);
  });
});

describe('цінність клієнта A/B/C за виторгом', () => {
  it('20% найбільших — A, наступні 30% — B, решта — C', () => {
    const list = Array.from({ length: 10 }, (_, i) => c(i + 1, { revenue: (i + 1) * 100 }));
    const out = classifyCustomers(list, NOW);
    const tier = (id: number) => out.find((x) => x.id === String(id))!.tier;
    expect([tier(10), tier(9)]).toEqual(['A', 'A']);
    expect([tier(8), tier(7), tier(6)]).toEqual(['B', 'B', 'B']);
    expect([tier(5), tier(1)]).toEqual(['C', 'C']);
  });

  it('клієнт із нульовим чи від’ємним виторгом ніколи не A', () => {
    const out = classifyCustomers([c(1, { revenue: 0 }), c(2, { revenue: -50 })], NOW);
    expect(out.map((x) => x.tier)).toEqual(['C', 'C']);
  });
});

describe('відбір клієнтів', () => {
  it('збірні покупці не потрапляють у сегменти', () => {
    expect(isGenericBuyer('Покупець основний')).toBe(true);
    expect(isGenericBuyer('  покупець ОСНОВНИЙ ')).toBe(true);
    expect(isGenericBuyer('База')).toBe(true); // внутрішнє споживання власника
    expect(isGenericBuyer('Шлапак А.В.')).toBe(false);
    const out = classifyCustomers([c(1, { name: 'Покупець основний' }), c(2)], NOW);
    expect(out.map((x) => x.id)).toEqual(['2']);
  });

  it('без жодної покупки (немає дати) — пропускаємо', () => {
    const out = classifyCustomers([c(1, { lastSaleAt: null, firstSaleAt: null }), c(2)], NOW);
    expect(out.map((x) => x.id)).toEqual(['2']);
  });
});
