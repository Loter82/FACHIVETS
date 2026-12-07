interface IpLogger {
  log(message: string): void;
  warn(message: string): void;
}

/** Адреса, з якої процес зараз виходить в інтернет. */
export async function fetchOutboundIp(fetchFn: typeof fetch = fetch): Promise<string> {
  const res = await fetchFn('https://api.ipify.org', { signal: AbortSignal.timeout(5000) });
  const ip = (await res.text()).trim();
  if (!res.ok || !/^[0-9a-fA-F.:]{3,45}$/.test(ip)) throw new Error('unexpected response');
  return ip;
}

/**
 * Пише в лог адресу, з якої процес виходить в інтернет: SQL-сервер клієнта
 * пускає лише з білого списку, а вихідна адреса Railway не постійна.
 * Ніколи не відхиляється.
 */
export async function logOutboundIp(
  logger: IpLogger,
  reason: string,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  try {
    const ip = await fetchOutboundIp(fetchFn);
    logger.log(`Outbound IP: ${ip} (${reason})`);
  } catch (err) {
    logger.warn(`Outbound IP unknown (${reason}): ${(err as Error).message}`);
  }
}
