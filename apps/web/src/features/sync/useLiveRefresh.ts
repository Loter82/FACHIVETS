import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { syncApi } from './api';

/** Ключі, що залежать від синхронізованих даних (префікси react-query). */
const LIVE_KEYS = [
  'dashboard-overview',
  'dashboard-actions',
  'stock-summary',
  'stock-items',
  'stock-groups',
  'stock-analytics',
  'customers',
];

/**
 * «Рілтайм»: опитує легкий статус синку і, щойно сервер записав свіжі дані
 * (змінився lastSuccessAt), тихо перезапитує відкриті екрани. Сервер у робочі
 * години тягне документи й залишки щохвилини, тож цифри відстають менш ніж на ~1.5 хв.
 * Опитування йде лише у відкритій вкладці.
 */
export function useLiveRefresh(): void {
  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ['sync-last'],
    queryFn: () => syncApi.getLastSyncSummary(),
    refetchInterval: (query) => (query.state.data?.running ? 3000 : 20_000),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

  const lastSeen = useRef<string | null | undefined>(undefined);
  const lastSuccessAt = q.data?.lastSuccessAt ?? null;
  const dataReady = q.data !== undefined;

  useEffect(() => {
    if (!dataReady) return;
    const prev = lastSeen.current;
    lastSeen.current = lastSuccessAt;
    // Перше значення — це початкове завантаження, перезапитувати нічого.
    if (prev === undefined || prev === lastSuccessAt) return;
    for (const key of LIVE_KEYS) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  }, [dataReady, lastSuccessAt, queryClient]);
}
