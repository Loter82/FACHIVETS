import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { customersApi } from './api';
import { kindClass, levelClass, levelText, wallDate, wallDateTime } from './debt-view';
import { fmt } from '@/shared/lib/format';

export function DebtDetailPage() {
  const { partnerId = '' } = useParams<{ partnerId: string }>();
  const id = Number(partnerId);
  const [page, setPage] = useState(1);
  const pageSize = 100;

  const q = useQuery({
    queryKey: ['debt-detail', id, page],
    queryFn: () => customersApi.debtDetail(id, { page, pageSize }),
    enabled: Number.isInteger(id),
    placeholderData: keepPreviousData,
  });
  const d = q.data;
  const totalPages = d ? Math.max(1, Math.ceil(d.total / pageSize)) : 1;

  return (
    <div className="space-y-4">
      <Link to="/customers?tab=debts" className="inline-flex items-center gap-1 text-sm text-base-content/60 hover:text-base-content">
        <ArrowLeft size={14} /> До боргів
      </Link>

      {q.isError && <p className="text-sm text-error">Клієнта не знайдено</p>}
      {!d && !q.isError && <p className="text-sm text-base-content/50">Завантаження...</p>}

      {d && (
        <>
          <div>
            <h1 className="text-lg font-semibold md:text-xl">{d.name || `№${d.partnerId}`}</h1>
            {d.phones.length > 0 && <p className="text-sm text-base-content/60">{d.phones.join(', ')}</p>}
          </div>

          {!d.ready ? (
            <p className="py-8 text-center text-sm text-base-content/60">
              Дані завантажуються, спробуйте за кілька хвилин
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <div className={`card-elevated p-4 ${levelClass(d.level)}`}>
                  <div className="text-xs opacity-70">Борг</div>
                  <div className="text-lg font-semibold">{fmt.money(d.debt, 2)}</div>
                  <div className="text-xs">
                    Останнє надходження: {d.lastPaymentAt ? wallDate(d.lastPaymentAt) : '—'} · {levelText(d.level, d.daysSincePayment)}
                  </div>
                </div>
                <div className="card-elevated p-4">
                  <div className="text-xs opacity-70">Куплено</div>
                  <div className="text-lg font-semibold">{fmt.money(d.totalPurchased, 2)}</div>
                </div>
                <div className="card-elevated p-4">
                  <div className="text-xs opacity-70">Сплачено</div>
                  <div className="text-lg font-semibold">{fmt.money(d.totalPaid, 2)}</div>
                </div>
                <div className="card-elevated p-4">
                  <div className="text-xs opacity-70">Повернено</div>
                  <div className="text-lg font-semibold">{fmt.money(d.totalReturned, 2)}</div>
                </div>
              </div>

              <div className="card-elevated overflow-x-auto">
                <table className="table table-sm">
                  <thead>
                    <tr>
                      <th>Дата</th>
                      <th>Операція</th>
                      <th>Документ</th>
                      <th className="text-right">Сума</th>
                      <th className="text-right">Залишок</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.rows.map((r) => (
                      <tr key={r.id}>
                        <td>{wallDateTime(r.at)}</td>
                        <td className={kindClass(r.kind)}>{r.label}</td>
                        <td>{r.docNum ?? '—'}</td>
                        <td className={`text-right ${kindClass(r.kind)}`}>{fmt.money(r.amount, 2)}</td>
                        <td className="text-right">{fmt.money(r.balanceAfter, 2)}</td>
                      </tr>
                    ))}
                    {d.rows.length === 0 && (
                      <tr><td colSpan={5} className="py-8 text-center opacity-60">Операцій немає</td></tr>
                    )}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-center gap-3">
                  <button className="btn btn-ghost btn-xs" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                    <ChevronLeft size={14} />
                  </button>
                  <span className="text-xs">{page} / {totalPages}</span>
                  <button className="btn btn-ghost btn-xs" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                    <ChevronRight size={14} />
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
