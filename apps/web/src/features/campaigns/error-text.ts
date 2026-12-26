/** Текст помилки з відповіді API (`message` може бути рядком або масивом). */
export function errorText(err: unknown): string {
  const msg =
    (err as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message ??
    (err as { message?: string })?.message;
  if (Array.isArray(msg)) return msg.join('; ');
  return msg ?? 'Не вдалося виконати дію';
}
