import { describe, expect, it } from 'vitest';
import { isDarkRoute } from './dark-route';

describe('isDarkRoute', () => {
  it('нові екрани темні', () => {
    expect(isDarkRoute('/today', 'new')).toBe(true);
    expect(isDarkRoute('/debts', 'new')).toBe(true);
    expect(isDarkRoute('/debts/18', 'new')).toBe(true);
    expect(isDarkRoute('/', 'new')).toBe(true);
  });

  it('борги темні незалежно від вигляду дашборда', () => {
    expect(isDarkRoute('/debts', 'old')).toBe(true);
    expect(isDarkRoute('/debts/18', 'old')).toBe(true);
  });

  it('решта світла', () => {
    expect(isDarkRoute('/', 'old')).toBe(false);
    expect(isDarkRoute('/customers', 'new')).toBe(false);
    expect(isDarkRoute('/debtsomething', 'new')).toBe(false);
  });
});
