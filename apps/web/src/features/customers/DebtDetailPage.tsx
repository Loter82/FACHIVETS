import { Link, Navigate, useParams } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ChevronLeft, Phone } from 'lucide-react';
import { Empty } from '@/features/dashboard/mobile/ui';
import { fmt } from '@/shared/lib/format';
import { customersApi } from './api';
import { dialHref, groupByDay, kindTone, levelText, levelTone, nextPage, wallDate } from './debt-view';

const PAGE_SIZE = 100;
const TIME = new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });

/** Старі посилання /customers/debts/:id ведуть на нову сторінку. */
export function LegacyDebtRedirect() {
  const { partnerId = '' } = useParams<{ partnerId: string }>();
  return <Navigate to={`/debts/${partnerId}`} replace />;
}

export function DebtDetailPage() {
  const { partnerId = '' } = useParams<{ partnerId: string }>();
  const id = Number(partnerId);

  const q = useInfiniteQuery({
    queryKey: ['debt-detail', id],
    queryFn: ({ pageParam }) => customersApi.debtDetail(id, { page: pageParam, pageSize: PAGE_SIZE }),
    initialPageParam: 1,
    enabled: Number.isInteger(id),
    getNextPageParam: (last, all) =>
      nextPage(all.reduce((n, p) => n + p.rows.length, 0), last.total, all.length),
    retry: false,
  });

  const d = q.data?.pages[0];
  const rows = q.data?.pages.flatMap((p) => p.rows) ?? [];
  const days = groupByDay(rows);
  const tel = d?.phones.map((p) => dialHref(p)).find((h): h is string => h !== null) ?? null;

  return (
    <div className="mx-auto flex max-w-md flex-col gap-3.5 pb-8 text-[#F5F5F7] md:max-w-2xl">
      <div className="flex items-center gap-2.5">
        <Link
          to="/debts"
          aria-label="Назад до боргів"
          className="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-[#1B1B1F]"
        >
          <ChevronLeft size={22} aria-hidden />
        </Link>
        <h1 className="min-w-0 truncate text-xl font-bold">{d ? d.name || `№${d.partnerId}` : 'Клієнт'}</h1>
      </div>

      {q.isLoading && <Empty text="Завантаження…" />}
      {q.isError && <Empty text="Клієнта не знайдено" />}
      {d && !d.ready && <Empty text="Дані завантажуються, спробуйте за кілька хвилин" />}

      {d?.ready && (
        <>
          <section className="rounded-[22px] bg-[#1B1B1F] px-4 py-3.5">
            <div className="text-xs text-[#A6A6AE]">Борг</div>
            <div className={`text-3xl font-bold tabular-nums ${d.debt > 0 ? 'text-[#FF8A8A]' : 'text-[#4ADE80]'}`}>
              {fmt.money(d.debt, 2)}
            </div>
            <div className={`pt-1 text-[13px] ${levelTone(d.level)}`}>
              {d.lastPaymentAt
                ? `остання оплата ${wallDate(d.lastPaymentAt)} · ${levelText(d.level, d.daysSincePayment)}`
                : 'оплат ще не було'}
            </div>
            {tel && (
              <a
                href={tel}
                className="mt-3 flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#F5F5F7] text-[15px] font-semibold text-[#111114]"
              >
                <Phone size={18} aria-hidden /> Подзвонити
              </a>
            )}
          </section>

          <div className="grid grid-cols-3 gap-2.5">
            {[
              ['Куплено', d.totalPurchased],
              ['Сплачено', d.totalPaid],
              ['Повернено', d.totalReturned],
            ].map(([label, v]) => (
              <div key={label as string} className="rounded-[18px] bg-[#1B1B1F] px-3 py-3">
                <div className="text-[11px] text-[#A6A6AE]">{label}</div>
                <div className="text-[15px] font-semibold tabular-nums">{fmt.money(v as number)}</div>
              </div>
            ))}
          </div>

          {days.length === 0 && <Empty text="Операцій немає" />}
          {days.map((g) => (
            <section key={g.day} className="rounded-[22px] bg-[#1B1B1F] px-4 py-3">
              <h2 className="pb-1 text-[13px] font-semibold text-[#A6A6AE]">{wallDate(`${g.day}T12:00:00.000Z`)}</h2>
              {g.rows.map((r) => (
                <div key={r.id} className="flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-medium leading-snug">{r.label}</div>
                    <div className="text-xs text-[#A6A6AE]">
                      {TIME.format(new Date(r.at))}
                      {r.docNum ? ` · №${r.docNum}` : ''}
                    </div>
                  </div>
                  <div className="flex-none text-right">
                    <div className={`text-[15px] font-semibold tabular-nums ${kindTone(r.kind)}`}>
                      {fmt.money(r.amount, 2)}
                    </div>
                    <div className="text-xs tabular-nums text-[#A6A6AE]">залишок {fmt.money(r.balanceAfter, 2)}</div>
                  </div>
                </div>
              ))}
            </section>
          ))}

          {q.hasNextPage && (
            <button
              type="button"
              disabled={q.isFetchingNextPage}
              onClick={() => void q.fetchNextPage()}
              className="min-h-[44px] w-full rounded-full bg-[#1B1B1F] text-[14px] font-medium"
            >
              {q.isFetchingNextPage ? 'Завантаження…' : 'Показати ще'}
            </button>
          )}
        </>
      )}
    </div>
  );
}
