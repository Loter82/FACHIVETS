import {
  escapeHtml,
  formatCustomerReceiptMessages,
  formatSaleMessages,
  TELEGRAM_MAX_LEN,
} from './sale-message';

const base = {
  partnerName: 'ТОВ Ромашка',
  dateTime: new Date('2026-12-01T07:05:00Z'),
  lines: [{ name: 'Цвях 50', qtty: 2, sum: 100 }],
  total: 1234.5,
};

describe('formatSaleMessages', () => {
  it('одна позиція: шапка, клієнт, час як у Unipro, позиція і сума', () => {
    const parts = formatSaleMessages(base);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toContain('Клієнт: ТОВ Ромашка');
    expect(parts[0]).toContain('01.12.2026 07:05'); // dateTime у mirror — київський годинник, збережений як UTC: без зсуву
    expect(parts[0]).toContain('Цвях 50 × 2');
    expect(parts[0]).toContain('Разом: 1\u00a0234,50 грн');
  });

  it.each([['Покупець основний'], [null], ['  ']])('«%s» показується як Роздріб', (partnerName) => {
    expect(formatSaleMessages({ ...base, partnerName })[0]).toContain('Клієнт: Роздріб');
  });

  it('екранує HTML у назвах', () => {
    const parts = formatSaleMessages({
      ...base,
      partnerName: 'A&B <x>',
      lines: [{ name: '<b>Товар</b>', qtty: 1, sum: 1 }],
    });
    expect(parts[0]).toContain('A&amp;B &lt;x&gt;');
    expect(parts[0]).toContain('&lt;b&gt;Товар&lt;/b&gt; × 1');
  });

  it('довгий список ділиться на частини ≤ 4096; шапка лише в першій, сума лише в останній', () => {
    const lines = Array.from({ length: 200 }, (_, i) => ({
      name: `Дуже довга назва товару номер ${i} `.repeat(2),
      qtty: 1,
      sum: 1,
    }));
    const parts = formatSaleMessages({ ...base, lines, total: 200 });
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(TELEGRAM_MAX_LEN);
    expect(parts[0]).toContain('Клієнт:');
    expect(parts.slice(1).some((p) => p.includes('Клієнт:'))).toBe(false);
    expect(parts[parts.length - 1]).toContain('Разом:');
    expect(parts.slice(0, -1).some((p) => p.includes('Разом:'))).toBe(false);
    const bullets = parts.join('\n').split('\n').filter((l) => l.startsWith('• '));
    expect(bullets).toHaveLength(200);
    expect(bullets.every((l) => l.endsWith(' × 1'))).toBe(true);
  });

  it('кількість: дробова з комою, ціла без .0', () => {
    const parts = formatSaleMessages({
      ...base,
      lines: [
        { name: 'Дріт', qtty: 2.5, sum: 1 },
        { name: 'Гайка', qtty: 3, sum: 1 },
      ],
    });
    expect(parts[0]).toContain('Дріт × 2,5');
    expect(parts[0]).toContain('Гайка × 3');
    expect(parts[0]).not.toContain('3.0');
  });
});

describe('escapeHtml', () => {
  it('екранує & < >', () => expect(escapeHtml('a&b<c>')).toBe('a&amp;b&lt;c&gt;'));
});

describe('formatCustomerReceiptMessages', () => {
  it('дякує, показує дату, позиції й суму, без назви партнера', () => {
    const parts = formatCustomerReceiptMessages(base);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toContain('Дякуємо за покупку');
    expect(parts[0]).toContain('01.12.2026 07:05');
    expect(parts[0]).toContain('Цвях 50 × 2');
    expect(parts[0]).toContain('Разом: 1 234,50 грн');
    expect(parts[0]).not.toContain('Ромашка');
    expect(parts[0]).not.toContain('Клієнт:');
  });

  it('екранує HTML у назвах товарів', () => {
    const parts = formatCustomerReceiptMessages({
      ...base,
      lines: [{ name: 'Болт <M8> & гайка', qtty: 1, sum: 5 }],
    });
    expect(parts[0]).toContain('Болт &lt;M8&gt; &amp; гайка');
  });

  it('довгий чек ділиться на частини ≤ 4096, підсумок лише в останній', () => {
    const lines = Array.from({ length: 400 }, (_, i) => ({ name: `Товар довга назва номер ${i}`, qtty: 1, sum: 1 }));
    const parts = formatCustomerReceiptMessages({ ...base, lines, total: 400 });
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(TELEGRAM_MAX_LEN);
    expect(parts[0]).toContain('Дякуємо за покупку');
    expect(parts.slice(0, -1).some((p) => p.includes('Разом'))).toBe(false);
    expect(parts[parts.length - 1]).toContain('Разом');
  });
});
