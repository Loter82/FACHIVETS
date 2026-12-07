import { unitPrice } from './order-details';

describe('unitPrice', () => {
  it('бере ціну з рядка, коли вона є', () => {
    expect(unitPrice({ priceOut: 210, sum: 400, qtty: 2 })).toBe(210);
  });

  it('рахує з суми, коли Unipro не записала ціну', () => {
    expect(unitPrice({ priceOut: 0, sum: 51200, qtty: 256 })).toBe(200);
    expect(unitPrice({ priceOut: 0, sum: -400, qtty: -2 })).toBe(200);
  });

  it('без кількості повертає 0', () => {
    expect(unitPrice({ priceOut: 0, sum: 100, qtty: 0 })).toBe(0);
  });
});
