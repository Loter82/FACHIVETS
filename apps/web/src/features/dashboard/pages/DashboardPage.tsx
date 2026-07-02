import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AreaChart,
  BadgeDelta,
  BarList,
  Card,
  Col,
  DonutChart,
  Flex,
  Grid,
  Legend,
  Metric,
  ProgressBar,
  Tab,
  TabGroup,
  TabList,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  Text,
  Title,
  type DeltaType,
} from '@tremor/react';
import type {
  DashboardKpiDto,
  DashboardPeriod,
  RevenueTimelineResponse,
} from '@unipro-crm/shared-types';
import { dashboardApi } from '../api';
import { CustomersBreakdownModal } from '../components/CustomersBreakdownModal';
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

function bucketLabel(b: 'hour' | 'day' | 'week' | 'month'): string {
  return b === 'hour'
    ? 'по годинах'
    : b === 'day'
      ? 'по днях'
      : b === 'week'
        ? 'по тижнях'
        : 'по місяцях';
}

const HOUR_FMT = new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit' });
const DAY_FMT = new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: '2-digit' });
const MONTH_FMT = new Intl.DateTimeFormat('uk-UA', { month: 'short', year: '2-digit' });

function formatTick(iso: string, bucket: 'hour' | 'day' | 'week' | 'month'): string {
  const d = new Date(iso);
  return bucket === 'hour' ? HOUR_FMT.format(d) : bucket === 'month' ? MONTH_FMT.format(d) : DAY_FMT.format(d);
}

type Delta = { value: number; positive: boolean } | null;

function deltaType(delta: Delta): DeltaType {
  if (!delta) return 'unchanged';
  const abs = Math.abs(delta.value);
  if (abs < 0.5) return 'unchanged';
  if (delta.positive) return abs > 15 ? 'increase' : 'moderateIncrease';
  return abs > 15 ? 'decrease' : 'moderateDecrease';
}

function fmtDeltaLabel(delta: Delta): string {
  if (!delta) return '—';
  const sign = delta.positive ? '+' : '';
  return `${sign}${delta.value.toFixed(1)}%`;
}

function compactMoney(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${Math.round(v / 1000)}k`;
  return `${Math.round(v)}`;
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
  const activeIdx = Math.max(0, PERIODS.findIndex((p) => p.value === period));

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <Flex flexDirection="col" alignItems="start" className="gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <Text className="!text-xs !font-medium uppercase tracking-wider text-tremor-content">
            Огляд · {periodLabel}
          </Text>
          <Title className="!text-2xl !font-semibold tracking-tight">
            Вітаємо, {user?.fullName ?? 'користувачу'}
          </Title>
        </div>
        <TabGroup index={activeIdx} onIndexChange={(i) => {
          const next = PERIODS[i]?.value ?? 'month';
          setPeriod(next);
          if (next === 'custom') {
            const b = monthBounds(monthValue);
            setCustomFrom(b.from);
            setCustomTo(b.to);
          }
        }}>
          <TabList variant="line">
            {PERIODS.map((p) => (
              <Tab key={p.value}>{p.label}</Tab>
            ))}
          </TabList>
        </TabGroup>
      </Flex>

      {period === 'custom' && (
        <Card className="!p-3 md:!p-4">
          <Flex flexDirection="col" alignItems="start" className="gap-2 md:flex-row md:items-center md:gap-4">
            <Flex className="!w-auto gap-2">
              <Text className="!text-xs !font-medium uppercase tracking-wider text-tremor-content">
                Місяць
              </Text>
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
                className="h-9 rounded-tremor-default border border-tremor-border bg-white px-2 text-tremor-default tabular-nums focus:border-tremor-brand focus:outline-none"
              />
            </Flex>
            <div className="hidden h-6 w-px bg-tremor-border md:block" />
            <Flex className="!w-auto flex-wrap gap-2">
              <Text className="!text-xs !font-medium uppercase tracking-wider text-tremor-content">
                Діапазон
              </Text>
              <input
                type="date"
                value={customFrom}
                max={customTo || today}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="h-9 rounded-tremor-default border border-tremor-border bg-white px-2 text-tremor-default tabular-nums focus:border-tremor-brand focus:outline-none"
              />
              <span className="text-xs text-tremor-content-subtle">—</span>
              <input
                type="date"
                value={customTo}
                min={customFrom}
                max={today}
                onChange={(e) => setCustomTo(e.target.value)}
                className="h-9 rounded-tremor-default border border-tremor-border bg-white px-2 text-tremor-default tabular-nums focus:border-tremor-brand focus:outline-none"
              />
            </Flex>
          </Flex>
        </Card>
      )}

      {/* Primary KPI grid */}
      <Grid numItems={1} numItemsSm={2} numItemsLg={4} className="gap-4">
        <KpiCard
          label="Виторг"
          value={fmt.money(kpi?.revenue ?? 0)}
          delta={kpi ? fmt.delta(kpi.revenue, kpi.revenuePrev) : null}
          hint={kpi?.revenuePrev != null ? `попередній: ${fmt.money(kpi.revenuePrev)}` : undefined}
          decorationColor="blue"
          loading={q.isLoading}
        />
        <KpiCard
          label="Прибуток"
          value={fmt.money(kpi?.grossProfit ?? 0)}
          delta={kpi ? fmt.delta(kpi.grossProfit, kpi.grossProfitPrev) : null}
          hint="маржа"
          decorationColor="emerald"
          loading={q.isLoading}
          marginPct={kpi?.marginPct ?? null}
        />
        <KpiCard
          label="Продажі"
          value={fmt.num(kpi?.ordersCount ?? 0)}
          delta={kpi ? fmt.delta(kpi.ordersCount, kpi.ordersCountPrev) : null}
          hint={kpi ? `середній чек ${fmt.money(kpi.avgCheck)}` : undefined}
          decorationColor="violet"
          loading={q.isLoading}
        />
        <KpiCard
          label="Клієнти"
          value={fmt.num(kpi?.uniqueCustomers ?? 0)}
          delta={kpi ? fmt.delta(kpi.uniqueCustomers, kpi.uniqueCustomersPrev) : null}
          hint="натисніть для деталей"
          decorationColor="amber"
          loading={q.isLoading}
          onClick={() => setCustomersModalOpen(true)}
        />
      </Grid>

      {/* Revenue chart */}
      <RevenueCard kpi={kpi} timeline={timeline} loading={q.isLoading} />

      {/* Structure + Top customers */}
      <Grid numItems={1} numItemsLg={3} className="gap-4">
        <Col numColSpan={1}>
          <SalesStructureCard kpi={kpi} loading={q.isLoading} />
        </Col>
        <Col numColSpan={1} numColSpanLg={2}>
          <TopCustomersCard
            customers={topCustomers}
            loading={q.isLoading}
            onOpenAll={() => setCustomersModalOpen(true)}
          />
        </Col>
      </Grid>

      {/* Secondary metrics */}
      <Grid numItems={2} numItemsLg={4} className="gap-4">
        <SecondaryTile
          label="Середній чек"
          value={fmt.money(kpi?.avgCheck ?? 0)}
          delta={kpi ? fmt.delta(kpi.avgCheck, kpi.avgCheckPrev) : null}
          decorationColor="sky"
          loading={q.isLoading}
        />
        <SecondaryTile
          label="Собівартість"
          value={fmt.money(kpi?.cogs ?? 0)}
          delta={kpi ? fmt.delta(kpi.cogs, kpi.cogsPrev) : null}
          decorationColor="rose"
          loading={q.isLoading}
        />
        <SecondaryTile
          label="Повернення"
          value={fmt.money(kpi?.returnsSum ?? 0)}
          delta={null}
          decorationColor="orange"
          loading={q.isLoading}
        />
        <SecondaryTile
          label="Одиниць продано"
          value={fmt.num(kpi?.itemsSold ?? 0)}
          delta={null}
          decorationColor="indigo"
          loading={q.isLoading}
        />
      </Grid>

      {/* Top products */}
      <TopProductsCard products={topProducts} loading={q.isLoading} />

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

/* ─────────────────── KPI card ─────────────────── */

type DecorationColor =
  | 'blue' | 'emerald' | 'violet' | 'amber' | 'sky' | 'rose' | 'orange' | 'indigo' | 'gray';

function KpiCard({
  label,
  value,
  delta,
  hint,
  decorationColor,
  loading,
  onClick,
  marginPct,
}: {
  label: string;
  value: string;
  delta: Delta;
  hint?: string;
  decorationColor: DecorationColor;
  loading: boolean;
  onClick?: () => void;
  marginPct?: number | null;
}) {
  const clickable = !!onClick;
  const inner = (
    <>
      <Flex alignItems="start">
        <Text className="!font-medium">{label}</Text>
        {loading ? (
          <div className="h-5 w-14 animate-pulse rounded-tremor-full bg-tremor-background-subtle" />
        ) : delta ? (
          <BadgeDelta deltaType={deltaType(delta)} isIncreasePositive size="xs">
            {fmtDeltaLabel(delta)}
          </BadgeDelta>
        ) : null}
      </Flex>
      {loading ? (
        <div className="mt-3 h-8 w-32 animate-pulse rounded bg-tremor-background-subtle" />
      ) : (
        <Metric className="mt-2">{value}</Metric>
      )}
      {marginPct != null && !loading && (
        <div className="mt-3">
          <Flex>
            <Text className="!text-xs">{hint ?? 'маржа'}</Text>
            <Text className="!text-xs tabular-nums">{marginPct.toFixed(1)}%</Text>
          </Flex>
          <ProgressBar
            value={Math.max(0, Math.min(100, marginPct))}
            color="emerald"
            className="mt-1"
          />
        </div>
      )}
      {marginPct == null && hint && !loading && (
        <Text className="mt-2 !text-xs">{hint}</Text>
      )}
    </>
  );

  return (
    <Card
      decoration="top"
      decorationColor={decorationColor}
      onClick={onClick}
      className={
        clickable
          ? 'cursor-pointer transition-shadow hover:shadow-tremor-card focus:outline-none focus-visible:ring-2 focus-visible:ring-tremor-brand/40'
          : undefined
      }
    >
      {inner}
    </Card>
  );
}

/* ─────────────────── Secondary tile ─────────────────── */

function SecondaryTile({
  label,
  value,
  delta,
  decorationColor,
  loading,
}: {
  label: string;
  value: string;
  delta: Delta;
  decorationColor: DecorationColor;
  loading: boolean;
}) {
  return (
    <Card decoration="left" decorationColor={decorationColor}>
      <Flex alignItems="start">
        <Text className="!font-medium">{label}</Text>
        {delta && !loading && (
          <BadgeDelta deltaType={deltaType(delta)} isIncreasePositive size="xs">
            {fmtDeltaLabel(delta)}
          </BadgeDelta>
        )}
      </Flex>
      {loading ? (
        <div className="mt-3 h-7 w-28 animate-pulse rounded bg-tremor-background-subtle" />
      ) : (
        <Metric className="mt-2 !text-2xl">{value}</Metric>
      )}
    </Card>
  );
}

/* ─────────────────── Revenue chart ─────────────────── */

function RevenueCard({
  kpi,
  timeline,
  loading,
}: {
  kpi: DashboardKpiDto | undefined;
  timeline: RevenueTimelineResponse | undefined;
  loading: boolean;
}) {
  const chartData = useMemo(() => {
    if (!timeline) return [];
    return timeline.points.map((p) => ({
      date: formatTick(p.date, timeline.bucket),
      Виторг: p.revenue,
      Продажі: p.ordersCount,
    }));
  }, [timeline]);

  return (
    <Card>
      <div>
        <Title>Динаміка виторгу</Title>
        <Text className="mt-1">
          {timeline
            ? `${bucketLabel(timeline.bucket)} · ${chartData.length} точок · виторг у грн`
            : 'завантаження…'}
        </Text>
      </div>

      {loading ? (
        <div className="mt-6 h-72 animate-pulse rounded-tremor-default bg-tremor-background-subtle" />
      ) : chartData.length > 0 ? (
        <AreaChart
          data={chartData}
          index="date"
          categories={['Виторг']}
          colors={['blue']}
          valueFormatter={compactMoney}
          customTooltip={ChartTooltip}
          yAxisWidth={64}
          showLegend={false}
          showAnimation
          curveType="monotone"
          className="mt-6 h-72"
          intervalType="preserveStartEnd"
        />
      ) : (
        <div className="mt-6 flex h-72 items-center justify-center text-tremor-default text-tremor-content">
          Немає даних за обраний період
        </div>
      )}
    </Card>
  );
}

function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ payload: Record<string, unknown>; value: number; color?: string }>;
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0];
  if (!row) return null;
  const orders = Number(row.payload['Продажі'] ?? 0);
  return (
    <div className="rounded-tremor-default border border-tremor-border bg-white px-3 py-2 shadow-tremor-dropdown">
      <div className="text-tremor-label font-medium uppercase tracking-wider text-tremor-content">
        {label}
      </div>
      <div className="mt-1 text-tremor-title font-semibold tabular-nums text-tremor-content-strong">
        {fmt.money(row.value)}
      </div>
      {orders > 0 && (
        <div className="font-mono text-tremor-label tabular-nums text-tremor-content">
          {fmt.num(orders)} продажів
        </div>
      )}
    </div>
  );
}

/* ─────────────────── Sales structure ─────────────────── */

function SalesStructureCard({
  kpi,
  loading,
}: {
  kpi: DashboardKpiDto | undefined;
  loading: boolean;
}) {
  const retailRev = kpi?.retailRevenue ?? 0;
  const wholesaleRev = kpi?.wholesaleRevenue ?? 0;
  const returnsSum = kpi?.returnsSum ?? 0;

  const donutData = [
    { name: 'Роздріб', value: retailRev },
    { name: 'Опт', value: wholesaleRev },
  ];
  const total = retailRev + wholesaleRev;

  return (
    <Card>
      <Title>Структура продажів</Title>
      <Text className="mt-1">Канали · повернення</Text>
      {loading ? (
        <div className="mt-6 h-44 animate-pulse rounded bg-tremor-background-subtle" />
      ) : total > 0 ? (
        <>
          <DonutChart
            data={donutData}
            category="value"
            index="name"
            colors={['blue', 'emerald']}
            valueFormatter={fmt.money}
            className="mt-6 h-44"
            showAnimation
          />
          <Legend
            categories={['Роздріб', 'Опт']}
            colors={['blue', 'emerald']}
            className="mt-4 justify-center"
          />
          <div className="mt-4 space-y-2 border-t border-tremor-border pt-3">
            <StructureRow
              label="Роздріб"
              sublabel={`${fmt.num(kpi?.retailOrders ?? 0)} прод. · чек РРО`}
              value={fmt.money(retailRev)}
            />
            <StructureRow
              label="Опт"
              sublabel={`${fmt.num(kpi?.wholesaleOrders ?? 0)} прод. · видаткова`}
              value={fmt.money(wholesaleRev)}
            />
            <StructureRow
              label="Повернення"
              sublabel={total > 0 ? `${((returnsSum / total) * 100).toFixed(1)}% від виторгу` : '—'}
              value={fmt.money(returnsSum)}
              negative
            />
          </div>
        </>
      ) : (
        <div className="mt-6 flex h-44 items-center justify-center text-tremor-content">
          Немає даних
        </div>
      )}
    </Card>
  );
}

function StructureRow({
  label,
  sublabel,
  value,
  negative,
}: {
  label: string;
  sublabel: string;
  value: string;
  negative?: boolean;
}) {
  return (
    <Flex>
      <div className="min-w-0">
        <Text className="!font-medium">{label}</Text>
        <Text className="!text-xs">{sublabel}</Text>
      </div>
      <Text className={`!font-semibold tabular-nums ${negative ? 'text-rose-500' : ''}`}>
        {value}
      </Text>
    </Flex>
  );
}

/* ─────────────────── Top customers ─────────────────── */

function TopCustomersCard({
  customers,
  loading,
  onOpenAll,
}: {
  customers: ReadonlyArray<{
    partnerId: number;
    displayName: string;
    ordersCount: number;
    revenue: number;
    grossProfit: number;
    marginPct: number | null;
  }>;
  loading: boolean;
  onOpenAll: () => void;
}) {
  const barData = customers.slice(0, 10).map((c) => ({
    name: c.displayName,
    value: c.revenue,
  }));

  return (
    <Card>
      <Flex alignItems="start" className="gap-2">
        <div>
          <Title>Топ клієнти</Title>
          <Text className="mt-1">За виторгом · топ-10</Text>
        </div>
        <button
          type="button"
          onClick={onOpenAll}
          className="text-tremor-default font-medium text-tremor-brand hover:text-tremor-brand-emphasis"
        >
          Розбивка →
        </button>
      </Flex>
      {loading ? (
        <div className="mt-6 space-y-2">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-6 w-full animate-pulse rounded bg-tremor-background-subtle" />
          ))}
        </div>
      ) : barData.length === 0 ? (
        <div className="mt-6 flex h-32 items-center justify-center text-tremor-content">
          Немає даних
        </div>
      ) : (
        <>
          <Flex className="mt-6 border-b border-tremor-border pb-1">
            <Text className="!text-xs uppercase tracking-wider">Клієнт</Text>
            <Text className="!text-xs uppercase tracking-wider">Виторг</Text>
          </Flex>
          <BarList
            data={barData}
            valueFormatter={fmt.money}
            className="mt-3"
            color="blue"
          />
          <div className="mt-4 flex flex-col gap-1 border-t border-tremor-border pt-3">
            {customers.slice(0, 10).map((c) => (
              <Flex key={c.partnerId} className="text-tremor-label">
                <Text className="!text-xs truncate">{c.displayName}</Text>
                <Text className="!text-xs whitespace-nowrap tabular-nums">
                  {fmt.num(c.ordersCount)} прод. · +{fmt.money(c.grossProfit)}
                  {c.marginPct !== null && ` · ${c.marginPct.toFixed(0)}%`}
                </Text>
              </Flex>
            ))}
          </div>
          <div className="mt-4 text-right">
            <Link
              to="/customers"
              className="text-tremor-label font-medium text-tremor-content hover:text-tremor-content-emphasis"
            >
              Усі клієнти →
            </Link>
          </div>
        </>
      )}
    </Card>
  );
}

/* ─────────────────── Top products ─────────────────── */

function TopProductsCard({
  products,
  loading,
}: {
  products: ReadonlyArray<{
    goodId: number;
    name: string | null;
    code: string | null;
    qtty: number;
    revenue: number;
    grossProfit: number;
    marginPct: number | null;
  }>;
  loading: boolean;
}) {
  const max = products.length > 0 ? Math.max(...products.map((p) => p.revenue)) : 0;

  return (
    <Card>
      <Title>Топ товари</Title>
      <Text className="mt-1">За виторгом</Text>

      {loading ? (
        <div className="mt-6 space-y-2">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-8 w-full animate-pulse rounded bg-tremor-background-subtle" />
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="mt-8 flex h-24 items-center justify-center text-tremor-content">
          Немає даних
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <Table className="mt-6 hidden md:table">
            <TableHead>
              <TableRow>
                <TableHeaderCell className="w-10">#</TableHeaderCell>
                <TableHeaderCell>Товар</TableHeaderCell>
                <TableHeaderCell>Код</TableHeaderCell>
                <TableHeaderCell className="text-right">Кількість</TableHeaderCell>
                <TableHeaderCell>Частка</TableHeaderCell>
                <TableHeaderCell className="text-right">Виторг</TableHeaderCell>
                <TableHeaderCell className="text-right">Прибуток</TableHeaderCell>
                <TableHeaderCell className="text-right">Маржа</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {products.map((p, i) => {
                const share = max > 0 ? (p.revenue / max) * 100 : 0;
                return (
                  <TableRow key={p.goodId}>
                    <TableCell className="font-mono text-xs text-tremor-content-subtle">
                      {String(i + 1).padStart(2, '0')}
                    </TableCell>
                    <TableCell className="font-medium">
                      {p.name ?? `Товар #${p.goodId}`}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-tremor-content">
                      {p.code ?? '—'}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs tabular-nums">
                      {fmt.num(p.qtty, 2)}
                    </TableCell>
                    <TableCell className="min-w-[120px]">
                      <ProgressBar value={share} color="blue" />
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {fmt.money(p.revenue)}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums text-emerald-600">
                      {fmt.money(p.grossProfit)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs tabular-nums text-tremor-content">
                      {p.marginPct !== null ? `${p.marginPct.toFixed(1)}%` : '—'}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>

          {/* Mobile list */}
          <ul className="mt-6 divide-y divide-tremor-border md:hidden">
            {products.map((p, i) => {
              const share = max > 0 ? (p.revenue / max) * 100 : 0;
              return (
                <li key={p.goodId} className="py-3">
                  <Flex alignItems="start">
                    <div className="flex min-w-0 items-baseline gap-3">
                      <span className="font-mono text-xs tabular-nums text-tremor-content-subtle">
                        {String(i + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <Text className="!font-medium truncate">
                          {p.name ?? `Товар #${p.goodId}`}
                        </Text>
                        <Text className="!text-xs font-mono truncate">
                          {p.code ?? '—'} · {fmt.num(p.qtty, 2)} шт.
                          {p.marginPct !== null && ` · ${p.marginPct.toFixed(1)}%`}
                        </Text>
                      </div>
                    </div>
                    <div className="text-right">
                      <Text className="!font-semibold tabular-nums">{fmt.money(p.revenue)}</Text>
                      <Text className="!text-xs tabular-nums text-emerald-600">
                        +{fmt.money(p.grossProfit)}
                      </Text>
                    </div>
                  </Flex>
                  <ProgressBar value={share} color="blue" className="mt-2" />
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Card>
  );
}
