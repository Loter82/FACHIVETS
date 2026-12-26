import { detectImageMime, isHttpUrl, sanitizeItems } from './campaign-validation';

const bytes = (...b: number[]) => Buffer.from(b);

describe('detectImageMime', () => {
  it('розпізнає JPEG, PNG і WebP за сигнатурою', () => {
    expect(detectImageMime(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0))).toBe('image/jpeg');
    expect(detectImageMime(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe('image/png');
    const webp = Buffer.concat([Buffer.from('RIFF'), bytes(0, 0, 0, 0), Buffer.from('WEBP')]);
    expect(detectImageMime(webp)).toBe('image/webp');
  });

  it('не вірить заявленому типу: PDF, текст і порожній буфер → null', () => {
    expect(detectImageMime(Buffer.from('%PDF-1.7 fake.jpg'))).toBeNull();
    expect(detectImageMime(Buffer.from('hello'))).toBeNull();
    expect(detectImageMime(Buffer.alloc(0))).toBeNull();
  });

  it('RIFF без WEBP (наприклад WAV) не вважається зображенням', () => {
    const wav = Buffer.concat([Buffer.from('RIFF'), bytes(0, 0, 0, 0), Buffer.from('WAVE')]);
    expect(detectImageMime(wav)).toBeNull();
  });
});

describe('isHttpUrl', () => {
  it.each(['https://a.ua/x', 'http://a.ua', 'https://a.ua/?q=1&b=2'])('приймає %s', (u) => {
    expect(isHttpUrl(u)).toBe(true);
  });

  it.each(['javascript:alert(1)', 'data:text/html,x', 'ftp://a.ua', 'tg://resolve?domain=x', '', 'not a url', '//a.ua'])(
    'відхиляє %s',
    (u) => {
      expect(isHttpUrl(u)).toBe(false);
    },
  );

  it('відхиляє надто довгі посилання', () => {
    expect(isHttpUrl(`https://a.ua/${'x'.repeat(2000)}`)).toBe(false);
  });
});

describe('sanitizeItems', () => {
  const ok = { dataSourceId: 'ds', goodExternalId: 7, name: 'Цвях', oldPrice: 10, newPrice: 8 };

  it('залишає коректну позицію', () => {
    expect(sanitizeItems([ok])).toEqual([ok]);
  });

  it('не масив → порожній список', () => {
    expect(sanitizeItems(undefined)).toEqual([]);
    expect(sanitizeItems('x')).toEqual([]);
  });

  it('відкидає записи без назви чи ідентифікатора товару', () => {
    expect(sanitizeItems([{ ...ok, name: '  ' }, { ...ok, goodExternalId: 'abc' }, { ...ok, dataSourceId: '' }, null, 5])).toEqual([]);
  });

  it('відкидає некоректні ціни, але лишає позицію', () => {
    const [it1] = sanitizeItems([{ ...ok, oldPrice: -1, newPrice: Number.NaN }]);
    expect(it1).toEqual({ dataSourceId: 'ds', goodExternalId: 7, name: 'Цвях' });
  });

  it('обрізає довгу назву до 200 символів', () => {
    const [it1] = sanitizeItems([{ ...ok, name: 'я'.repeat(500) }]);
    expect(it1!.name).toHaveLength(200);
  });

  it('повертає не більше 30 позицій', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ ...ok, goodExternalId: i }));
    expect(sanitizeItems(many)).toHaveLength(30);
  });
});
