import { TELEGRAM_MAX_LEN } from '../../telegram/application/sale-message';
import { buildCampaignMessage, CAPTION_MAX, type CampaignContent } from './campaign-message';

const base: CampaignContent = {
  title: 'Товар дня',
  body: '',
  items: [],
  linkUrl: null,
  linkLabel: 'Детальніше',
};
const item = (name: string, oldPrice?: number, newPrice?: number) => ({
  dataSourceId: 'ds',
  goodExternalId: 1,
  name,
  ...(oldPrice !== undefined ? { oldPrice } : {}),
  ...(newPrice !== undefined ? { newPrice } : {}),
});

describe('buildCampaignMessage', () => {
  it('заголовок жирний, HTML екранується', () => {
    const { parts } = buildCampaignMessage({ ...base, title: 'A <script> & B' }, false);
    expect(parts[0]).toBe('<b>A &lt;script&gt; &amp; B</b>');
  });

  it('рядки товарів: обидві ціни, лише нова, лише стара, без цін', () => {
    const { parts } = buildCampaignMessage(
      {
        ...base,
        items: [item('Цвях', 85, 69), item('Болт', undefined, 12.5), item('Гайка', 10), item('Шайба')],
      },
      false,
    );
    const text = parts.join('\n');
    expect(text).toContain('• Цвях — було 85,00 → зараз 69,00 грн');
    expect(text).toContain('• Болт — 12,50 грн');
    expect(text).toContain('• Гайка — 10,00 грн');
    expect(text).toMatch(/• Шайба(\n|$)/);
  });

  it('назви товарів і опис екрануються', () => {
    const { parts } = buildCampaignMessage({ ...base, body: 'a < b', items: [item('Х&Y')] }, false);
    const text = parts.join('\n');
    expect(text).toContain('Х&amp;Y');
    expect(text).toContain('a &lt; b');
  });

  it('порожні товари й опис не залишають зайвих порожніх рядків', () => {
    const { parts } = buildCampaignMessage(base, false);
    expect(parts).toEqual(['<b>Товар дня</b>']);
    const withBody = buildCampaignMessage({ ...base, body: 'Опис' }, false).parts[0]!;
    expect(withBody).toBe('<b>Товар дня</b>\n\nОпис');
    expect(withBody).not.toMatch(/\n\n\n/);
  });

  it('з фото: один підпис ≤ 1024, обрізаний «…», без обірваної HTML-сутності чи тега', () => {
    const items = Array.from({ length: 30 }, (_, i) => item(`Товар & номер ${i} з довгою назвою`, 100 + i, 90 + i));
    const { parts } = buildCampaignMessage({ ...base, items, body: 'Опис & ціни < 100 '.repeat(100) }, true);
    expect(parts).toHaveLength(1);
    expect(parts[0]!.length).toBeLessThanOrEqual(CAPTION_MAX);
    expect(parts[0]).toContain('…');
    expect(parts[0]).toMatch(/^<b>.*<\/b>/s);
    // кожен & у підписі є початком коректної сутності
    expect(parts[0]!.replace(/&(amp|lt|gt);/g, '')).not.toContain('&');
    expect(parts[0]!.replace(/<\/?b>/g, '')).not.toMatch(/[<>]/);
  });

  it('з фото: короткий пост не обрізається і не має «…»', () => {
    const { parts } = buildCampaignMessage({ ...base, body: 'Коротко' }, true);
    expect(parts[0]).toBe('<b>Товар дня</b>\n\nКоротко');
  });

  it('з фото: заголовок довший за 1024 не ламає ліміт', () => {
    const { parts } = buildCampaignMessage({ ...base, title: '&'.repeat(5000) }, true);
    expect(parts).toHaveLength(1);
    expect(parts[0]!.length).toBeLessThanOrEqual(CAPTION_MAX);
  });

  it('без фото: довгий текст ділиться на частини ≤ 4096, рядок позиції не розрізається', () => {
    const items = Array.from({ length: 30 }, (_, i) => item(`Товар №${i}`, 10, 9));
    const body = Array.from({ length: 200 }, (_, i) => `Рядок опису ${i}: ${'я'.repeat(40)}`).join('\n');
    const { parts } = buildCampaignMessage({ ...base, items, body }, false);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(TELEGRAM_MAX_LEN);
    const text = parts.join('\n');
    for (let i = 0; i < 30; i++) expect(text).toContain(`• Товар №${i} — було 10,00 → зараз 9,00 грн`);
  });

  it('без фото: один дуже довгий рядок опису теж ділиться', () => {
    const { parts } = buildCampaignMessage({ ...base, body: 'ф'.repeat(9000) }, false);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(TELEGRAM_MAX_LEN);
    expect(parts.join('').replace(/<\/?b>|товар|\n/gi, '').includes('ф'.repeat(100))).toBe(true);
  });

  it('кнопка з посиланням; без посилання replyMarkup немає', () => {
    expect(buildCampaignMessage(base, false).replyMarkup).toBeUndefined();
    const withLink = buildCampaignMessage({ ...base, linkUrl: 'https://a.ua/x?a=1&b=2', linkLabel: 'Купити' }, false);
    expect(withLink.replyMarkup).toEqual({
      inline_keyboard: [[{ text: 'Купити', url: 'https://a.ua/x?a=1&b=2' }]],
    });
  });

  it('порожній підпис кнопки замінюється на «Детальніше»', () => {
    const r = buildCampaignMessage({ ...base, linkUrl: 'https://a.ua', linkLabel: '   ' }, false);
    expect(r.replyMarkup!.inline_keyboard[0]![0]!.text).toBe('Детальніше');
  });
});
