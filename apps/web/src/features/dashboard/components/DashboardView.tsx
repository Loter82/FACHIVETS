import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { AreaChart, type CustomTooltipProps } from '@tremor/react';
import type {
  DashboardKpiDto,
  DashboardPeriod,
  RevenueTimelineResponse,
  TopCustomerDto,
  TopProductDto,
} from '@unipro-crm/shared-types';
import { fmt } from '@/shared/lib/format';

/* ─────────────────── Public props ─────────────────── */

export const PERIODS: Array<{ value: DashboardPeriod; label: string }> = [
  { value: 'today', label: 'Сьогодні' },
  { value: 'week', label: 'Тиждень' },
  { value: 'month', label: 'Місяць' },
  { value: 'quarter', label: 'Квартал' },
  { value: 'year', label: 'Рік' },
  { value: 'all', label: 'Весь час' },
  { value: 'custom', label: 'Свій' },
];

export interface CustomRangeProps {
  today: string;
  monthValue: string;
  customFrom: string;
  customTo: string;
  onMonthChange: (v: string) => void;
  onFromChange: (v: string) => void;
  onToChange: (v: string) => void;
}

export interface DashboardViewProps {
  userName: string;
  period: DashboardPeriod;
  onPeriodChange: (p: DashboardPeriod) => void;
  showCustomRange: boolean;
  customRange: CustomRangeProps;
  loading: boolean;
  kpi: DashboardKpiDto | undefined;
  timeline: RevenueTimelineResponse | undefined;
  topCustomers: TopCustomerDto[];
  topProducts: TopProductDto[];
  onOpenCustomers: () => void;
}

/* ─────────────────── View ─────────────────── */

export function DashboardView(props: DashboardViewProps) {
  const {
    userName,
    period,
    onPeriodChange,
    showCustomRange,
    customRange,
    loading,
    kpi,
    timeline,
    topCustomers,
    topProducts,
    onOpenCustomers,
  } = props;

  const periodLabel = PERIODS.find((p) => p.value === period)?.label ?? '';

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-neutral-500">
            Uniboost · звіт за період
          </p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-neutral-900 md:text-2xl">
            Доброго дня, {userName}
          </h1>
        </div>
        <PeriodTabs value={period} onChange={onPeriodChange} />
      </header>

      {showCustomRange && <CustomRangePicker {...customRange} />}

      {/* Signature: receipt-tape hero */}
      <ReceiptHero periodLabel={periodLabel} kpi={kpi} loading={loading} />

      {/* Quiet metric strip */}
      <MetricStrip kpi={kpi} loading={loading} onOpenCustomers={onOpenCustomers} />

      {/* Revenue chart */}
      <RevenueChartSection timeline={timeline} loading={loading} />

      {/* Two-column bottom */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <TopProductsSection products={topProducts} loading={loading} className="lg:col-span-7" />
        <TopCustomersSection
          customers={topCustomers}
          loading={loading}
          onOpenAll={onOpenCustomers}
          className="lg:col-span-5"
        />
      </div>
    </div>
  );
}

/* ─────────────────── Period tabs (custom segmented) ─────────────────── */

function PeriodTabs({
  value,
  onChange,
}: {
  value: DashboardPeriod;
  onChange: (p: DashboardPeriod) => void;
}) {
  return (
    <nav className="-mx-4 overflow-x-auto px-4 md:mx-0 md:overflow-visible md:px-0" aria-label="Період">
      <div className="inline-flex w-max items-center gap-x-0 border border-neutral-200 bg-white p-[3px]">
        {PERIODS.map((p) => {
          const active = p.value === value;
          return (
            <button
              key={p.value}
              type="button"
              onClick={() => onChange(p.value)}
              className={`px-3 py-1.5 text-[13px] font-medium transition-colors ${
                active
                  ? 'bg-neutral-900 text-white'
                  : 'text-neutral-500 hover:text-neutral-900'
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/* ─────────────────── Custom range ─────────────────── */

function CustomRangePicker({
  today,
  monthValue,
  customFrom,
  customTo,
  onMonthChange,
  onFromChange,
  onToChange,
}: CustomRangeProps) {
  return (
    <div className="flex flex-col gap-3 border border-neutral-200 bg-white p-3 md:flex-row md:items-center md:gap-6 md:p-4">
      <label className="flex items-center gap-2">
        <span className="font-mono text-[11px] uppercase tracking-wider text-neutral-500">
          Місяць
        </span>
        <input
          type="month"
          value={monthValue}
          max={today.slice(0, 7)}
          onChange={(e) => onMonthChange(e.target.value)}
          className="h-9 border border-neutral-200 bg-white px-2 font-mono text-sm tabular-nums focus:border-neutral-900 focus:outline-none"
        />
      </label>
      <div className="hidden h-6 w-px bg-neutral-200 md:block" />
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[11px] uppercase tracking-wider text-neutral-500">
          Діапазон
        </span>
        <input
          type="date"
          value={customFrom}
          max={customTo || today}
          onChange={(e) => onFromChange(e.target.value)}
          className="h-9 border border-neutral-200 bg-white px-2 font-mono text-sm tabular-nums focus:border-neutral-900 focus:outline-none"
        />
        <span className="text-neutral-400">—</span>
        <input
          type="date"
          value={customTo}
          min={customFrom}
          max={today}
          onChange={(e) => onToChange(e.target.value)}
          className="h-9 border border-neutral-200 bg-white px-2 font-mono text-sm tabular-nums focus:border-neutral-900 focus:outline-none"
        />
      </div>
    </div>
  );
}

/* ─────────────────── Receipt hero (signature) ─────────────────── */

function ReceiptHero({
  periodLabel,
  kpi,
  loading,
}: {
  periodLabel: string;
  kpi: DashboardKpiDto | undefined;
  loading: boolean;
}) {
  const retail = kpi?.retailRevenue ?? 0;
  const wholesale = kpi?.wholesaleRevenue ?? 0;
  const returns = kpi?.returnsSum ?? 0;
  const total = retail + wholesale;
  const netRevenue = kpi?.revenue ?? 0;
  const cogs = kpi?.cogs ?? 0;
  const grossProfit = kpi?.grossProfit ?? 0;
  const marginPct = kpi?.marginPct;
  const revDelta = kpi ? fmt.delta(kpi.revenue, kpi.revenuePrev) : null;

  const fromDate = kpi?.from ? new Date(kpi.from) : null;
  const toDate = kpi?.to ? new Date(kpi.to) : null;
  const dateRange =
    fromDate && toDate
      ? `${fmt.date(fromDate.toISOString())} — ${fmt.date(new Date(toDate.getTime() - 1).toISOString())}`
      : null;

  return (
    <section aria-label="Звіт за період" className="relative">
      {/* Top perforated edge */}
      <Perforation />
      <div className="border-x border-neutral-900/10 bg-white px-5 py-6 md:px-8 md:py-8">
        {/* Report meta row */}
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-dashed border-neutral-300 pb-3 font-mono text-[11px] uppercase tracking-[0.14em] text-neutral-500">
          <span>
            звіт · <span className="text-neutral-900">{periodLabel}</span>
          </span>
          {dateRange && <span className="tabular-nums">{dateRange}</span>}
          {kpi && (
            <span>
              <span className="text-neutral-900 tabular-nums">{fmt.num(kpi.ordersCount)}</span>{' '}
              продажів · <span className="text-neutral-900 tabular-nums">{fmt.num(kpi.uniqueCustomers)}</span>{' '}
              клієнтів
            </span>
          )}
        </div>

        {/* Hero revenue */}
        <div className="mt-5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-3">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-neutral-500">
              виторг
            </div>
            {loading ? (
              <div className="mt-1 h-11 w-64 animate-pulse bg-neutral-100" />
            ) : (
              <div className="mt-1 font-mono text-[34px] font-semibold leading-none tracking-tight text-neutral-900 tabular-nums md:text-[44px]">
                {fmt.money(kpi?.revenue ?? 0)}
              </div>
            )}
          </div>
          <div className="text-right">
            <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-neutral-500">
              vs попередній
            </div>
            {loading ? (
              <div className="mt-1 h-6 w-28 animate-pulse bg-neutral-100" />
            ) : (
              <InlineDelta delta={revDelta} previousMoney={kpi?.revenuePrev ?? null} />
            )}
          </div>
        </div>

        {/* Itemized breakdown */}
        <ul className="mt-6 space-y-2 font-mono text-[13px] tabular-nums text-neutral-900 md:text-sm">
          <ReceiptLine
            label="роздріб · чек"
            value={retail}
            share={total > 0 ? (retail / total) * 100 : null}
            loading={loading}
          />
          <ReceiptLine
            label="опт · видаткова"
            value={wholesale}
            share={total > 0 ? (wholesale / total) * 100 : null}
            loading={loading}
          />
          <ReceiptLine
            label="повернення"
            value={-returns}
            share={total > 0 ? -(returns / total) * 100 : null}
            loading={loading}
            negative
          />
        </ul>

        {/* Rule + net */}
        <hr className="my-3 border-t border-dashed border-neutral-300" />
        <ul className="space-y-2 font-mono text-[13px] tabular-nums text-neutral-900 md:text-sm">
          <ReceiptLine label="чистий виторг" value={netRevenue} strong loading={loading} />
          <ReceiptLine label="собівартість" value={-cogs} loading={loading} negative />
        </ul>
        <hr className="my-3 border-t border-neutral-900" />
        <div className="flex items-baseline justify-between font-mono">
          <span className="text-[13px] uppercase tracking-[0.14em] text-neutral-900 md:text-sm">
            прибуток
          </span>
          <div className="flex items-baseline gap-3">
            {loading ? (
              <div className="h-6 w-32 animate-pulse bg-neutral-100" />
            ) : (
              <>
                <span className="text-lg font-semibold tabular-nums text-neutral-900 md:text-xl">
                  {fmt.money(grossProfit)}
                </span>
                <span
                  className={`text-[12px] tabular-nums ${
                    marginPct !== null && marginPct !== undefined && marginPct >= 0
                      ? 'text-emerald-700'
                      : 'text-neutral-500'
                  }`}
                >
                  маржа {marginPct !== null && marginPct !== undefined ? `${marginPct.toFixed(1)}%` : '—'}
                </span>
              </>
            )}
          </div>
        </div>
      </div>
      {/* Bottom perforated edge */}
      <Perforation />
    </section>
  );
}

function ReceiptLine({
  label,
  value,
  share,
  loading,
  strong,
  negative,
}: {
  label: string;
  value: number;
  share?: number | null;
  loading: boolean;
  strong?: boolean;
  negative?: boolean;
}) {
  return (
    <li className="flex items-baseline justify-between gap-4">
      <span
        className={`uppercase tracking-[0.08em] ${
          strong ? 'text-neutral-900' : 'text-neutral-600'
        }`}
      >
        {label}
      </span>
      <span className="flex-1 self-end border-b border-dotted border-neutral-300" aria-hidden />
      {loading ? (
        <span className="inline-block h-4 w-24 animate-pulse bg-neutral-100" />
      ) : (
        <span
          className={`shrink-0 tabular-nums ${
            negative ? 'text-rose-700' : strong ? 'font-semibold text-neutral-900' : 'text-neutral-900'
          }`}
        >
          {value < 0 ? `−${fmt.money(-value)}` : fmt.money(value)}
        </span>
      )}
      {share !== null && share !== undefined && !loading && (
        <span className="w-14 shrink-0 text-right text-neutral-500 tabular-nums">
          {share >= 0 ? share.toFixed(1) : `−${Math.abs(share).toFixed(1)}`}%
        </span>
      )}
    </li>
  );
}

function Perforation() {
  return (
    <svg
      viewBox="0 0 240 4"
      preserveAspectRatio="none"
      className="block h-1 w-full text-neutral-400"
      aria-hidden
    >
      <line
        x1="0"
        y1="2"
        x2="240"
        y2="2"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray="3 4"
        strokeLinecap="round"
      />
    </svg>
  );
}

/* ─────────────────── Inline delta ─────────────────── */

function InlineDelta({
  delta,
  previousMoney,
}: {
  delta: { value: number; positive: boolean } | null;
  previousMoney: number | null;
}) {
  if (!delta) {
    return <div className="mt-1 font-mono text-[11px] text-neutral-500">—</div>;
  }
  const arrow = delta.value === 0 ? '—' : delta.positive ? '↑' : '↓';
  const color =
    delta.value === 0
      ? 'text-neutral-500'
      : delta.positive
        ? 'text-emerald-700'
        : 'text-rose-700';
  return (
    <div className="mt-1 flex flex-col items-end font-mono">
      <span className={`text-sm font-semibold tabular-nums ${color}`}>
        {arrow} {Math.abs(delta.value).toFixed(1)}%
      </span>
      {previousMoney !== null && (
        <span className="text-[11px] tabular-nums text-neutral-500">
          було {fmt.money(previousMoney)}
        </span>
      )}
    </div>
  );
}

/* ─────────────────── Metric strip ─────────────────── */

function MetricStrip({
  kpi,
  loading,
  onOpenCustomers,
}: {
  kpi: DashboardKpiDto | undefined;
  loading: boolean;
  onOpenCustomers: () => void;
}) {
  return (
    <div className="grid grid-cols-2 border border-neutral-200 bg-white md:grid-cols-4">
      <MetricCell
        label="Продажі"
        value={kpi ? fmt.num(kpi.ordersCount) : '—'}
        delta={kpi ? fmt.delta(kpi.ordersCount, kpi.ordersCountPrev) : null}
        hint={kpi ? `сер. чек ${fmt.money(kpi.avgCheck)}` : undefined}
        loading={loading}
        divider="r"
      />
      <MetricCell
        label="Клієнти"
        value={kpi ? fmt.num(kpi.uniqueCustomers) : '—'}
        delta={kpi ? fmt.delta(kpi.uniqueCustomers, kpi.uniqueCustomersPrev) : null}
        hint="хто і на скільки купив"
        loading={loading}
        onClick={onOpenCustomers}
        divider="r"
      />
      <MetricCell
        label="Середній чек"
        value={kpi ? fmt.money(kpi.avgCheck) : '—'}
        delta={kpi ? fmt.delta(kpi.avgCheck, kpi.avgCheckPrev) : null}
        loading={loading}
        divider="r"
      />
      <MetricCell
        label="Одиниць продано"
        value={kpi ? fmt.num(kpi.itemsSold) : '—'}
        delta={null}
        loading={loading}
      />
    </div>
  );
}

function MetricCell({
  label,
  value,
  delta,
  hint,
  loading,
  onClick,
  divider,
}: {
  label: string;
  value: string;
  delta: { value: number; positive: boolean } | null;
  hint?: string;
  loading: boolean;
  onClick?: () => void;
  divider?: 'r';
}) {
  const clickable = !!onClick;
  const Wrapper: React.ElementType = clickable ? 'button' : 'div';
  return (
    <Wrapper
      type={clickable ? 'button' : undefined}
      onClick={onClick}
      className={`group flex flex-col justify-between p-4 text-left transition-colors md:p-5 ${
        divider === 'r' ? 'border-b border-neutral-200 md:border-b-0 md:border-r' : ''
      } ${
        clickable
          ? 'cursor-pointer hover:bg-neutral-50 focus:outline-none focus-visible:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-neutral-900/20'
          : ''
      }`}
    >
      <div className="flex items-center gap-1.5">
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-neutral-500">
          {label}
        </span>
        {clickable && (
          <span className="font-mono text-[10px] text-neutral-400 group-hover:text-neutral-600">
            ↗
          </span>
        )}
      </div>
      {loading ? (
        <div className="mt-3 h-7 w-24 animate-pulse bg-neutral-100" />
      ) : (
        <div className="mt-2 font-mono text-xl font-semibold tabular-nums text-neutral-900 md:text-2xl">
          {value}
        </div>
      )}
      <div className="mt-1.5 flex items-baseline justify-between gap-2 font-mono text-[11px] tabular-nums">
        {delta && !loading ? (
          <span
            className={
              delta.value === 0
                ? 'text-neutral-500'
                : delta.positive
                  ? 'text-emerald-700'
                  : 'text-rose-700'
            }
          >
            {delta.value === 0 ? '—' : delta.positive ? '↑' : '↓'}{' '}
            {Math.abs(delta.value).toFixed(1)}%
          </span>
        ) : (
          <span aria-hidden />
        )}
        {hint && <span className="truncate text-neutral-400">{hint}</span>}
      </div>
    </Wrapper>
  );
}

/* ─────────────────── Revenue chart ─────────────────── */

function RevenueChartSection({
  timeline,
  loading,
}: {
  timeline: RevenueTimelineResponse | undefined;
  loading: boolean;
}) {
  const chartData = useMemo(() => {
    if (!timeline) return [] as Array<{ date: string; Виторг: number; Продажі: number }>;
    return timeline.points.map((p) => ({
      date: formatTick(p.date, timeline.bucket),
      Виторг: p.revenue,
      Продажі: p.ordersCount,
    }));
  }, [timeline]);

  return (
    <section aria-label="Динаміка виторгу" className="border border-neutral-200 bg-white">
      <header className="flex items-baseline justify-between border-b border-neutral-100 px-5 py-4 md:px-6">
        <h2 className="text-base font-semibold tracking-tight text-neutral-900">Динаміка виторгу</h2>
        <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-neutral-500">
          {timeline ? `${bucketLabel(timeline.bucket)} · ${chartData.length} точок` : 'завантаження'}
        </span>
      </header>
      <div className="px-2 py-4 md:px-5">
        {loading ? (
          <div className="h-72 animate-pulse bg-neutral-50" />
        ) : chartData.length > 0 ? (
          <AreaChart
            data={chartData}
            index="date"
            categories={['Виторг']}
            colors={['neutral']}
            valueFormatter={compactMoney}
            customTooltip={ChartTooltip}
            yAxisWidth={64}
            showLegend={false}
            showAnimation
            curveType="linear"
            className="h-72"
            intervalType="preserveStartEnd"
          />
        ) : (
          <div className="flex h-72 items-center justify-center text-sm text-neutral-500">
            Ще нічого не продано за цей період
          </div>
        )}
      </div>
    </section>
  );
}

function ChartTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload?.length) return null;
  const row = payload[0];
  if (!row) return null;
  const value = typeof row.value === 'number' ? row.value : Number(row.value ?? 0);
  const rowPayload = (row.payload ?? {}) as Record<string, unknown>;
  const orders = Number(rowPayload['Продажі'] ?? 0);
  return (
    <div className="border border-neutral-900 bg-white px-3 py-2 shadow-md">
      <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-neutral-500">
        {label}
      </div>
      <div className="mt-1 font-mono text-base font-semibold tabular-nums text-neutral-900">
        {fmt.money(value)}
      </div>
      {orders > 0 && (
        <div className="font-mono text-[11px] tabular-nums text-neutral-500">
          {fmt.num(orders)} продажів
        </div>
      )}
    </div>
  );
}

/* ─────────────────── Top products ─────────────────── */

function TopProductsSection({
  products,
  loading,
  className,
}: {
  products: TopProductDto[];
  loading: boolean;
  className?: string;
}) {
  const max = products.length > 0 ? Math.max(...products.map((p) => p.revenue)) : 0;
  return (
    <section aria-label="Топ товари" className={`border border-neutral-200 bg-white ${className ?? ''}`}>
      <header className="flex items-baseline justify-between border-b border-neutral-100 px-5 py-4 md:px-6">
        <h2 className="text-base font-semibold tracking-tight text-neutral-900">Топ товари</h2>
        <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-neutral-500">
          за виторгом
        </span>
      </header>

      {loading ? (
        <div className="space-y-2 p-5">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-8 w-full animate-pulse bg-neutral-100" />
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="flex h-32 items-center justify-center text-sm text-neutral-500">
          Ще нічого не продано
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <table className="hidden w-full md:table">
            <thead>
              <tr className="border-b border-neutral-100 text-left font-mono text-[10px] uppercase tracking-[0.14em] text-neutral-500">
                <th className="w-10 py-2.5 pl-5 font-medium">#</th>
                <th className="py-2.5 pr-3 font-medium">Товар</th>
                <th className="py-2.5 pr-3 font-medium">Код</th>
                <th className="py-2.5 pr-3 text-right font-medium">К-сть</th>
                <th className="py-2.5 pr-3 font-medium">Частка</th>
                <th className="py-2.5 pr-3 text-right font-medium">Виторг</th>
                <th className="py-2.5 pr-3 text-right font-medium">Прибуток</th>
                <th className="py-2.5 pr-5 text-right font-medium">Маржа</th>
              </tr>
            </thead>
            <tbody className="text-sm">
              {products.map((p, i) => {
                const share = max > 0 ? (p.revenue / max) * 100 : 0;
                return (
                  <tr
                    key={p.goodId}
                    className="border-b border-neutral-50 transition-colors hover:bg-neutral-50/60"
                  >
                    <td className="py-2.5 pl-5 font-mono text-[11px] tabular-nums text-neutral-400">
                      {String(i + 1).padStart(2, '0')}
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-neutral-900">
                      {p.name ?? `Товар #${p.goodId}`}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-neutral-500">
                      {p.code ?? '—'}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-[12px] tabular-nums text-neutral-700">
                      {fmt.num(p.qtty, 2)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="h-[3px] w-20 overflow-hidden bg-neutral-100 md:w-24">
                        <div
                          className="h-full bg-neutral-900"
                          style={{ width: `${share}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-semibold tabular-nums text-neutral-900">
                      {fmt.money(p.revenue)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-emerald-700">
                      +{fmt.money(p.grossProfit)}
                    </td>
                    <td className="py-2.5 pr-5 text-right font-mono text-[12px] tabular-nums text-neutral-500">
                      {p.marginPct !== null ? `${p.marginPct.toFixed(1)}%` : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Mobile list */}
          <ul className="divide-y divide-neutral-100 md:hidden">
            {products.map((p, i) => {
              const share = max > 0 ? (p.revenue / max) * 100 : 0;
              return (
                <li key={p.goodId} className="px-5 py-3">
                  <div className="flex items-baseline gap-3">
                    <span className="w-5 font-mono text-[11px] tabular-nums text-neutral-400">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-neutral-900">
                        {p.name ?? `Товар #${p.goodId}`}
                      </div>
                      <div className="truncate font-mono text-[11px] text-neutral-500">
                        {p.code ?? '—'} · {fmt.num(p.qtty, 2)} шт.
                        {p.marginPct !== null && ` · ${p.marginPct.toFixed(1)}%`}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-sm font-semibold tabular-nums text-neutral-900">
                        {fmt.money(p.revenue)}
                      </div>
                      <div className="font-mono text-[11px] tabular-nums text-emerald-700">
                        +{fmt.money(p.grossProfit)}
                      </div>
                    </div>
                  </div>
                  <div className="ml-8 mt-2 h-[3px] w-[calc(100%-2rem)] overflow-hidden bg-neutral-100">
                    <div className="h-full bg-neutral-900" style={{ width: `${share}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

/* ─────────────────── Top customers ─────────────────── */

function TopCustomersSection({
  customers,
  loading,
  onOpenAll,
  className,
}: {
  customers: TopCustomerDto[];
  loading: boolean;
  onOpenAll: () => void;
  className?: string;
}) {
  const max = customers.length > 0 ? Math.max(...customers.map((c) => c.revenue)) : 0;
  return (
    <section
      aria-label="Топ клієнти"
      className={`border border-neutral-200 bg-white ${className ?? ''}`}
    >
      <header className="flex items-baseline justify-between border-b border-neutral-100 px-5 py-4 md:px-6">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-neutral-900">Топ клієнти</h2>
          <p className="mt-0.5 font-mono text-[11px] uppercase tracking-[0.14em] text-neutral-500">
            топ-10 за виторгом
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenAll}
          className="font-mono text-[11px] font-medium uppercase tracking-wider text-neutral-900 hover:underline"
        >
          Розбивка →
        </button>
      </header>
      {loading ? (
        <div className="space-y-2 p-5">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-8 w-full animate-pulse bg-neutral-100" />
          ))}
        </div>
      ) : customers.length === 0 ? (
        <div className="flex h-32 items-center justify-center text-sm text-neutral-500">
          Ще нічого не продано
        </div>
      ) : (
        <>
          <ul className="divide-y divide-neutral-100">
            {customers.slice(0, 10).map((c, i) => {
              const share = max > 0 ? (c.revenue / max) * 100 : 0;
              return (
                <li key={c.partnerId} className="px-5 py-3 md:px-6">
                  <div className="flex items-baseline gap-3">
                    <span className="w-5 shrink-0 font-mono text-[11px] tabular-nums text-neutral-400">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-neutral-900">
                        {c.displayName}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-neutral-500">
                        {fmt.num(c.ordersCount)} прод. · +{fmt.money(c.grossProfit)}
                        {c.marginPct !== null && ` · ${c.marginPct.toFixed(0)}%`}
                      </div>
                    </div>
                    <div className="shrink-0 font-mono text-sm font-semibold tabular-nums text-neutral-900">
                      {fmt.money(c.revenue)}
                    </div>
                  </div>
                  <div className="ml-8 mt-1.5 h-[2px] w-[calc(100%-2rem)] overflow-hidden bg-neutral-100">
                    <div className="h-full bg-neutral-900" style={{ width: `${share}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="border-t border-neutral-100 px-5 py-3 text-right md:px-6">
            <Link
              to="/customers"
              className="font-mono text-[11px] font-medium uppercase tracking-wider text-neutral-500 hover:text-neutral-900"
            >
              Усі клієнти →
            </Link>
          </div>
        </>
      )}
    </section>
  );
}

/* ─────────────────── Formatting helpers ─────────────────── */

const HOUR_FMT = new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit' });
const DAY_FMT = new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: '2-digit' });
const MONTH_FMT = new Intl.DateTimeFormat('uk-UA', { month: 'short', year: '2-digit' });

function formatTick(iso: string, bucket: 'hour' | 'day' | 'week' | 'month'): string {
  const d = new Date(iso);
  return bucket === 'hour'
    ? HOUR_FMT.format(d)
    : bucket === 'month'
      ? MONTH_FMT.format(d)
      : DAY_FMT.format(d);
}

function bucketLabel(b: 'hour' | 'day' | 'week' | 'month'): string {
  return b === 'hour'
    ? 'по годинах'
    : b === 'day'
      ? 'по днях'
      : b === 'week'
        ? 'по тижнях'
        : 'по місяцях';
}

function compactMoney(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${Math.round(v / 1000)}k`;
  return `${Math.round(v)}`;
}
