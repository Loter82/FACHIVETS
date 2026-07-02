import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, ArrowDownRight, ArrowRight } from 'lucide-react';
import type {
  DashboardKpiDto,
  DashboardPeriod,
  RevenueTimelinePoint,
  RevenueTimelineResponse,
  TopCustomerDto,
  TopProductDto,
} from '@unipro-crm/shared-types';
import { dashboardApi } from '../api';
import { CustomersBreakdownModal } from '../components/CustomersBreakdownModal';
import { RevenueChart } from '../components/RevenueChart';
import { fmt } from '@/shared/lib/format';
import { useAuthStore } from '@/app/auth-store';

const PERIODS: Array<{ value: DashboardPeriod; label: string }> = [
  { value: 'today', label: 'Сьогодні' },
  { value: 'week', label: 'Тиждень' },
  { value: 'month', label: 'Місяць' },
  { value: 'quarter', label: 'Квартал' },
  { value: 'year', label: 'Рік' },
  { value: 'all', label: 'Весь час' },
  { value: 'custom', label: 'Свій' },
];

function toIsoDay(date: string, end: boolean): string {
  // Local YYYY-MM-DD → ISO at 00:00 (start) or next-day 00:00 (end exclusive)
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
  // monthValue: "YYYY-MM"
  const [y, m] = monthValue.split('-').map(Number);
  if (!y || !m) {
    const t = todayLocal();
    return { from: t, to: t };
  }
  const fromDate = new Date(Date.UTC(y, m - 1, 1));
  const toDate = new Date(Date.UTC(y, m, 0)); // last day of month
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    from: `${fromDate.getUTCFullYear()}-${pad(fromDate.getUTCMonth() + 1)}-${pad(fromDate.getUTCDate())}`,
    to: `${toDate.getUTCFullYear()}-${pad(toDate.getUTCMonth() + 1)}-${pad(toDate.getUTCDate())}`,
  };
}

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

  return (
    <div className="space-y-6 pb-6">
      <EditorialStyles />

      {/* Header */}
      <header className="flex flex-col gap-4 border-b border-black/[0.06] pb-4 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-base-content/40">
            Огляд · {periodLabel}
          </div>
          <h1 className="editorial-title mt-1 text-2xl font-semibold tracking-tight text-base-content md:text-[28px]">
            Вітаємо, {user?.fullName ?? 'користувачу'}
          </h1>
        </div>
        <PeriodTabs
          period={period}
          onChange={(v) => {
            setPeriod(v);
            if (v === 'custom') {
              const b = monthBounds(monthValue);
              setCustomFrom(b.from);
              setCustomTo(b.to);
            }
          }}
        />
      </header>

      {period === 'custom' && (
        <div className="flex flex-col gap-2 rounded-2xl border border-black/[0.06] bg-white p-3 md:flex-row md:items-center md:gap-4 md:p-4">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium uppercase tracking-wider text-base-content/40">
              Місяць
            </span>
            <input
              type="month"
              value={monthValue}
              max={today.slice(0, 7)}
              onChange={(e) => {
                setMonthValue(e.target.value);
                const b = monthBounds(e.target.value);
                setCustomFrom(b.from);
                setCustomTo(b.to);
              }}
              className="h-9 rounded-lg border border-black/[0.06] bg-white px-2 text-sm tabular-nums focus:border-primary focus:outline-none"
            />
          </div>
          <div className="hidden h-6 w-px bg-black/[0.06] md:block" />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium uppercase tracking-wider text-base-content/40">
              Діапазон
            </span>
            <input
              type="date"
              value={customFrom}
              max={customTo || today}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="h-9 rounded-lg border border-black/[0.06] bg-white px-2 text-sm tabular-nums focus:border-primary focus:outline-none"
            />
            <span className="text-xs text-base-content/40">—</span>
            <input
              type="date"
              value={customTo}
              min={customFrom}
              max={today}
              onChange={(e) => setCustomTo(e.target.value)}
              className="h-9 rounded-lg border border-black/[0.06] bg-white px-2 text-sm tabular-nums focus:border-primary focus:outline-none"
            />
          </div>
        </div>
      )}

      {/* Bento hero: Revenue (7 cols) + Profit/COGS stack (5 cols) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <HeroRevenue kpi={kpi} timeline={timeline} loading={q.isLoading} />
        <ProfitStack kpi={kpi} loading={q.isLoading} />
      </div>

      {/* Secondary metrics */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricTile
          accent="bg-primary"
          label="Продажі"
          value={fmt.num(kpi?.ordersCount ?? 0)}
          delta={kpi ? fmt.delta(kpi.ordersCount, kpi.ordersCountPrev) : null}
          loading={q.isLoading}
        />
        <MetricTile
          accent="bg-amber-500"
          label="Клієнти"
          value={fmt.num(kpi?.uniqueCustomers ?? 0)}
          delta={kpi ? fmt.delta(kpi.uniqueCustomers, kpi.uniqueCustomersPrev) : null}
          onClick={() => setCustomersModalOpen(true)}
          hint="Натисніть, щоб побачити хто і на яку суму"
          loading={q.isLoading}
        />
        <MetricTile
          accent="bg-sky-500"
          label="Середній чек"
          value={fmt.money(kpi?.avgCheck ?? 0)}
          delta={kpi ? fmt.delta(kpi.avgCheck, kpi.avgCheckPrev) : null}
          loading={q.isLoading}
        />
        <MetricTile
          accent="bg-neutral-800"
          label="Одиниць продано"
          value={fmt.num(kpi?.itemsSold ?? 0)}
          delta={null}
          loading={q.isLoading}
        />
      </div>

      {/* Sales structure (channels + returns) */}
      <SalesStructure kpi={kpi} loading={q.isLoading} />

      {/* Chart + Top customers */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="editorial-card overflow-hidden lg:col-span-8">
          <div className="flex items-baseline justify-between px-5 pt-5 pb-3 md:px-6 md:pt-6">
            <h2 className="editorial-title text-base font-semibold tracking-tight">
              Динаміка виторгу
            </h2>
            <span className="text-[11px] uppercase tracking-wider text-base-content/40">
              {timeline ? bucketLabel(timeline.bucket) : ''}
            </span>
          </div>
          {q.isLoading ? (
            <div className="flex h-64 items-center justify-center">
              <span className="loading loading-spinner text-primary" />
            </div>
          ) : timeline && timeline.points.length > 0 ? (
            <RevenueChart points={timeline.points} bucket={timeline.bucket} />
          ) : (
            <div className="flex h-64 items-center justify-center text-sm text-base-content/40">
              Немає даних за обраний період
            </div>
          )}
        </section>

        <TopCustomers
          customers={topCustomers}
          loading={q.isLoading}
          onOpenAll={() => setCustomersModalOpen(true)}
        />
      </div>

      {/* Top products */}
      <TopProducts products={topProducts} loading={q.isLoading} />

      <CustomersBreakdownModal
        open={customersModalOpen}
        period={period}
        periodLabel={periodLabel}
        range={range}
        onClose={() => setCustomersModalOpen(false)}
      />
    </div>
  );
}

/* ─────────────────── Period tabs (editorial underline) ─────────────────── */

function PeriodTabs({
  period,
  onChange,
}: {
  period: DashboardPeriod;
  onChange: (v: DashboardPeriod) => void;
}) {
  return (
    <nav className="-mx-4 overflow-x-auto px-4 md:mx-0 md:overflow-visible md:px-0">
      <div className="flex w-max items-center gap-x-1 md:w-auto">
        {PERIODS.map((p) => {
          const active = p.value === period;
          return (
            <button
              key={p.value}
              onClick={() => onChange(p.value)}
              className={`relative px-2.5 py-2 text-sm font-medium transition-colors md:px-3 ${
                active
                  ? 'text-base-content'
                  : 'text-base-content/45 hover:text-base-content/80'
              }`}
            >
              {p.label}
              <span
                className={`absolute inset-x-2 -bottom-px h-[2px] rounded-full transition-all ${
                  active ? 'bg-base-content' : 'bg-transparent'
                }`}
              />
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/* ─────────────────── Hero Revenue card ─────────────────── */

function HeroRevenue({
  kpi,
  timeline,
  loading,
}: {
  kpi: DashboardKpiDto | undefined;
  timeline: RevenueTimelineResponse | undefined;
  loading: boolean;
}) {
  const delta = kpi ? fmt.delta(kpi.revenue, kpi.revenuePrev) : null;
  const hasPrev = kpi?.revenuePrev !== null && kpi?.revenuePrev !== undefined;
  return (
    <section className="editorial-card relative overflow-hidden p-5 md:p-6 lg:col-span-7">
      <span className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-primary" />
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-primary" />
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-base-content/50">
            Виторг
          </span>
        </div>
        {hasPrev && (
          <div className="text-right">
            <div className="text-[10px] uppercase tracking-[0.14em] text-base-content/35">
              попередній період
            </div>
            <div className="mt-0.5 font-mono text-xs tabular-nums text-base-content/60">
              {fmt.money(kpi!.revenuePrev!)}
            </div>
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {loading ? (
          <div className="skeleton h-10 w-56 rounded-lg md:h-12 md:w-72" />
        ) : (
          <span className="editorial-title text-[34px] font-bold tabular-nums leading-none tracking-tight text-base-content md:text-[44px]">
            {fmt.money(kpi?.revenue ?? 0)}
          </span>
        )}
        {delta && !loading && <DeltaInline delta={delta} />}
      </div>

      <div className="mt-5">
        <Sparkline points={timeline?.points ?? []} color="#3b82f6" loading={loading} />
      </div>
    </section>
  );
}

function DeltaInline({ delta }: { delta: { value: number; positive: boolean } }) {
  const Arrow = delta.value === 0 ? ArrowRight : delta.positive ? ArrowUpRight : ArrowDownRight;
  const color =
    delta.value === 0
      ? 'text-base-content/50'
      : delta.positive
        ? 'text-emerald-600'
        : 'text-rose-500';
  return (
    <span className={`inline-flex items-center gap-1 text-sm font-semibold tabular-nums ${color}`}>
      <Arrow size={14} strokeWidth={2.25} />
      {Math.abs(delta.value).toFixed(1)}%
    </span>
  );
}

/* ─────────────────── Sparkline ─────────────────── */

function Sparkline({
  points,
  color,
  loading,
  height = 64,
}: {
  points: RevenueTimelinePoint[];
  color: string;
  loading: boolean;
  height?: number;
}) {
  const { path, area, lastDot } = useMemo(() => {
    if (points.length < 2) {
      return { path: '', area: '', lastDot: null as null | { x: number; y: number } };
    }
    const w = 100;
    const h = 100;
    const values = points.map((p) => p.revenue);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const step = w / (points.length - 1);
    const coords = points.map((p, i) => ({
      x: i * step,
      y: h - ((p.revenue - min) / range) * (h - 6) - 3,
    }));
    const pathStr = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(2)} ${c.y.toFixed(2)}`)
      .join(' ');
    const areaStr = `${pathStr} L ${w} ${h} L 0 ${h} Z`;
    return { path: pathStr, area: areaStr, lastDot: coords[coords.length - 1] ?? null };
  }, [points]);

  if (loading) {
    return <div className="skeleton w-full rounded-lg" style={{ height }} />;
  }
  if (points.length < 2) {
    return (
      <div
        className="flex w-full items-center justify-center text-[11px] uppercase tracking-wider text-base-content/30"
        style={{ height }}
      >
        замало точок для графіка
      </div>
    );
  }
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className="block w-full"
      style={{ height }}
    >
      <defs>
        <linearGradient id="sparkGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.22} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#sparkGrad)" />
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      {lastDot && (
        <circle
          cx={lastDot.x}
          cy={lastDot.y}
          r={3}
          fill={color}
          stroke="white"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
}

/* ─────────────────── Profit / Margin / COGS stack ─────────────────── */

function ProfitStack({
  kpi,
  loading,
}: {
  kpi: DashboardKpiDto | undefined;
  loading: boolean;
}) {
  const profitDelta = kpi ? fmt.delta(kpi.grossProfit, kpi.grossProfitPrev) : null;
  const cogsDelta = kpi ? fmt.delta(kpi.cogs, kpi.cogsPrev) : null;
  const marginPct = kpi?.marginPct ?? null;
  const marginPrev = kpi?.marginPctPrev ?? null;
  const marginDelta =
    marginPct !== null && marginPrev !== null
      ? { value: marginPct - marginPrev, positive: marginPct - marginPrev >= 0 }
      : null;

  return (
    <section className="editorial-card relative flex flex-col overflow-hidden lg:col-span-5">
      {/* Top: Profit */}
      <div className="relative flex-1 p-5 md:p-6">
        <span className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-emerald-500" />
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-base-content/50">
              Прибуток
            </span>
          </div>
          {marginPct !== null && !loading && (
            <span className="inline-flex items-baseline gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-700">
              маржа {marginPct.toFixed(1)}%
              {marginDelta && (
                <span
                  className={`ml-1 text-[10px] ${marginDelta.positive ? 'text-emerald-600' : 'text-rose-500'}`}
                >
                  {marginDelta.positive ? '+' : ''}
                  {marginDelta.value.toFixed(1)}
                </span>
              )}
            </span>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          {loading ? (
            <div className="skeleton h-8 w-40 rounded-lg md:h-9 md:w-48" />
          ) : (
            <span className="editorial-title text-[26px] font-bold tabular-nums leading-none tracking-tight md:text-[32px]">
              {fmt.money(kpi?.grossProfit ?? 0)}
            </span>
          )}
          {profitDelta && !loading && <DeltaInline delta={profitDelta} />}
        </div>
      </div>

      <div className="mx-5 h-px bg-black/[0.06] md:mx-6" />

      {/* Bottom: COGS */}
      <div className="relative p-5 md:p-6">
        <span className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-rose-400" />
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-base-content/50">
              Собівартість
            </span>
          </div>
          <span
            className="font-mono text-[10px] uppercase tracking-[0.14em] text-base-content/40"
            title="Собівартість реалізованих товарів (qtty × priceIn)"
          >
            COGS
          </span>
        </div>
        <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          {loading ? (
            <div className="skeleton h-7 w-40 rounded-lg" />
          ) : (
            <span className="text-2xl font-semibold tabular-nums tracking-tight">
              {fmt.money(kpi?.cogs ?? 0)}
            </span>
          )}
          {cogsDelta && !loading && <DeltaInline delta={cogsDelta} />}
        </div>
      </div>
    </section>
  );
}

/* ─────────────────── Small metric tile ─────────────────── */

function MetricTile({
  accent,
  label,
  value,
  delta,
  loading,
  onClick,
  hint,
}: {
  accent: string;
  label: string;
  value: string;
  delta: { value: number; positive: boolean } | null;
  loading: boolean;
  onClick?: () => void;
  hint?: string;
}) {
  const clickable = !!onClick;
  const Wrapper: React.ElementType = clickable ? 'button' : 'div';
  return (
    <Wrapper
      type={clickable ? 'button' : undefined}
      onClick={onClick}
      title={hint}
      className={`editorial-card group relative overflow-hidden p-4 text-left md:p-5 ${
        clickable
          ? 'cursor-pointer transition-shadow hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40'
          : ''
      }`}
    >
      <span className={`pointer-events-none absolute inset-y-0 left-0 w-[3px] ${accent}`} />
      <div className="flex items-center gap-2">
        <span className={`h-1.5 w-1.5 rounded-full ${accent}`} />
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-base-content/50">
          {label}
        </span>
      </div>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        {loading ? (
          <div className="skeleton h-7 w-24 rounded-lg" />
        ) : (
          <span className="text-2xl font-bold tabular-nums tracking-tight md:text-[26px]">
            {value}
          </span>
        )}
        {delta && !loading && <DeltaInline delta={delta} />}
      </div>
    </Wrapper>
  );
}

/* ─────────────────── Sales structure ─────────────────── */

function SalesStructure({
  kpi,
  loading,
}: {
  kpi: DashboardKpiDto | undefined;
  loading: boolean;
}) {
  const retailRev = kpi?.retailRevenue ?? 0;
  const wholesaleRev = kpi?.wholesaleRevenue ?? 0;
  const totalRev = retailRev + wholesaleRev;
  const retailPct = totalRev > 0 ? (retailRev / totalRev) * 100 : 0;
  const wholesalePct = totalRev > 0 ? (wholesaleRev / totalRev) * 100 : 0;
  const returnsSum = kpi?.returnsSum ?? 0;
  const returnsPct = totalRev > 0 ? (returnsSum / totalRev) * 100 : 0;

  return (
    <section className="editorial-card p-5 md:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="editorial-title text-base font-semibold tracking-tight">
            Структура продажів
          </h2>
          <p className="mt-0.5 text-[11px] uppercase tracking-[0.14em] text-base-content/40">
            Канали · повернення
          </p>
        </div>
        {!loading && totalRev > 0 && (
          <div className="text-right">
            <div className="text-[10px] uppercase tracking-[0.14em] text-base-content/40">
              Разом
            </div>
            <div className="text-sm font-semibold tabular-nums">{fmt.money(totalRev)}</div>
          </div>
        )}
      </div>

      {/* Stacked bar */}
      <div className="mt-4">
        {loading ? (
          <div className="skeleton h-2.5 w-full rounded-full" />
        ) : totalRev > 0 ? (
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-black/[0.05]">
            <div
              className="bg-primary transition-all"
              style={{ width: `${retailPct}%` }}
              title={`Роздріб: ${retailPct.toFixed(1)}%`}
            />
            <div
              className="bg-emerald-500 transition-all"
              style={{ width: `${wholesalePct}%` }}
              title={`Опт: ${wholesalePct.toFixed(1)}%`}
            />
          </div>
        ) : (
          <div className="h-2.5 w-full rounded-full bg-black/[0.05]" />
        )}
      </div>

      {/* Legend rows */}
      <div className="mt-5 grid grid-cols-1 gap-x-8 gap-y-4 md:grid-cols-3">
        <ChannelRow
          dotClass="bg-primary"
          label="Роздріб"
          sublabel="Чек (РРО)"
          orders={kpi?.retailOrders ?? 0}
          revenue={retailRev}
          pct={retailPct}
          loading={loading}
        />
        <ChannelRow
          dotClass="bg-emerald-500"
          label="Опт"
          sublabel="Видаткова накладна"
          orders={kpi?.wholesaleOrders ?? 0}
          revenue={wholesaleRev}
          pct={wholesalePct}
          loading={loading}
        />
        <ChannelRow
          dotClass="bg-rose-400"
          label="Повернення"
          sublabel={`${returnsPct.toFixed(1)}% від виторгу`}
          orders={null}
          revenue={returnsSum}
          pct={null}
          loading={loading}
          negative
        />
      </div>
    </section>
  );
}

function ChannelRow({
  dotClass,
  label,
  sublabel,
  orders,
  revenue,
  pct,
  loading,
  negative,
}: {
  dotClass: string;
  label: string;
  sublabel: string;
  orders: number | null;
  revenue: number;
  pct: number | null;
  loading: boolean;
  negative?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between border-t border-black/[0.05] pt-3 md:border-t-0 md:pt-0">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} />
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-base-content/60">
            {label}
          </span>
        </div>
        <div className="mt-1.5 truncate font-mono text-[11px] text-base-content/45">
          {sublabel}
          {orders !== null && !loading && <> · {fmt.num(orders)} прод.</>}
        </div>
      </div>
      <div className="shrink-0 pl-3 text-right">
        {loading ? (
          <div className="skeleton h-6 w-20 rounded" />
        ) : (
          <div
            className={`text-lg font-semibold tabular-nums tracking-tight ${
              negative ? 'text-rose-500' : 'text-base-content'
            }`}
          >
            {negative && revenue > 0 ? '−' : ''}
            {fmt.money(revenue)}
          </div>
        )}
        {pct !== null && !loading && (
          <div className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] tabular-nums text-base-content/45">
            {pct.toFixed(1)}%
          </div>
        )}
      </div>
    </div>
  );
}

/* ─────────────────── Top customers (editorial list) ─────────────────── */

function TopCustomers({
  customers,
  loading,
  onOpenAll,
}: {
  customers: TopCustomerDto[];
  loading: boolean;
  onOpenAll: () => void;
}) {
  const max = customers.length > 0 ? Math.max(...customers.map((c) => c.revenue)) : 0;
  return (
    <section className="editorial-card overflow-hidden p-5 md:p-6 lg:col-span-4">
      <div className="mb-4 flex items-baseline justify-between">
        <div>
          <h2 className="editorial-title text-base font-semibold tracking-tight">Топ клієнти</h2>
          <p className="mt-0.5 text-[11px] uppercase tracking-[0.14em] text-base-content/40">
            Найбільший виторг
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenAll}
          className="text-[11px] font-semibold uppercase tracking-wider text-primary hover:text-primary/80"
        >
          Розбивка →
        </button>
      </div>
      {loading ? (
        <div className="space-y-3">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="skeleton h-9 w-full rounded-lg" />
          ))}
        </div>
      ) : customers.length === 0 ? (
        <div className="py-8 text-center text-sm text-base-content/40">Немає даних</div>
      ) : (
        <ul className="space-y-3.5">
          {customers.map((c, i) => {
            const share = max > 0 ? (c.revenue / max) * 100 : 0;
            return (
              <li key={c.partnerId}>
                <div className="flex items-baseline gap-3">
                  <span className="w-5 shrink-0 font-mono text-[11px] tabular-nums text-base-content/35">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-base-content">
                      {c.displayName}
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[10px] text-base-content/45">
                      {fmt.num(c.ordersCount)} прод. · +{fmt.money(c.grossProfit)}
                      {c.marginPct !== null && <> · {c.marginPct.toFixed(0)}%</>}
                    </div>
                  </div>
                  <div className="shrink-0 text-right text-sm font-semibold tabular-nums">
                    {fmt.money(c.revenue)}
                  </div>
                </div>
                <div className="ml-8 mt-1.5 h-[2px] w-[calc(100%-2rem)] overflow-hidden rounded-full bg-black/[0.05]">
                  <div className="h-full bg-base-content/70" style={{ width: `${share}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="mt-5 border-t border-black/[0.05] pt-3 text-right">
        <Link
          to="/customers"
          className="text-[11px] font-semibold uppercase tracking-wider text-base-content/50 hover:text-base-content"
        >
          Усі клієнти →
        </Link>
      </div>
    </section>
  );
}

/* ─────────────────── Top products ─────────────────── */

function TopProducts({
  products,
  loading,
}: {
  products: TopProductDto[];
  loading: boolean;
}) {
  const max = products.length > 0 ? Math.max(...products.map((p) => p.revenue)) : 0;
  return (
    <section className="editorial-card overflow-hidden">
      <div className="flex items-baseline justify-between px-5 pt-5 pb-3 md:px-6 md:pt-6">
        <div>
          <h2 className="editorial-title text-base font-semibold tracking-tight">Топ товари</h2>
          <p className="mt-0.5 text-[11px] uppercase tracking-[0.14em] text-base-content/40">
            За виторгом
          </p>
        </div>
      </div>

      {/* Mobile: card list */}
      <div className="md:hidden">
        {loading ? (
          <div className="flex justify-center py-8">
            <span className="loading loading-spinner text-primary" />
          </div>
        ) : products.length === 0 ? (
          <div className="py-8 text-center text-sm text-base-content/40">Немає даних</div>
        ) : (
          <ul className="divide-y divide-black/[0.05]">
            {products.map((p, i) => {
              const share = max > 0 ? (p.revenue / max) * 100 : 0;
              return (
                <li key={p.goodId} className="px-5 py-3.5">
                  <div className="flex items-baseline gap-3">
                    <span className="w-5 shrink-0 font-mono text-[11px] tabular-nums text-base-content/35">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">
                        {p.name ?? `Товар #${p.goodId}`}
                      </div>
                      <div className="truncate font-mono text-[10px] text-base-content/45">
                        {p.code ?? '—'} · {fmt.num(p.qtty, 2)} шт.
                        {p.marginPct !== null && <> · маржа {p.marginPct.toFixed(1)}%</>}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-sm font-semibold tabular-nums">
                        {fmt.money(p.revenue)}
                      </div>
                      <div className="text-[10px] tabular-nums text-emerald-600">
                        +{fmt.money(p.grossProfit)}
                      </div>
                    </div>
                  </div>
                  <div className="ml-8 mt-2 h-[2px] w-[calc(100%-2rem)] overflow-hidden rounded-full bg-black/[0.05]">
                    <div className="h-full bg-primary" style={{ width: `${share}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Desktop: table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full">
          <thead>
            <tr className="border-b border-black/[0.06] text-[10px] uppercase tracking-[0.14em] text-base-content/45">
              <th className="w-10 py-3 pl-6 text-left font-medium">#</th>
              <th className="py-3 text-left font-medium">Товар</th>
              <th className="py-3 text-left font-medium">Код</th>
              <th className="py-3 text-right font-medium">Кількість</th>
              <th className="py-3 text-right font-medium">Частка</th>
              <th className="py-3 text-right font-medium">Виторг</th>
              <th className="py-3 text-right font-medium">Прибуток</th>
              <th className="py-3 pr-6 text-right font-medium">Маржа</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={8} className="py-8 text-center">
                  <span className="loading loading-spinner text-primary" />
                </td>
              </tr>
            )}
            {!loading &&
              products.map((p, i) => {
                const share = max > 0 ? (p.revenue / max) * 100 : 0;
                return (
                  <tr
                    key={p.goodId}
                    className="border-b border-black/[0.04] transition-colors hover:bg-black/[0.02]"
                  >
                    <td className="py-3 pl-6 font-mono text-[11px] tabular-nums text-base-content/35">
                      {String(i + 1).padStart(2, '0')}
                    </td>
                    <td className="py-3 pr-4 text-sm font-medium">
                      {p.name ?? `Товар #${p.goodId}`}
                    </td>
                    <td className="py-3 pr-4 font-mono text-[11px] text-base-content/50">
                      {p.code ?? '—'}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono text-[11px] tabular-nums text-base-content/70">
                      {fmt.num(p.qtty, 2)}
                    </td>
                    <td className="py-3 pr-4">
                      <div className="ml-auto h-[3px] w-24 overflow-hidden rounded-full bg-black/[0.05]">
                        <div className="h-full bg-primary" style={{ width: `${share}%` }} />
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-right text-sm font-semibold tabular-nums">
                      {fmt.money(p.revenue)}
                    </td>
                    <td className="py-3 pr-4 text-right text-sm font-semibold tabular-nums text-emerald-600">
                      {fmt.money(p.grossProfit)}
                    </td>
                    <td className="py-3 pr-6 text-right font-mono text-[11px] tabular-nums text-base-content/60">
                      {p.marginPct !== null ? p.marginPct.toFixed(1) + '%' : '—'}
                    </td>
                  </tr>
                );
              })}
            {!loading && products.length === 0 && (
              <tr>
                <td colSpan={8} className="py-8 text-center text-sm text-base-content/40">
                  Немає даних
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ─────────────────── Helpers ─────────────────── */

function bucketLabel(b: 'hour' | 'day' | 'week' | 'month'): string {
  return b === 'hour'
    ? 'по годинах'
    : b === 'day'
      ? 'по днях'
      : b === 'week'
        ? 'по тижнях'
        : 'по місяцях';
}

/* ─────────────────── Editorial local styles ─────────────────── */

function EditorialStyles() {
  return (
    <style>{`
      .editorial-card {
        background: #ffffff;
        border-radius: 20px;
        border: 1px solid rgba(15, 23, 42, 0.06);
        box-shadow: 0 1px 0 rgba(15, 23, 42, 0.02);
      }
      .editorial-title {
        font-family: 'Fraunces', 'Source Serif Pro', 'Cormorant Garamond', 'Georgia', 'Times New Roman', serif;
        font-feature-settings: 'ss01', 'cv02', 'cv11';
        letter-spacing: -0.01em;
      }
    `}</style>
  );
}
