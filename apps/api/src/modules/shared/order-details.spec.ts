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

  it('у прихідному документі ціна завжди з суми, а не з відпускної', () => {
    expect(unitPrice({ priceOut: 210, sum: 1600, qtty: 10 }, 1)).toBe(160);
    expect(unitPrice({ priceOut: 210, sum: -320, qtty: -2 }, 1)).toBe(160);
  });

  it('у поверненні від покупця (тип 6) лишається відпускна ціна з рядка', () => {
    expect(unitPrice({ priceOut: 200, sum: 380, qtty: 2 }, 6)).toBe(200);
  });
});
