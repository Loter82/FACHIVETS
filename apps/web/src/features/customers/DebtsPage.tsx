import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ChevronLeft, Search } from 'lucide-react';
import type { DebtFilter, DebtSort } from '@unipro-crm/shared-types';
import { Card, DataAsOf, Empty, Row, initials } from '@/features/dashboard/mobile/ui';
import { fmt } from '@/shared/lib/format';
import { customersApi } from './api';
import { DEBT_FILTERS, DEBT_SORTS, levelText, levelTone, nextPage, wallDate } from './debt-view';

const PAGE_SIZE = 25;
const isSort = (v: string | null): v is DebtSort => DEBT_SORTS.some((s) => s.value === v);
const isFilter = (v: string | null): v is DebtFilter => DEBT_FILTERS.some((f) => f.value === v);

/** Борги клієнтів: усе рахує сервер, тут лише показ. Стан фільтрів живе в URL. */
export function DebtsPage() {
  const [params, setParams] = useSearchParams();
  const sortParam = params.get('sort');
  const filterParam = params.get('filter');
  const sort: DebtSort = isSort(sortParam) ? sortParam : 'debt';
  const filter: DebtFilter = isFilter(filterParam) ? filterParam : 'all';
  const sortMeta = DEBT_SORTS.find((s) => s.value === sort)!;
  const order: 'asc' | 'desc' = params.get('order') === 'asc' ? 'asc' : params.get('order') === 'desc' ? 'desc' : sortMeta.defaultOrder;
  const search = params.get('q') ?? '';
  const [draft, setDraft] = useState(search);

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };

  const q = useInfiniteQuery({
    queryKey: ['debts', { sort, order, filter, search }],
    queryFn: ({ pageParam }) =>
      customersApi.debts({ sort, order, filter, search: search || undefined, page: pageParam, pageSize: PAGE_SIZE }),
    initialPageParam: 1,
    getNextPageParam: (last, all) =>
      nextPage(all.reduce((n, p) => n + p.items.length, 0), last.total, all.length),
    refetchInterval: 120_000,
  });

  const first = q.data?.pages[0];
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="mx-auto flex max-w-md flex-col gap-3.5 pb-8 text-[#F5F5F7] md:max-w-2xl">
      <div className="flex items-center gap-2.5">
        <Link
          to="/"
          aria-label="Назад на дашборд"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1B1B1F]"
        >
          <ChevronLeft size={22} aria-hidden />
        </Link>
        <h1 className="text-xl font-bold">Борги</h1>
      </div>

      {q.isLoading && <Empty text="Завантаження…" />}
      {q.isError && <Empty text="Не вдалося завантажити. Оновіть сторінку." />}
      {first && !first.ready && <Empty text="Дані завантажуються, спробуйте за кілька хвилин" />}

      {first?.ready && (
        <>
          <section className="rounded-[22px] bg-[#1B1B1F] px-4 py-3.5">
            <div className="text-xs text-[#A6A6AE]">Загальний борг</div>
            <div className="text-3xl font-bold tabular-nums text-[#FF8A8A]">{fmt.money(first.totalDebt)}</div>
            <div className="pt-1 text-[13px] text-[#A6A6AE]">
              {first.total} боржників · <DataAsOf at={first.dataAsOf} />
            </div>
          </section>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              update({ q: draft.trim() });
            }}
            className="relative"
          >
            <Search size={16} aria-hidden className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#A6A6AE]" />
            <input
              type="search"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => update({ q: draft.trim() })}
              placeholder="Ім'я або телефон"
              className="min-h-[44px] w-full rounded-full bg-[#1B1B1F] pl-10 pr-4 text-[15px] outline-none placeholder:text-[#6B6B73]"
            />
          </form>

          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5">
            {DEBT_FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                onClick={() => update({ filter: f.value === 'all' ? null : f.value })}
                className={`min-h-[44px] flex-none rounded-full px-4 text-[14px] font-medium ${
                  filter === f.value ? 'bg-[#F5F5F7] text-[#111114]' : 'bg-[#1B1B1F] text-[#F5F5F7]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <label className="sr-only" htmlFor="debt-sort">Сортування</label>
            <select
              id="debt-sort"
              value={sort}
              onChange={(e) => {
                const meta = DEBT_SORTS.find((s) => s.value === e.target.value)!;
                update({ sort: meta.value === 'debt' ? null : meta.value, order: null });
              }}
              className="min-h-[44px] flex-1 rounded-full bg-[#1B1B1F] px-4 text-[14px] outline-none"
            >
              {DEBT_SORTS.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
            <button
              type="button"
              aria-label={order === 'asc' ? 'За зростанням' : 'За спаданням'}
              onClick={() => update({ order: order === 'asc' ? 'desc' : 'asc' })}
              className="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-[#1B1B1F]"
            >
              {order === 'asc' ? <ArrowUp size={18} aria-hidden /> : <ArrowDown size={18} aria-hidden />}
            </button>
          </div>

          <Card title="Боржники" aside={`${items.length} з ${first.total}`}>
            {items.length === 0 && <Empty text="Боржників немає" />}
            {items.map((r) => (
              <Link key={r.partnerId} to={`/debts/${r.partnerId}`} className="block">
                <Row
                  mark={initials(r.name)}
                  title={r.name || `№${r.partnerId}`}
                  sub={
                    <span className={levelTone(r.level)}>
                      {r.lastPaymentAt
                        ? `оплата ${wallDate(r.lastPaymentAt)} · ${levelText(r.level, r.daysSincePayment)}`
                        : levelText(r.level, r.daysSincePayment)}
                    </span>
                  }
                  right={fmt.money(r.debt, 2)}
                  tone="text-[#FF8A8A]"
                  sub2={r.lastPurchaseAt ? `покупка ${wallDate(r.lastPurchaseAt)}` : undefined}
                />
              </Link>
            ))}
            {q.hasNextPage && (
              <button
                type="button"
                disabled={q.isFetchingNextPage}
                onClick={() => void q.fetchNextPage()}
                className="mt-1 min-h-[44px] w-full rounded-full bg-[#26262B] text-[14px] font-medium"
              >
                {q.isFetchingNextPage ? 'Завантаження…' : 'Показати ще'}
              </button>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
