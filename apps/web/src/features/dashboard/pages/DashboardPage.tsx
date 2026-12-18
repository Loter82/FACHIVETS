import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DashboardPeriod } from '@unipro-crm/shared-types';
import { dashboardApi } from '../api';
import { CustomersBreakdownModal } from '../components/CustomersBreakdownModal';
import { DashboardView, PERIODS, type DashboardViewProps } from '../components/DashboardView';
import { MobileDashboard } from '../mobile/MobileDashboard';
import { useDashboardStyle } from '../mobile/style-store';
import { syncApi } from '@/features/sync/api';
import { useLiveRefresh } from '@/features/sync/useLiveRefresh';
import { useAuthStore } from '@/app/auth-store';

/* ─────────────────── Date helpers (container-scoped) ─────────────────── */

function toIsoDay(date: string, end: boolean): string {
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return new Date().toISOString();
  const dt = new Date(Date.UTC(y, m - 1, d + (end ? 1 : 0)));
  return dt.toISOString();
}

function todayLocal(): string {
  const n = new Date();
  const m = String(n.getMonth() + 1).padStart(2, '0');
  const d = String(n.getDate()).padStart(2, '0');
  return `${n.getFullYear()}-${m}-${d}`;
}

function monthBounds(monthValue: string): { from: string; to: string } {
  const [y, m] = monthValue.split('-').map(Number);
  if (!y || !m) {
    const t = todayLocal();
    return { from: t, to: t };
  }
  const fromDate = new Date(Date.UTC(y, m - 1, 1));
  const toDate = new Date(Date.UTC(y, m, 0));
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    from: `${fromDate.getUTCFullYear()}-${pad(fromDate.getUTCMonth() + 1)}-${pad(fromDate.getUTCDate())}`,
    to: `${toDate.getUTCFullYear()}-${pad(toDate.getUTCMonth() + 1)}-${pad(toDate.getUTCDate())}`,
  };
}

/* ─────────────────── Container ─────────────────── */

export function DashboardPage() {
  const user = useAuthStore((s) => s.user);
  const { style, setStyle } = useDashboardStyle();
  const queryClient = useQueryClient();
  const [period, setPeriod] = useState<DashboardPeriod>('today');
  const [customersModalOpen, setCustomersModalOpen] = useState(false);

  const today = todayLocal();
  const defaultMonth = today.slice(0, 7);
  const defaultMonthBounds = monthBounds(defaultMonth);
  const [monthValue, setMonthValue] = useState<string>(defaultMonth);
  const [customFrom, setCustomFrom] = useState<string>(defaultMonthBounds.from);
  const [customTo, setCustomTo] = useState<string>(defaultMonthBounds.to);

  const range = useMemo(() => {
    if (period !== 'custom') return undefined;
    if (!customFrom || !customTo) return undefined;
    return { from: toIsoDay(customFrom, false), to: toIsoDay(customTo, true) };
  }, [period, customFrom, customTo]);
  const rangeKey = `${range?.from ?? ''}|${range?.to ?? ''}`;

  useLiveRefresh();

  const q = useQuery({
    queryKey: ['dashboard-overview', period, rangeKey],
    queryFn: () => dashboardApi.overview(period, range),
    // Коли користувач повертається у вкладку — тихо перезаписуємо цифри.
    refetchOnWindowFocus: true,
    // Не спамити ре-fetch-ами: staleTime робить фокус-refetch тільки якщо дані
    // старші ніж 15 сек. Все, що новіше — просто показуємо з кешу.
    staleTime: 15_000,
  });

  // Sync freshness: 30 с у спокої, 3 с коли job активний.
  const syncQ = useQuery({
    queryKey: ['sync-last'],
    queryFn: () => syncApi.getLastSyncSummary(),
    refetchInterval: (query) => (query.state.data?.running ? 3000 : 30_000),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

  const triggerMut = useMutation({
    mutationFn: () => syncApi.trigger(),
    onSuccess: () => {
      // Одразу оновити чіп — щоб з'явився активний job. Робимо кілька
      // інвалідацій з невеликою затримкою, бо runFullSync у фоні створює
      // перший SyncJob-рядок не миттєво, і одна лише миттєва інвалідація
      // може «промазати».
      queryClient.invalidateQueries({ queryKey: ['sync-last'] });
      setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ['sync-last'] });
      }, 500);
      setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ['sync-last'] });
      }, 2000);
    },
  });

  // Коли активний job зникає — перерахувати дані дашборда.
  const prevJobIdRef = useRef<string | null>(null);
  useEffect(() => {
    const currentJobId = syncQ.data?.running?.jobId ?? null;
    const prevJobId = prevJobIdRef.current;
    prevJobIdRef.current = currentJobId;
    if (prevJobId && !currentJobId) {
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-actions'] });
    }
  }, [syncQ.data?.running?.jobId, queryClient]);

  const kpi = q.data?.kpi;
  const timeline = q.data?.timeline;
  const topCustomers = q.data?.topCustomers ?? [];
  const topProducts = q.data?.topProducts ?? [];
  const periodLabel = PERIODS.find((p) => p.value === period)?.label ?? '';
  const canTriggerSync = user?.role === 'OWNER' || user?.role === 'ADMIN';

  const handlePeriodChange = (next: DashboardPeriod) => {
    setPeriod(next);
    if (next === 'custom') {
      const b = monthBounds(monthValue);
      setCustomFrom(b.from);
      setCustomTo(b.to);
    }
  };

  const handleMonthChange = (v: string) => {
    setMonthValue(v);
    const b = monthBounds(v);
    setCustomFrom(b.from);
    setCustomTo(b.to);
  };

  const viewProps: DashboardViewProps = {
    userName: user?.fullName ?? 'користувачу',
    period: period,
    onPeriodChange: handlePeriodChange,
    showCustomRange: period === 'custom',
    customRange: {
      today,
      monthValue,
      customFrom,
      customTo,
      onMonthChange: handleMonthChange,
      onFromChange: setCustomFrom,
      onToChange: setCustomTo,
    },
    loading: q.isLoading,
    kpi: kpi,
    timeline: timeline,
    topCustomers: topCustomers,
    topProducts: topProducts,
    onOpenCustomers: () => setCustomersModalOpen(true),
    syncSummary: syncQ.data,
    syncLoading: syncQ.isLoading,
    canTriggerSync: canTriggerSync,
    triggeringSync: triggerMut.isPending,
    onTriggerSync: () => triggerMut.mutate(),
    onSwitchStyle: () => setStyle(style === 'new' ? 'old' : 'new'),
  };

  return (
    <>
      {style === 'new' ? (
        <MobileDashboard {...viewProps} topProfitProducts={q.data?.topProfitProducts ?? []} />
      ) : (
        <DashboardView {...viewProps} />
      )}
      <CustomersBreakdownModal
        open={customersModalOpen}
        period={period}
        periodLabel={periodLabel}
        range={range}
        onClose={() => setCustomersModalOpen(false)}
      />
    </>
  );
}
