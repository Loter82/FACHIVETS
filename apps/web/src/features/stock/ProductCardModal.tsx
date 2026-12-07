import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type {
  StockCardBuyerDto,
  StockCardDocRef,
  StockCardMonthDto,
  StockCardPeriod,
  StockCardSaleDto,
  StockGoodCardDto,
} from '@unipro-crm/shared-types';
import { OrderDetailsModal } from '@/features/customers/OrderDetailsModal';
import { fmt } from '@/shared/lib/format';
import { stockApi } from './api';

const PERIODS: Array<{ value: StockCardPeriod; label: string }> = [
  { value: '90d', label: '90 днів' },
  { value: 'year', label: 'Рік' },
  { value: 'all', label: 'Увесь час' },
];

const SALES_PAGE_SIZE = 25;
const EMPTY_TEXT = 'Продажів за цей період немає';

interface Props {
  goodId: number | null;
  onClose: () => void;
}

export function ProductCardModal({ goodId, onClose }: Props) {
  if (goodId === null) return null;
  // key: новий товар — новий стан періоду, вкладки та сторінки.
  return <ProductCard key={goodId} goodId={goodId} onClose={onClose} />;
}

function ProductCard({ goodId, onClose }: { goodId: number; onClose: () => void }) {
  const [period, setPeriod] = useState<StockCardPeriod>('year');
  const [tab, setTab] = useState<'buyers' | 'sales'>('buyers');
  const [page, setPage] = useState(1);
  const [openDoc, setOpenDoc] = useState<StockCardDocRef | null>(null);

  const q = useQuery({
    queryKey: ['stock-card', goodId, period],
    queryFn: () => stockApi.card(goodId, period),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    // Esc при відкритому документі перехоплює сам OrderDetailsModal.
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const data = q.data;
  const good = data?.good;

  return (
    <>
      {/* Портал: відступи батьківської сторінки (space-y-*) не мають зсувати бекдроп. */}
      {createPortal(
      <div
        className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/40 sm:items-center sm:p-3"
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={good?.name ?? 'Картка товару'}
          className="flex h-full w-full max-w-4xl flex-col overflow-hidden bg-base-100 shadow-2xl sm:max-h-[90vh] sm:rounded-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-3 border-b border-base-200 px-4 py-3 md:px-5 md:py-4">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold md:text-base">{good?.name ?? 'Картка товару'}</h2>
              {good && <GoodMeta good={good} />}
            </div>
            <button type="button" className="btn btn-ghost btn-sm btn-circle" onClick={onClose} aria-label="Закрити">
              <X size={16} />
            </button>
          </div>

          <div className="flex-1 overflow-auto">
            <div className="join px-4 pt-3 md:px-5">
              {PERIODS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  className={`btn join-item btn-xs ${period === p.value ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => {
                    setPeriod(p.value);
                    setPage(1);
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {q.isLoading && <div className="py-12 text-center text-sm text-base-content/40">Завантаження...</div>}
            {q.isError && (
              <div className="py-12 text-center text-sm text-error">Не вдалося завантажити картку товару</div>
            )}

            {data && (
              <div className={q.isPlaceholderData ? 'opacity-50' : ''}>
                <Summary data={data} />
                {data.sales.length === 0 ? (
                  <div className="py-12 text-center text-sm text-base-content/40">{EMPTY_TEXT}</div>
                ) : (
                  <>
                    <MonthlyChart months={data.monthly} />
                    <div role="tablist" className="tabs tabs-bordered px-4 md:px-5">
                      <button
                        type="button"
                        role="tab"
                        className={`tab ${tab === 'buyers' ? 'tab-active' : ''}`}
                        onClick={() => setTab('buyers')}
                      >
                        Покупці
                      </button>
                      <button
                        type="button"
                        role="tab"
                        className={`tab ${tab === 'sales' ? 'tab-active' : ''}`}
                        onClick={() => setTab('sales')}
                      >
                        Продажі
                      </button>
                    </div>
                    {tab === 'buyers' ? (
                      <BuyersTable buyers={data.buyers} />
                    ) : (
                      <SalesTable sales={data.sales} page={page} onPage={setPage} onOpen={setOpenDoc} />
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>,
      document.body,
      )}

      {/* Поза бекдропом картки, щоб клік по фону документа не закрив і картку. */}
      <OrderDetailsModal
        order={openDoc}
        queryKey={['stock-document']}
        load={stockApi.document}
        onClose={() => setOpenDoc(null)}
      />
    </>
  );
}

function GoodMeta({ good }: { good: StockGoodCardDto['good'] }) {
  return (
    <>
      <p className="mt-0.5 text-xs text-base-content/50">
        {[good.code, good.groupName].filter(Boolean).join(' · ')}
      </p>
      <p className="mt-1 text-xs text-base-content/70">
        Залишок:{' '}
        <span className={`font-semibold ${good.totalQtty < 0 ? 'text-error' : ''}`}>
          {fmt.num(good.totalQtty, 2)} {good.unit ?? ''}
        </span>
        {' · '}Ціна: <span className="font-semibold">{fmt.money(good.priceOut, 2)}</span>
        {' · '}
        {good.daysLeft === null ? 'немає продажів за 90 днів' : `вистачить на ~${fmt.num(good.daysLeft)} дн.`}
      </p>
    </>
  );
}

function Summary({ data }: { data: StockGoodCardDto }) {
  const s = data.summary;
  return (
    <div className="grid grid-cols-2 gap-2 px-4 py-3 md:grid-cols-3 md:px-5">
      <Stat label="Продано" value={`${fmt.num(s.soldQtty, 2)} ${data.good.unit ?? ''}`} />
      <Stat label="Виторг" value={fmt.money(s.revenue)} />
      <Stat label="Маржа (зараз)" value={fmt.money(s.margin)} hint={marginPct(s.margin, s.revenue)} />
      <Stat
        label="Маржа за середньою"
        value={s.marginAvg === null ? 'рахується…' : fmt.money(s.marginAvg)}
        hint={
          s.marginAvg === null
            ? undefined
            : [
                marginPct(s.marginAvg, s.revenue),
                s.estimatedPct > 0 ? `${s.estimatedPct}% продажів — оцінка` : undefined,
              ]
                .filter(Boolean)
                .join(' · ')
        }
      />
      <Stat label="Покупців" value={fmt.num(s.buyersCount)} />
      <Stat
        label="Повернення"
        value={fmt.money(s.returnsSum)}
        hint={s.returnsQtty > 0 ? `${fmt.num(s.returnsQtty, 2)} ${data.good.unit ?? ''}` : undefined}
      />
    </div>
  );
}

const marginPct = (margin: number, revenue: number): string | undefined =>
  revenue > 0 ? `${fmt.num((margin / revenue) * 100, 2)}% від виторгу` : undefined;

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl bg-base-200/40 px-3 py-2">
      <div className="text-[11px] text-base-content/50">{label}</div>
      <div className="text-sm font-semibold tabular-nums">{value}</div>
      {hint && <div className="text-[11px] text-base-content/50">{hint}</div>}
    </div>
  );
}

const monthLabel = (month: string) => `${month.slice(5)}.${month.slice(2, 4)}`;

function MonthlyChart({ months }: { months: StockCardMonthDto[] }) {
  return (
    <div className="h-40 px-2 pb-2 md:px-3">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={months}>
          <XAxis dataKey="month" tickFormatter={monthLabel} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
          <YAxis tick={{ fontSize: 10 }} tickLine={false} axisLine={false} width={48} />
          <Tooltip
            cursor={{ fillOpacity: 0.08 }}
            content={({ active, payload }) => {
              const m = payload?.[0]?.payload as StockCardMonthDto | undefined;
              if (!active || !m) return null;
              return (
                <div className="rounded-lg border border-base-200 bg-base-100 px-3 py-2 text-xs shadow">
                  <div className="font-semibold">{monthLabel(m.month)}</div>
                  <div>Виторг: {fmt.money(m.revenue)}</div>
                  <div>Кількість: {fmt.num(m.qtty, 2)}</div>
                </div>
              );
            }}
          />
          <Bar dataKey="revenue" fill="oklch(var(--p))" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function BuyersTable({ buyers }: { buyers: StockCardBuyerDto[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="table table-sm">
        <thead className="text-xs text-base-content/40">
          <tr>
            <th>Покупець</th>
            <th className="text-right">Покупок</th>
            <th className="text-right">К-сть</th>
            <th className="text-right">Сума</th>
            <th>Остання</th>
          </tr>
        </thead>
        <tbody>
          {buyers.map((b) => (
            <tr key={b.customerId ?? 'retail'} className="hover">
              <td className="text-xs font-medium">
                {b.customerId ? (
                  <Link
                    to={`/customers/${b.customerId}`}
                    // Нова вкладка: картка товару та фільтри списку лишаються на місці.
                    target="_blank"
                    rel="noopener"
                    className="link link-primary link-hover"
                  >
                    {b.customerName}
                  </Link>
                ) : (
                  b.customerName
                )}
              </td>
              <td className="text-right text-xs tabular-nums">{fmt.num(b.purchases)}</td>
              <td className="text-right text-xs tabular-nums">{fmt.num(b.qtty, 2)}</td>
              <td className="text-right text-xs font-semibold tabular-nums">{fmt.money(b.sum, 2)}</td>
              <td className="text-xs text-base-content/60">{fmt.date(b.lastPurchaseAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface SalesTableProps {
  sales: StockCardSaleDto[];
  page: number;
  onPage: (page: number) => void;
  onOpen: (doc: StockCardDocRef) => void;
}

function SalesTable({ sales, page, onPage, onOpen }: SalesTableProps) {
  const totalPages = Math.max(1, Math.ceil(sales.length / SALES_PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const rows = sales.slice((current - 1) * SALES_PAGE_SIZE, current * SALES_PAGE_SIZE);

  return (
    <>
      <div className="overflow-x-auto">
        <table className="table table-sm">
          <thead className="text-xs text-base-content/40">
            <tr>
              <th>Дата</th>
              <th>Документ</th>
              <th>Покупець</th>
              <th className="text-right">К-сть</th>
              <th className="text-right">Ціна</th>
              <th className="text-right">Сума</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.doc.id} className="hover cursor-pointer" onClick={() => onOpen(s.doc)}>
                <td className="text-xs">{fmt.date(s.doc.dateTime)}</td>
                <td className="text-xs">
                  <button type="button" className="text-left hover:underline">
                    {s.doc.docTypeLabel} № {s.doc.docNum ?? '—'}
                  </button>
                  {s.isReturn && <span className="badge badge-error badge-outline badge-xs ml-1">Повернення</span>}
                </td>
                <td className="text-xs">{s.customerName}</td>
                <td className="text-right text-xs tabular-nums">{fmt.num(s.qtty, 2)}</td>
                <td className="text-right text-xs tabular-nums">{fmt.money(s.price, 2)}</td>
                <td className={`text-right text-xs font-semibold tabular-nums ${s.isReturn ? 'text-error' : ''}`}>
                  {fmt.money(s.sum, 2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-base-content/5 px-4 py-2">
          <div className="text-xs text-base-content/50">
            Сторінка {current} з {totalPages} ({fmt.num(sales.length)} записів)
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              className="btn btn-ghost btn-sm rounded-lg"
              aria-label="Попередня сторінка"
              disabled={current === 1}
              onClick={() => onPage(current - 1)}
            >
              <ChevronLeft size={14} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm rounded-lg"
              aria-label="Наступна сторінка"
              disabled={current === totalPages}
              onClick={() => onPage(current + 1)}
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
