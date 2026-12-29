import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Package, RefreshCw, Users, Wallet, Zap } from 'lucide-react';
import type { TopProductDto } from '@unipro-crm/shared-types';
import { fmt } from '@/shared/lib/format';
import { signedProfit } from '@/shared/lib/profit';
import { useDebtSummary } from '@/features/customers/debt-hooks';
import { PERIODS, type DashboardViewProps } from '../components/DashboardView';
import { Card, DataAsOf, Empty, Row, initials, useDashboardActions } from './ui';

type Props = DashboardViewProps & { topProfitProducts: TopProductDto[] };

export function MobileDashboard(props: Props) {
  const { period, kpi, timeline, loading, customRange } = props;
  const actions = useDashboardActions();
  const a = actions.data;
  const debts = useDebtSummary();
  const debt = debts.data;
  const total = a ? a.reorder.length + a.priceRises.length + a.lostCustomers.length : 0;
  const periodLabel = PERIODS.find((p) => p.value === period)?.label ?? '';
  const syncing = props.triggeringSync || !!props.syncSummary?.running;
  const profitTone = kpi && kpi.grossProfit < 0 ? 'text-[#FF8A8A]' : 'text-[#4ADE80]';

  return (
    <div className="mx-auto flex max-w-md flex-col gap-3.5 pb-8 text-[#F5F5F7]">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">Огляд</h1>
        <button
          type="button"
          onClick={props.onSwitchStyle}
          className="min-h-[44px] rounded-full border border-[#4A4A52] px-3.5 text-[13px] font-medium"
        >
          Старий вигляд
        </button>
      </div>

      <div className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {PERIODS.map((p) => (
          <button
            key={p.value}
            type="button"
            aria-pressed={p.value === period}
            onClick={() => props.onPeriodChange(p.value)}
            className={`min-h-[44px] flex-none rounded-full px-4 text-sm font-semibold ${
              p.value === period ? 'bg-[#F5F5F7] text-[#0E0E10]' : 'bg-[#1B1B1F] text-[#A6A6AE]'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {props.showCustomRange && (
        <div className="flex gap-2">
          <DateField label="З" value={customRange.customFrom} max={customRange.today} onChange={customRange.onFromChange} />
          <DateField label="По" value={customRange.customTo} max={customRange.today} onChange={customRange.onToChange} />
        </div>
      )}

      <div className="py-2 text-center">
        <div className="text-[13px] text-[#A6A6AE]">
          Виторг · {periodLabel.toLowerCase()} · <DataAsOf at={a?.dataAsOf} />
          {props.canTriggerSync && (
            <button
              type="button"
              onClick={props.onTriggerSync}
              disabled={syncing}
              aria-label="Синхронізувати зараз"
              className="ml-1 inline-flex h-11 w-11 items-center justify-center align-middle disabled:opacity-40"
            >
              <RefreshCw size={16} className={syncing ? 'animate-spin' : ''} aria-hidden />
            </button>
          )}
        </div>
        <div className="py-1 text-[42px] font-bold leading-tight tracking-tight tabular-nums">
          {loading ? '…' : fmt.money(kpi?.revenue)}
        </div>
        {kpi && (
          <>
            <div className={`text-[15px] font-semibold ${profitTone}`}>
              прибуток {fmt.money(kpi.grossProfit)}
              {kpi.marginPct !== null && ` · маржа ${kpi.marginPct.toFixed(1)}%`}
            </div>
            <div className="pt-1 text-[13px] text-[#A6A6AE]">
              продажів {fmt.num(kpi.ordersCount)} · середній чек {fmt.money(kpi.avgCheck)} · повернень{' '}
              {fmt.money(kpi.returnsSum)}
            </div>
          </>
        )}
      </div>

      <nav className="flex gap-2">
        <Action to="/today" label="Актуальне" badge={total} primary>
          <Zap size={24} aria-hidden />
        </Action>
        <Action to="/debts" label="Борги" badge={debt?.ready ? debt.overdue30 : undefined}>
          <Wallet size={24} aria-hidden />
        </Action>
        <Action to="/customers" label="Клієнти">
          <Users size={24} aria-hidden />
        </Action>
        <Action to="/stock" label="Склад">
          <Package size={24} aria-hidden />
        </Action>
      </nav>

      <Link to="/today" className="block rounded-[22px] bg-[#1B1B1F] px-4 py-3.5">
        <div className="text-base font-semibold">Актуальне на сьогодні</div>
        <div className="pt-1 text-[13px] text-[#A6A6AE]">
          {a ? (
            <>
              <b className="text-[#FBBF24]">{a.reorder.length}</b> замовити ·{' '}
              <b className="text-[#FF8A8A]">{a.priceRises.length}</b> подорожчали ·{' '}
              <b className="text-[#F5F5F7]">{a.lostCustomers.length}</b> перестали купувати
            </>
          ) : actions.isError ? (
            'Не вдалося завантажити'
          ) : (
            'Рахуємо…'
          )}
        </div>
      </Link>

      <Link to="/debts" className="block rounded-[22px] bg-[#1B1B1F] px-4 py-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <div className="text-base font-semibold">Борги</div>
          <div className="text-xs text-[#A6A6AE]">{debt?.ready && <DataAsOf at={debt.dataAsOf} />}</div>
        </div>
        {debt?.ready ? (
          <>
            <div className="pt-1 text-2xl font-bold tabular-nums text-[#FF8A8A]">{fmt.money(debt.totalDebt)}</div>
            <div className="pt-0.5 text-[13px] text-[#A6A6AE]">
              {debt.debtors} боржників ·{' '}
              <b className={debt.overdue30 > 0 ? 'text-[#FBBF24]' : 'text-[#F5F5F7]'}>{debt.overdue30}</b> не платили 30+ дн.
            </div>
          </>
        ) : (
          <div className="pt-1 text-[13px] text-[#A6A6AE]">
            {debts.isError ? 'Не вдалося завантажити' : debt ? 'Дані завантажуються' : 'Рахуємо…'}
          </div>
        )}
      </Link>

      {timeline && timeline.points.length > 0 && <Bars timeline={timeline} />}

      <Card title="Топ товари" aside="за прибутком">
        {props.topProfitProducts.length === 0 && <Empty text="За цей період продажів немає" />}
        {props.topProfitProducts.map((p, i) => (
          <Row
            key={p.goodId}
            mark={String(i + 1)}
            title={p.name ?? `Товар #${p.goodId}`}
            sub={`продано ${fmt.num(p.qtty, 2)}`}
            right={signedProfit(p.grossProfit)}
            tone={p.grossProfit < 0 ? 'text-[#FF8A8A]' : ''}
            sub2={`виторг ${fmt.money(p.revenue)}`}
          />
        ))}
      </Card>

      <Card title="Топ клієнти" aside="за виторгом">
        {props.topCustomers.length === 0 && <Empty text="За цей період покупців немає" />}
        {props.topCustomers.slice(0, 5).map((c) => (
          <Row
            key={c.partnerId}
            mark={initials(c.displayName)}
            title={c.displayName}
            sub={`покупок ${fmt.num(c.ordersCount)}`}
            right={fmt.money(c.revenue)}
          />
        ))}
        <button
          type="button"
          onClick={props.onOpenCustomers}
          className="mt-1 min-h-[44px] w-full rounded-full bg-[#26262B] text-sm font-semibold"
        >
          Усі покупці за період
        </button>
      </Card>
    </div>
  );
}

function DateField({
  label,
  value,
  max,
  onChange,
}: {
  label: string;
  value: string;
  max: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex flex-1 items-center gap-2 text-sm text-[#A6A6AE]">
      {label}
      <input
        type="date"
        value={value}
        max={max}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-[44px] w-full rounded-xl bg-[#1B1B1F] px-3 text-[#F5F5F7] [color-scheme:dark]"
      />
    </label>
  );
}

function Action({
  to,
  label,
  badge,
  primary,
  children,
}: {
  to: string;
  label: string;
  badge?: number;
  primary?: boolean;
  children: ReactNode;
}) {
  return (
    <Link to={to} className="flex min-w-0 flex-1 flex-col items-center gap-2">
      <span
        className={`relative flex h-[60px] w-[60px] items-center justify-center rounded-full ${
          primary ? 'bg-[#FF6B6B] text-[#0E0E10]' : 'bg-[#26262B]'
        }`}
      >
        {children}
        {!!badge && (
          <span className="absolute -right-1.5 -top-1 min-w-[22px] rounded-full bg-[#F5F5F7] px-1 text-center text-xs font-bold leading-[22px] text-[#0E0E10]">
            {badge > 99 ? '99+' : badge}
          </span>
        )}
      </span>
      <span className="text-[13px] font-medium">{label}</span>
    </Link>
  );
}

function Bars({ timeline }: { timeline: NonNullable<DashboardViewProps['timeline']> }) {
  const max = Math.max(1, ...timeline.points.map((p) => p.revenue));
  const label = (iso: string) =>
    new Date(iso).toLocaleString('uk-UA', {
      timeZone: 'UTC',
      ...(timeline.bucket === 'hour'
        ? { hour: '2-digit', minute: '2-digit' }
        : timeline.bucket === 'month'
          ? { month: 'short', year: '2-digit' }
          : { day: '2-digit', month: '2-digit' }),
    });
  const first = timeline.points[0]!;
  const last = timeline.points[timeline.points.length - 1]!;
  return (
    <Card title="Виторг у динаміці" aside={`максимум ${fmt.money(max)}`}>
      <div className="flex h-24 items-end gap-[3px] pt-2">
        {timeline.points.map((p) => (
          <div
            key={p.date}
            title={`${label(p.date)}: ${fmt.money(p.revenue)}`}
            className={`min-w-0 flex-1 rounded ${p.revenue === max ? 'bg-[#FF6B6B]' : 'bg-[#3A3A42]'}`}
            style={{ height: `${Math.max(3, (p.revenue / max) * 100)}%` }}
          />
        ))}
      </div>
      <div className="flex justify-between pt-1.5 text-[11px] text-[#A6A6AE]">
        <span>{label(first.date)}</span>
        <span>{label(last.date)}</span>
      </div>
    </Card>
  );
}
