import { netProfit } from './profit';

describe('netProfit', () => {
  it('без повернень: продажі мінус собівартість', () => {
    expect(netProfit(1000, 0, 800)).toEqual({ grossProfit: 200, marginPct: 20 });
  });

  it('повернення віднімається від виторгу, маржа — від нетто', () => {
    // продали на 1000 (собів. 800), повернули на 200 (собів. 160): netCogs = 640
    expect(netProfit(1000, 200, 640)).toEqual({ grossProfit: 160, marginPct: 20 });
  });

  it('коли повернень більше, ніж продажів, прибуток від’ємний, а маржі немає', () => {
    expect(netProfit(0, 200, -160)).toEqual({ grossProfit: -40, marginPct: null });
  });
});
