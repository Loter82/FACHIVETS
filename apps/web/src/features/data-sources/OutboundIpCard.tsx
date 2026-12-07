import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { dataSourcesApi } from './api';

/** Поточна вихідна адреса API — її треба тримати в білому списку SQL-сервера. */
export function OutboundIpCard() {
  const query = useQuery({
    queryKey: ['outbound-ip'],
    queryFn: dataSourcesApi.outboundIp,
    staleTime: 0,
  });
  const [copied, setCopied] = useState<string | null>(null);
  const ip = query.data?.ip ?? null;

  const copy = async (value: string) => {
    await navigator.clipboard.writeText(value);
    setCopied(value);
  };

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body gap-2 p-4">
        <div className="text-sm font-semibold">IP-адреса, з якої CRM підключається до бази</div>
        <div className="flex flex-wrap items-center gap-3">
          {query.isFetching ? (
            <span className="loading loading-spinner loading-sm" />
          ) : ip && !query.isError ? (
            <>
              <code className="select-all text-xl font-bold">{ip}</code>
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => copy(ip)}>
                {copied === ip ? 'Скопійовано' : 'Копіювати'}
              </button>
            </>
          ) : (
            <span className="text-sm text-error">Не вдалося визначити адресу</span>
          )}
          <button type="button" className="btn btn-outline btn-xs" onClick={() => query.refetch()}>
            Перевірити ще раз
          </button>
        </div>
        <p className="text-xs text-base-content/60">
          Додайте її в білий список брандмауера SQL-сервера (порт 1433). Адреса може змінитися
          після оновлення чи перезапуску CRM.
        </p>
      </div>
    </div>
  );
}
