import { fetchOutboundIp, logOutboundIp } from './outbound-ip';

const logger = () => ({ log: jest.fn(), warn: jest.fn() });
const reply = (body: string, ok = true) =>
  (async () => ({ ok, text: async () => body })) as unknown as typeof fetch;

describe('logOutboundIp', () => {
  it('пише адресу в лог із причиною', async () => {
    const l = logger();
    await logOutboundIp(l, 'startup', reply('203.0.113.7\n'));
    expect(l.log).toHaveBeenCalledWith('Outbound IP: 203.0.113.7 (startup)');
  });

  it('не пише чужий текст замість адреси', async () => {
    const l = logger();
    await logOutboundIp(l, 'startup', reply('<html>error</html>'));
    expect(l.log).not.toHaveBeenCalled();
    expect(l.warn).toHaveBeenCalledTimes(1);
  });

  it('не відхиляється, коли сервіс недоступний', async () => {
    const l = logger();
    const down = (async () => {
      throw new Error('timeout');
    }) as unknown as typeof fetch;
    await expect(logOutboundIp(l, 'startup', down)).resolves.toBeUndefined();
    expect(l.warn).toHaveBeenCalledWith('Outbound IP unknown (startup): timeout');
  });
});

describe('fetchOutboundIp', () => {
  it('повертає адресу без пробілів', async () => {
    await expect(fetchOutboundIp(reply(' 203.0.113.7\n'))).resolves.toBe('203.0.113.7');
  });

  it('відхиляє відповідь з помилкою', async () => {
    await expect(fetchOutboundIp(reply('203.0.113.7', false))).rejects.toThrow();
  });
});
