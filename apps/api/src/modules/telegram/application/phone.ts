/** Лише цифри з довільного запису телефону. */
export function normalizePhone(raw: string): string {
  return raw.replace(/\D/g, '');
}

/**
 * Ключ для зіставлення телефонів: останні 9 цифр (без коду країни й провідного 0).
 * У Unipro трапляються і «+380…», і 9 цифр без коду. Менше 9 цифр → null.
 */
export function phoneKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = normalizePhone(raw);
  return digits.length >= 9 ? digits.slice(-9) : null;
}
