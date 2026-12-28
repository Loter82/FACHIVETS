import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Search, ChevronLeft, ChevronRight } from 'lucide-react';
import type { DebtSort } from '@unipro-crm/shared-types';
import { customersApi } from './api';
import { levelClass, levelText, wallDate } from './debt-view';
import { fmt } from '@/shared/lib/format';

const SORTS: Array<{ value: DebtSort; label: string }> = [
  { value: 'debt', label: 'За сумою боргу' },
  { value: 'lastPayment', label: 'Давно не платили' },
  { value: 'name', label: 'За назвою' },
];

export function DebtsTab() {
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<DebtSort>('debt');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const q = useQuery({
    queryKey: ['debts', { search, sort, page }],
    queryFn: () => customersApi.debts({ search: search || undefined, sort, page, pageSize }),
    placeholderData: keepPreviousData,
  });

  const data = q.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;

  return (
    <div className="card-elevated overflow-hidden">
      <div className="space-y-3 px-4 py-4 md:px-5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(draft.trim());
            setPage(1);
          }}
          className="flex flex-col gap-3 md:flex-row md:items-center"
        >
          <div className="relative w-full md:w-72">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-base-content/30" />
            <input
              type="search"
              placeholder="Ім'я або телефон..."
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="input input-bordered input-sm w-full rounded-xl bg-base-100 pl-9"
            />
          </div>
          <button type="submit" className="btn btn-primary btn-sm rounded-xl">Шукати</button>
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as DebtSort);
              setPage(1);
            }}
            className="select select-bordered select-sm rounded-xl md:ml-auto"
          >
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </form>

        {data && !data.ready && (
          <p className="py-8 text-center text-sm text-base-content/60">
            Дані завантажуються, спробуйте за кілька хвилин
          </p>
        )}
        {data?.ready && (
          <p className="text-sm text-base-content/60">
            {data.total} боржників · загальний борг <b className="text-error">{fmt.money(data.totalDebt)}</b>
          </p>
        )}
      </div>

      {data?.ready && (
        <div className="overflow-x-auto">
          <table className="table table-sm">
            <thead>
              <tr>
                <th>Клієнт</th>
                <th className="text-right">Борг</th>
                <th>Останнє надходження</th>
                <th>Остання покупка</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.partnerId} className={levelClass(r.level)}>
                  <td>
                    <Link to={`/customers/debts/${r.partnerId}`} className="font-medium hover:underline">
                      {r.name || `№${r.partnerId}`}
                    </Link>
                    {r.phones[0] && <div className="text-xs opacity-60">{r.phones[0]}</div>}
                  </td>
                  <td className="text-right font-semibold">{fmt.money(r.debt, 2)}</td>
                  <td>
                    {r.lastPaymentAt ? (
                      <>
                        {wallDate(r.lastPaymentAt)}
                        {r.lastPaymentSum !== null && <span className="opacity-60"> · {fmt.money(r.lastPaymentSum)}</span>}
                        <div className="text-xs">{levelText(r.level, r.daysSincePayment)}</div>
                      </>
                    ) : (
                      levelText(r.level, r.daysSincePayment)
                    )}
                  </td>
                  <td>{wallDate(r.lastPurchaseAt)}</td>
                </tr>
              ))}
              {data.items.length === 0 && (
                <tr><td colSpan={4} className="py-8 text-center opacity-60">Боржників немає</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {data?.ready && totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 px-4 py-3">
          <button className="btn btn-ghost btn-xs" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            <ChevronLeft size={14} />
          </button>
          <span className="text-xs">{page} / {totalPages}</span>
          <button className="btn btn-ghost btn-xs" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
            <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
