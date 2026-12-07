import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AreaChart, type CustomTooltipProps } from '@tremor/react';
import type {
  DashboardKpiDto,
  DashboardPeriod,
  DashboardSyncSummary,
  RevenueTimelinePoint,
  RevenueTimelineResponse,
  TopCustomerDto,
  TopProductDto,
} from '@unipro-crm/shared-types';
import { fmt } from '@/shared/lib/format';
import { profitColor, signedProfit } from '@/shared/lib/profit';

/* ─────────────────── Public API ─────────────────── */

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
  /** Стан синхронізації з Unipro. */
  syncSummary: DashboardSyncSummary | undefined;
  syncLoading: boolean;
  /** Чи має користувач право запускати повний синк (OWNER/ADMIN). */
  canTriggerSync: boolean;
  /** Мутація «Оновити зараз» — pending. */
  triggeringSync: boolean;
  onTriggerSync: () => void;
  onSwitchStyle: () => void;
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
    syncSummary,
    syncLoading,
    canTriggerSync,
    triggeringSync,
    onTriggerSync,
    onSwitchStyle,
  } = props;
  const periodLabel = PERIODS.find((p) => p.value === period)?.label ?? '';

  return (
    <div className="space-y-4 pb-10 font-sans text-neutral-900">
      {/* Header */}
      <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <div className="text-[13px] text-neutral-500">
            Доброго дня, {userName}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <div className="text-lg font-semibold text-neutral-900">
              Огляд · {periodLabel}
            </div>
            <SyncChip
              summary={syncSummary}
              loading={syncLoading}
              canTrigger={canTriggerSync}
              triggering={triggeringSync}
              onTrigger={onTriggerSync}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onSwitchStyle} className="btn btn-sm btn-outline rounded-full">
            Новий вигляд
          </button>
          <PeriodTabs value={period} onChange={onPeriodChange} />
        </div>
      </header>

      {showCustomRange && <CustomRangePicker {...customRange} />}

      {/* Hero: revenue */}
      <HeroCard
        kpi={kpi}
        timeline={timeline}
        loading={loading}
        periodLabel={periodLabel}
      />

      {/* Row: profit (accent) + orders (white) */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <ProfitCard kpi={kpi} loading={loading} />
        <MetricCard
          label="продажі"
          value={kpi?.ordersCount}
          format={fmt.num}
          delta={kpi ? fmt.delta(kpi.ordersCount, kpi.ordersCountPrev) : null}
          hint={kpi ? `сер. чек ${fmt.money(kpi.avgCheck)}` : undefined}
          loading={loading}
        />
      </div>

      {/* Row: clients (clickable) + items + returns */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <MetricCard
          label="клієнти"
          value={kpi?.uniqueCustomers}
          format={fmt.num}
          delta={kpi ? fmt.delta(kpi.uniqueCustomers, kpi.uniqueCustomersPrev) : null}
          hint="хто і на скільки купив"
          onClick={onOpenCustomers}
          loading={loading}
        />
        <MetricCard
          label="одиниць"
          value={kpi?.itemsSold}
          format={fmt.num}
          delta={null}
          hint="товарів продано"
          loading={loading}
        />
        <MetricCard
          label="повернень"
          value={kpi?.returnsSum}
          format={fmt.money}
          delta={null}
          hint={
            kpi && kpi.revenue > 0
              ? `${((kpi.returnsSum / kpi.revenue) * 100).toFixed(1)}% від виторгу`
              : undefined
          }
          negative
          loading={loading}
        />
      </div>

      {/* Sales structure */}
      <SalesStructureCard kpi={kpi} loading={loading} />

      {/* Revenue chart */}
      <RevenueChartCard timeline={timeline} loading={loading} />

      {/* Top customers + top products */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <TopCustomersCard
          customers={topCustomers}
          loading={loading}
          onOpenAll={onOpenCustomers}
        />
        <TopProductsCard products={topProducts} loading={loading} />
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
    <>
      {/* Mobile: native select — гарантовано влазить у 320px і використовує
          системний picker (звичний UX). */}
      <div className="relative md:hidden">
        <select
          aria-label="Період"
          value={value}
          onChange={(e) => onChange(e.target.value as DashboardPeriod)}
          className="h-10 w-full appearance-none rounded-full border border-neutral-200 bg-white px-4 pr-10 text-sm font-medium text-neutral-900 shadow-sm focus:outline-none focus:ring-2 focus:ring-purple-500/40"
        >
          {PERIODS.map((p) => (
            <option key={p.value} value={p.value}>
              Період: {p.label}
            </option>
          ))}
        </select>
        <svg
          className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </div>

      {/* Desktop: segmented pills */}
      <nav
        aria-label="Період"
        className="hidden overflow-x-auto md:block md:overflow-visible"
      >
        <div className="inline-flex w-max items-center rounded-full border border-neutral-200 bg-white p-1 shadow-sm">
          {PERIODS.map((p) => {
            const active = p.value === value;
            return (
              <button
                key={p.value}
                type="button"
                onClick={() => onChange(p.value)}
                className={`rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-neutral-900 text-white shadow-sm'
                    : 'text-neutral-500 hover:text-neutral-900'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </nav>
    </>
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
    <div className="flex flex-col gap-3 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm md:flex-row md:items-center md:gap-6">
      <label className="flex items-center gap-2">
        <span className="font-mono text-[11px] uppercase tracking-wider text-neutral-500">
          Місяць
        </span>
        <input
          type="month"
          value={monthValue}
          max={today.slice(0, 7)}
          onChange={(e) => onMonthChange(e.target.value)}
          className="h-9 rounded-lg border border-neutral-200 bg-white px-2 font-mono text-sm tabular-nums focus:border-neutral-900 focus:outline-none"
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
          className="h-9 rounded-lg border border-neutral-200 bg-white px-2 font-mono text-sm tabular-nums focus:border-neutral-900 focus:outline-none"
        />
        <span className="text-neutral-400">—</span>
        <input
          type="date"
          value={customTo}
          min={customFrom}
          max={today}
          onChange={(e) => onToChange(e.target.value)}
          className="h-9 rounded-lg border border-neutral-200 bg-white px-2 font-mono text-sm tabular-nums focus:border-neutral-900 focus:outline-none"
        />
      </div>
    </div>
  );
}

/* ─────────────────── Hero card (gradient signature) ─────────────────── */

function HeroCard({
  kpi,
  timeline,
  loading,
  periodLabel,
}: {
  kpi: DashboardKpiDto | undefined;
  timeline: RevenueTimelineResponse | undefined;
  loading: boolean;
  periodLabel: string;
}) {
  const delta = kpi ? fmt.delta(kpi.revenue, kpi.revenuePrev) : null;
  const prevMoney = kpi?.revenuePrev;

  return (
    <section
      aria-label="Виторг"
      className="relative overflow-hidden rounded-[28px] p-6 text-white md:p-8"
      style={{
        background:
          'radial-gradient(ellipse at 30% 20%, rgba(196,181,253,0.9) 0%, transparent 55%), ' +
          'radial-gradient(ellipse at 85% 80%, rgba(147,197,253,0.8) 0%, transparent 55%), ' +
          'linear-gradient(135deg, #6366F1 0%, #8B5CF6 60%, #A855F7 100%)',
      }}
    >
      {/* Decorative blurs */}
      <div className="pointer-events-none absolute -right-16 -top-10 h-52 w-52 rounded-full bg-white/10 blur-md" />
      <div className="pointer-events-none absolute -bottom-16 -left-10 h-40 w-40 rounded-full bg-fuchsia-400/30 blur-md" />

      <div className="relative">
        <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-white/80">
          виторг · {periodLabel.toLowerCase()}
        </div>

        <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-2">
          {loading ? (
            <div className="h-11 w-60 animate-pulse rounded-lg bg-white/15 md:h-14 md:w-72" />
          ) : (
            <div className="font-mono text-5xl font-bold leading-none tracking-tight tabular-nums md:text-6xl">
              <AnimatedNumber value={kpi?.revenue ?? 0} format={fmt.money} />
            </div>
          )}
          {delta && !loading && (
            <div className="font-mono inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-1 text-xs font-medium backdrop-blur-sm">
              <span>{delta.value === 0 ? '—' : delta.positive ? '▲' : '▼'}</span>
              {Math.abs(delta.value).toFixed(1)}%
            </div>
          )}
        </div>

        {!loading && (
          <div className="mt-2 text-[13px] text-white/80">
            {prevMoney !== null && prevMoney !== undefined ? (
              <>
                Попередній період:{' '}
                <span className="font-mono tabular-nums">{fmt.money(prevMoney)}</span>
                {delta && (
                  <>
                    {' '}·{' '}
                    {delta.positive
                      ? `на ${Math.abs(delta.value).toFixed(1)}% більше`
                      : delta.value === 0
                        ? 'без змін'
                        : `на ${Math.abs(delta.value).toFixed(1)}% менше`}
                  </>
                )}
              </>
            ) : (
              <>Немає з чим порівняти — цей період поки що унікальний.</>
            )}
          </div>
        )}

        {/* Mini bars */}
        <div className="mt-7">
          <div className="mb-2 flex items-center justify-between font-mono text-[10px] uppercase tracking-widest text-white/60">
            <span>{timeline ? bucketLabel(timeline.bucket) : ''}</span>
            {timeline && timeline.points.length > 0 && (
              <span className="text-emerald-200">
                ↑ середнє {compactMoney(avg(timeline.points))}
              </span>
            )}
          </div>
          <MiniBars timeline={timeline} loading={loading} />
        </div>
      </div>
    </section>
  );
}

function MiniBars({
  timeline,
  loading,
}: {
  timeline: RevenueTimelineResponse | undefined;
  loading: boolean;
}) {
  const points = timeline?.points ?? [];
  const max = points.length > 0 ? Math.max(...points.map((p) => p.revenue)) : 1;
  const lastIdx = points.length - 1;

  if (loading) {
    return <div className="h-24 w-full animate-pulse rounded-lg bg-white/10" />;
  }
  if (points.length === 0) {
    return (
      <div className="flex h-24 w-full items-center justify-center text-[11px] uppercase tracking-widest text-white/40">
        немає даних
      </div>
    );
  }

  const labelEvery = Math.max(1, Math.ceil(points.length / 8));
  const bucket = timeline?.bucket ?? 'day';

  return (
    <>
      <div className="flex h-24 items-end justify-between gap-1">
        {points.map((p, i) => {
          const isLast = i === lastIdx;
          const h = max > 0 ? Math.max(4, (p.revenue / max) * 100) : 4;
          return (
            <div
              key={p.date}
              className="flex-1 rounded-t-md transition-transform hover:translate-y-[-2px]"
              title={`${formatTick(p.date, bucket)}: ${fmt.money(p.revenue)}`}
              style={{
                height: `${h}%`,
                background: isLast
                  ? 'linear-gradient(180deg, #ffffff 0%, #f0abfc 100%)'
                  : 'linear-gradient(180deg, rgba(255,255,255,0.65), rgba(255,255,255,0.35))',
              }}
            />
          );
        })}
      </div>
      <div className="mt-2 flex justify-between font-mono text-[10px] text-white/60">
        {points.map((p, i) => {
          const isLast = i === lastIdx;
          const show = isLast || i % labelEvery === 0;
          return (
            <span
              key={p.date}
              className={`flex-1 text-center ${
                isLast ? 'font-semibold text-white' : ''
              } ${show ? '' : 'opacity-0'}`}
            >
              {show ? formatTick(p.date, bucket) : '·'}
            </span>
          );
        })}
      </div>
    </>
  );
}

/* ─────────────────── Profit card (emerald accent) ─────────────────── */

function ProfitCard({
  kpi,
  loading,
}: {
  kpi: DashboardKpiDto | undefined;
  loading: boolean;
}) {
  const delta = kpi ? fmt.delta(kpi.grossProfit, kpi.grossProfitPrev) : null;
  const marginDelta =
    kpi && kpi.marginPct !== null && kpi.marginPctPrev !== null
      ? kpi.marginPct - kpi.marginPctPrev
      : null;

  return (
    <section
      aria-label="Прибуток"
      className="relative overflow-hidden rounded-[24px] p-6 text-white"
      style={{
        background: 'linear-gradient(135deg, #10B981 0%, #059669 100%)',
      }}
    >
      <div className="pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full bg-white/15 blur-md" />
      <div className="relative">
        <div className="flex items-baseline justify-between">
          <div className="font-mono text-[11px] uppercase tracking-[0.18em] text-white/80">
            прибуток
          </div>
          {delta && !loading && (
            <div className="font-mono inline-flex items-center gap-1 rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-medium backdrop-blur-sm">
              <span>{delta.value === 0 ? '—' : delta.positive ? '▲' : '▼'}</span>
              {Math.abs(delta.value).toFixed(1)}%
            </div>
          )}
        </div>
        {loading ? (
          <div className="mt-3 h-9 w-40 animate-pulse rounded-lg bg-white/15" />
        ) : (
          <div className="mt-3 font-mono text-4xl font-bold tabular-nums leading-none tracking-tight">
            <AnimatedNumber value={kpi?.grossProfit ?? 0} format={fmt.money} />
          </div>
        )}
        <div className="mt-3 flex items-baseline justify-between">
          <div className="text-[12px] text-emerald-50">
            маржа{' '}
            <span className="font-mono font-semibold tabular-nums">
              {kpi?.marginPct !== null && kpi?.marginPct !== undefined
                ? `${kpi.marginPct.toFixed(1)}%`
                : '—'}
            </span>
            {marginDelta !== null && (
              <>
                {' '}·{' '}
                <span
                  className={
                    marginDelta >= 0 ? 'text-emerald-100' : 'text-rose-200'
                  }
                >
                  {marginDelta >= 0 ? '+' : ''}
                  {marginDelta.toFixed(1)}pp
                </span>
              </>
            )}
          </div>
          {kpi && (
            <div className="font-mono text-[11px] tabular-nums text-emerald-50/80">
              собів. {fmt.money(kpi.cogs)}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/* ─────────────────── Metric card (white) ─────────────────── */

function MetricCard({
  label,
  value,
  format,
  delta,
  hint,
  loading,
  onClick,
  negative,
}: {
  label: string;
  value: number | null | undefined;
  format: (v: number) => string;
  delta: { value: number; positive: boolean } | null;
  hint?: string;
  loading: boolean;
  onClick?: () => void;
  negative?: boolean;
}) {
  const clickable = !!onClick;
  const Wrapper: React.ElementType = clickable ? 'button' : 'div';
  const hasValue = value !== null && value !== undefined;
  return (
    <Wrapper
      type={clickable ? 'button' : undefined}
      onClick={onClick}
      className={`group flex flex-col justify-between rounded-[24px] border border-neutral-200 bg-white p-5 text-left shadow-sm transition-all ${
        clickable
          ? 'cursor-pointer hover:-translate-y-0.5 hover:border-neutral-300 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/40'
          : ''
      }`}
    >
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-neutral-500">
          {label}
        </span>
        {clickable && (
          <span className="text-purple-500 transition-colors group-hover:text-purple-700">
            ↗
          </span>
        )}
      </div>
      {loading || !hasValue ? (
        <div className="mt-3 h-7 w-24 animate-pulse rounded-lg bg-neutral-100" />
      ) : (
        <div
          className={`mt-3 font-mono text-2xl font-bold tabular-nums tracking-tight ${
            negative ? 'text-rose-600' : 'text-neutral-900'
          }`}
        >
          <AnimatedNumber value={value} format={format} />
        </div>
      )}
      <div className="mt-1 flex items-baseline gap-2 font-mono text-[11px] tabular-nums">
        {delta && !loading ? (
          <span
            className={
              delta.value === 0
                ? 'text-neutral-500'
                : delta.positive
                  ? 'text-emerald-700'
                  : 'text-rose-600'
            }
          >
            {delta.value === 0 ? '—' : delta.positive ? '▲' : '▼'}{' '}
            {Math.abs(delta.value).toFixed(1)}%
          </span>
        ) : (
          <span aria-hidden />
        )}
        {hint && <span className="truncate text-neutral-500">{hint}</span>}
      </div>
    </Wrapper>
  );
}

/* ─────────────────── Sales structure card ─────────────────── */

function SalesStructureCard({
  kpi,
  loading,
}: {
  kpi: DashboardKpiDto | undefined;
  loading: boolean;
}) {
  const retail = kpi?.retailRevenue ?? 0;
  const wholesale = kpi?.wholesaleRevenue ?? 0;
  const returns = kpi?.returnsSum ?? 0;
  const total = retail + wholesale;
  const retailPct = total > 0 ? (retail / total) * 100 : 0;
  const wholesalePct = total > 0 ? (wholesale / total) * 100 : 0;
  const returnsPct = total > 0 ? (returns / total) * 100 : 0;

  return (
    <section
      aria-label="Структура продажів"
      className="rounded-[24px] border border-neutral-200 bg-white p-5 shadow-sm md:p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-neutral-900">
            Звідки прийшли гроші
          </h2>
          <div className="mt-0.5 font-mono text-[11px] uppercase tracking-widest text-neutral-500">
            роздріб · опт · повернення
          </div>
        </div>
        {!loading && total > 0 && (
          <div className="text-right">
            <div className="font-mono text-[10px] uppercase tracking-widest text-neutral-500">
              разом
            </div>
            <div className="font-mono text-sm font-semibold tabular-nums">
              {fmt.money(total)}
            </div>
          </div>
        )}
      </div>

      {/* Bar */}
      <div className="mt-4">
        {loading ? (
          <div className="h-3 w-full animate-pulse rounded-full bg-neutral-100" />
        ) : total > 0 ? (
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-neutral-100">
            <div
              className="h-full transition-all"
              style={{
                width: `${retailPct}%`,
                background: 'linear-gradient(90deg, #8B5CF6, #6366F1)',
              }}
              title={`Роздріб: ${retailPct.toFixed(1)}%`}
            />
            <div
              className="h-full transition-all"
              style={{
                width: `${wholesalePct}%`,
                background: 'linear-gradient(90deg, #10B981, #059669)',
              }}
              title={`Опт: ${wholesalePct.toFixed(1)}%`}
            />
          </div>
        ) : (
          <div className="h-3 w-full rounded-full bg-neutral-100" />
        )}
      </div>

      {/* Legend rows */}
      <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
        <StructureRow
          colorClass="bg-gradient-to-r from-purple-500 to-indigo-500"
          label="Роздріб"
          sublabel={`${fmt.num(kpi?.retailOrders ?? 0)} прод. · чек РРО`}
          value={fmt.money(retail)}
          share={retailPct}
          loading={loading}
        />
        <StructureRow
          colorClass="bg-gradient-to-r from-emerald-500 to-emerald-600"
          label="Опт"
          sublabel={`${fmt.num(kpi?.wholesaleOrders ?? 0)} прод. · видаткова`}
          value={fmt.money(wholesale)}
          share={wholesalePct}
          loading={loading}
        />
        <StructureRow
          colorClass="bg-rose-400"
          label="Повернення"
          sublabel={
            total > 0 ? `${returnsPct.toFixed(1)}% від виторгу` : '—'
          }
          value={fmt.money(returns)}
          share={returnsPct}
          loading={loading}
          negative
        />
      </div>
    </section>
  );
}

function StructureRow({
  colorClass,
  label,
  sublabel,
  value,
  share,
  loading,
  negative,
}: {
  colorClass: string;
  label: string;
  sublabel: string;
  value: string;
  share: number;
  loading: boolean;
  negative?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 rounded-2xl bg-neutral-50/50 px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className={`h-2 w-2 shrink-0 rounded-full ${colorClass}`} />
          <span className="text-[13px] font-medium text-neutral-900">{label}</span>
        </div>
        <div className="mt-1 truncate font-mono text-[11px] text-neutral-500">
          {sublabel}
        </div>
      </div>
      <div className="shrink-0 text-right">
        {loading ? (
          <div className="h-5 w-20 animate-pulse rounded bg-neutral-100" />
        ) : (
          <>
            <div
              className={`font-mono text-sm font-semibold tabular-nums ${
                negative ? 'text-rose-600' : 'text-neutral-900'
              }`}
            >
              {negative && share > 0 ? '−' : ''}
              {value}
            </div>
            <div className="font-mono text-[10px] tabular-nums text-neutral-500">
              {share.toFixed(1)}%
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ─────────────────── Revenue chart card ─────────────────── */

function RevenueChartCard({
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
    <section
      aria-label="Динаміка виторгу"
      className="rounded-[24px] border border-neutral-200 bg-white p-5 shadow-sm md:p-6"
    >
      <div className="flex items-baseline justify-between">
        <div>
          <h2 className="text-base font-semibold text-neutral-900">
            Динаміка виторгу
          </h2>
          <div className="mt-0.5 font-mono text-[11px] uppercase tracking-widest text-neutral-500">
            {timeline
              ? `${bucketLabel(timeline.bucket)} · ${chartData.length} точок`
              : 'завантаження'}
          </div>
        </div>
      </div>
      <div className="mt-4">
        {loading ? (
          <div className="h-72 w-full animate-pulse rounded-xl bg-neutral-100" />
        ) : chartData.length > 0 ? (
          <AreaChart
            data={chartData}
            index="date"
            categories={['Виторг']}
            colors={['violet']}
            valueFormatter={compactMoney}
            customTooltip={ChartTooltip}
            yAxisWidth={64}
            showLegend={false}
            showAnimation
            curveType="monotone"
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
    <div className="rounded-xl border border-neutral-200 bg-white px-3 py-2 shadow-lg">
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

/* ─────────────────── Top customers ─────────────────── */

const AVATAR_GRADIENTS = [
  'linear-gradient(135deg, #8B5CF6, #6366F1)',
  'linear-gradient(135deg, #F97316, #E11D48)',
  'linear-gradient(135deg, #10B981, #0D9488)',
  'linear-gradient(135deg, #F59E0B, #DC2626)',
  'linear-gradient(135deg, #06B6D4, #2563EB)',
  'linear-gradient(135deg, #EC4899, #7C3AED)',
  'linear-gradient(135deg, #14B8A6, #6366F1)',
  'linear-gradient(135deg, #EAB308, #10B981)',
  'linear-gradient(135deg, #6366F1, #EC4899)',
  'linear-gradient(135deg, #0EA5E9, #22C55E)',
];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return (parts[0] ?? '').slice(0, 2).toUpperCase();
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase();
}

function TopCustomersCard({
  customers,
  loading,
  onOpenAll,
}: {
  customers: TopCustomerDto[];
  loading: boolean;
  onOpenAll: () => void;
}) {
  return (
    <section
      aria-label="Топ клієнти"
      className="overflow-hidden rounded-[24px] border border-neutral-200 bg-white shadow-sm"
    >
      <div className="flex items-baseline justify-between p-5 md:p-6">
        <div>
          <h2 className="text-base font-semibold text-neutral-900">
            Топ клієнти
          </h2>
          <div className="mt-0.5 font-mono text-[11px] uppercase tracking-widest text-neutral-500">
            за виторгом
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenAll}
          className="font-mono text-[11px] font-medium uppercase tracking-wider text-purple-700 hover:text-purple-900"
        >
          Всі клієнти →
        </button>
      </div>
      {loading ? (
        <div className="space-y-2 px-5 pb-5 md:px-6 md:pb-6">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-12 w-full animate-pulse rounded-xl bg-neutral-100" />
          ))}
        </div>
      ) : customers.length === 0 ? (
        <div className="flex h-32 items-center justify-center text-sm text-neutral-500">
          Ще нічого не продано
        </div>
      ) : (
        <ul className="divide-y divide-neutral-100">
          {customers.slice(0, 10).map((c, i) => {
            const delta = fmt.delta(c.revenue, null); // no prev period yet on this DTO — skip
            void delta;
            return (
              <li
                key={c.partnerId}
                className="flex items-center gap-4 p-4 transition-colors hover:bg-neutral-50 md:px-6"
              >
                <div
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
                  style={{ background: AVATAR_GRADIENTS[i % AVATAR_GRADIENTS.length] }}
                >
                  {initials(c.displayName)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-neutral-900">
                    {c.displayName}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11px] text-neutral-500">
                    {fmt.num(c.ordersCount)} прод. · <span className={profitColor(c.grossProfit, '')}>{signedProfit(c.grossProfit)}</span>
                    {c.marginPct !== null && (
                      <> · {c.marginPct.toFixed(0)}%</>
                    )}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-mono text-sm font-bold tabular-nums text-neutral-900">
                    {fmt.money(c.revenue)}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {!loading && customers.length > 0 && (
        <div className="border-t border-neutral-100 p-4 text-right md:px-6">
          <Link
            to="/customers"
            className="font-mono text-[11px] font-medium uppercase tracking-wider text-neutral-500 hover:text-neutral-900"
          >
            Усі клієнти →
          </Link>
        </div>
      )}
    </section>
  );
}

/* ─────────────────── Top products ─────────────────── */

function TopProductsCard({
  products,
  loading,
}: {
  products: TopProductDto[];
  loading: boolean;
}) {
  const max = products.length > 0 ? Math.max(...products.map((p) => p.revenue)) : 0;
  return (
    <section
      aria-label="Топ товари"
      className="overflow-hidden rounded-[24px] border border-neutral-200 bg-white shadow-sm"
    >
      <div className="flex items-baseline justify-between p-5 md:p-6">
        <div>
          <h2 className="text-base font-semibold text-neutral-900">
            Топ товари
          </h2>
          <div className="mt-0.5 font-mono text-[11px] uppercase tracking-widest text-neutral-500">
            що беруть найкраще
          </div>
        </div>
      </div>
      {loading ? (
        <div className="space-y-3 px-5 pb-5 md:px-6 md:pb-6">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-12 w-full animate-pulse rounded-xl bg-neutral-100" />
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="flex h-32 items-center justify-center text-sm text-neutral-500">
          Ще нічого не продано
        </div>
      ) : (
        <ul className="space-y-4 px-5 pb-5 md:px-6 md:pb-6">
          {products.slice(0, 10).map((p) => {
            const share = max > 0 ? (p.revenue / max) * 100 : 0;
            return (
              <li key={p.goodId}>
                <div className="flex items-baseline justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-neutral-900">
                      {p.name ?? `Товар #${p.goodId}`}
                    </div>
                    <div className="truncate font-mono text-[11px] text-neutral-500">
                      {p.code ?? '—'} · {fmt.num(p.qtty, 2)} шт.
                      {p.marginPct !== null && ` · маржа ${p.marginPct.toFixed(1)}%`}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-mono text-sm font-bold tabular-nums text-neutral-900">
                      {fmt.money(p.revenue)}
                    </div>
                    <div className={`font-mono text-[11px] tabular-nums ${profitColor(p.grossProfit, 'text-emerald-700')}`}>
                      {signedProfit(p.grossProfit)}
                    </div>
                  </div>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-100">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${share}%`,
                      background: 'linear-gradient(90deg, #8B5CF6, #6366F1)',
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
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

/* ─────────────────── Animated numbers ─────────────────── */

/**
 * Плавна анімація числа від попереднього значення до нового.
 * - Перший ререндер із target-значенням: без анімації (щоб на loading→data не було стрибка з 0).
 * - Наступні зміни: rAF-анімація ~700 мс з easeOutCubic.
 * - Респект prefers-reduced-motion: миттєвий snap без tween.
 */
function useAnimatedNumber(target: number, duration = 700): number {
  const [display, setDisplay] = useState(target);
  const fromRef = useRef(target);
  const targetRef = useRef(target);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (target === targetRef.current) return;
    const from = fromRef.current;
    const to = target;
    targetRef.current = to;

    // Reduced motion — миттєво.
    if (
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      fromRef.current = to;
      setDisplay(to);
      return;
    }

    const startedAt = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const value = from + (to - from) * eased;
      setDisplay(value);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        fromRef.current = to;
        rafRef.current = null;
      }
    };
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(step);

    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [target, duration]);

  return display;
}

function AnimatedNumber({
  value,
  format,
  duration,
}: {
  value: number;
  format: (v: number) => string;
  duration?: number;
}) {
  const animated = useAnimatedNumber(value, duration);
  // aria-live=off — щоб скрін-рідери не читали проміжні значення на 60 fps.
  return <span aria-live="off">{format(animated)}</span>;
}

function compactMoney(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${Math.round(v / 1000)}k`;
  return `${Math.round(v)}`;
}

function avg(points: RevenueTimelinePoint[]): number {
  if (points.length === 0) return 0;
  const sum = points.reduce((acc, p) => acc + p.revenue, 0);
  return sum / points.length;
}

/* ─────────────────── Sync freshness chip ─────────────────── */

function relativeTimeShort(iso: string | null | undefined): string {
  if (!iso) return 'ніколи';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return 'ніколи';
  const diffSec = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (diffSec < 30) return 'щойно';
  if (diffSec < 60) return `${diffSec} с тому`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} хв тому`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} год тому`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay} дн тому`;
  return fmt.date(iso);
}

/**
 * Іконка refresh — власна, щоб не тягнути ще одну lucide-залежність.
 * 14×14, обертається під час активного job / trigger mutation.
 */
function RefreshIcon({ spinning }: { spinning?: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={spinning ? 'animate-spin' : undefined}
      aria-hidden
    >
      <polyline points="23 4 23 10 17 10" />
      <polyline points="1 20 1 14 7 14" />
      <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
    </svg>
  );
}

function SyncChip({
  summary,
  loading,
  canTrigger,
  triggering,
  onTrigger,
}: {
  summary: DashboardSyncSummary | undefined;
  loading: boolean;
  canTrigger: boolean;
  triggering: boolean;
  onTrigger: () => void;
}) {
  if (loading && !summary) {
    return (
      <span className="inline-flex h-6 w-40 animate-pulse items-center rounded-full bg-neutral-100" />
    );
  }
  const running = summary?.running ?? null;
  const lastSuccessAt = summary?.lastSuccessAt ?? null;

  // Freshness signal
  const ageMin = lastSuccessAt
    ? Math.floor((Date.now() - new Date(lastSuccessAt).getTime()) / 60_000)
    : Infinity;
  const dotClass =
    triggering || running
      ? 'bg-purple-500 animate-pulse'
      : ageMin < 30
        ? 'bg-emerald-500'
        : ageMin < 24 * 60
          ? 'bg-amber-500'
          : 'bg-rose-500';

  const label =
    triggering && !running
      ? 'Стартуємо…'
      : running
        ? running.type === 'FULL_SYNC'
          ? 'Оновлюємо…'
          : running.entity
            ? `Оновлюємо ${running.entity.toLowerCase()}…`
            : 'Синхронізація…'
        : lastSuccessAt
          ? `Оновлено ${relativeTimeShort(lastSuccessAt)}`
          : 'Ще не синхронізовано';

  const disabled = !canTrigger || triggering || !!running;
  const buttonTitle = !canTrigger
    ? 'Ця дія доступна тільки власнику магазину або адміну'
    : running
      ? 'Синхронізація вже виконується'
      : 'Синхронізувати зараз';

  return (
    <span
      className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-white px-3 py-1 shadow-sm"
      title={lastSuccessAt ? `Останнє успішне оновлення: ${fmt.datetime(lastSuccessAt)}` : undefined}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden />
      <span className="mono font-mono text-[11px] tabular-nums text-neutral-600">
        {label}
      </span>
      <button
        type="button"
        onClick={onTrigger}
        disabled={disabled}
        title={buttonTitle}
        className={`-mr-1 inline-flex h-6 w-6 items-center justify-center rounded-full transition-colors ${
          disabled
            ? 'text-neutral-300'
            : 'text-neutral-700 hover:bg-neutral-100 hover:text-neutral-900'
        }`}
      >
        <RefreshIcon spinning={triggering || !!running} />
        <span className="sr-only">Оновити зараз</span>
      </button>
    </span>
  );
}
