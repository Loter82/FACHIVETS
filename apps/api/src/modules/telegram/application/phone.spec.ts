import { normalizePhone, phoneKey } from './phone';

describe('phoneKey', () => {
  it('gives the last 9 digits for any common format', () => {
    expect(phoneKey('+380 (67) 123-45-67')).toBe('671234567');
    expect(phoneKey('0671234567')).toBe('671234567');
    expect(phoneKey('671234567')).toBe('671234567');
  });

  it('matches the international and national form of the same number', () => {
    expect(phoneKey('+380671234567')).toBe(phoneKey('067 123 45 67'));
  });

  it('returns null for too short or empty input', () => {
    expect(phoneKey('12345')).toBeNull();
    expect(phoneKey(null)).toBeNull();
    expect(phoneKey(undefined)).toBeNull();
    expect(phoneKey('')).toBeNull();
  });
});

describe('normalizePhone', () => {
  it('keeps digits only', () => {
    expect(normalizePhone('+38 067-123')).toBe('38067123');
  });
});
