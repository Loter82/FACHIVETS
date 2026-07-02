import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { DashboardPeriod } from '@unipro-crm/shared-types';
import { dashboardApi } from '../api';
import { CustomersBreakdownModal } from '../components/CustomersBreakdownModal';
import { DashboardView, PERIODS } from '../components/DashboardView';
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
  const [period, setPeriod] = useState<DashboardPeriod>('month');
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

  const q = useQuery({
    queryKey: ['dashboard-overview', period, rangeKey],
    queryFn: () => dashboardApi.overview(period, range),
    refetchOnWindowFocus: false,
  });

  const kpi = q.data?.kpi;
  const timeline = q.data?.timeline;
  const topCustomers = q.data?.topCustomers ?? [];
  const topProducts = q.data?.topProducts ?? [];
  const periodLabel = PERIODS.find((p) => p.value === period)?.label ?? '';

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

  return (
    <>
      <DashboardView
        userName={user?.fullName ?? 'користувачу'}
        period={period}
        onPeriodChange={handlePeriodChange}
        showCustomRange={period === 'custom'}
        customRange={{
          today,
          monthValue,
          customFrom,
          customTo,
          onMonthChange: handleMonthChange,
          onFromChange: setCustomFrom,
          onToChange: setCustomTo,
        }}
        loading={q.isLoading}
        kpi={kpi}
        timeline={timeline}
        topCustomers={topCustomers}
        topProducts={topProducts}
        onOpenCustomers={() => setCustomersModalOpen(true)}
      />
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
