import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import type { SegmentKey, ValueTier } from '@unipro-crm/shared-types';
import { fmt } from '@/shared/lib/format';
import { segmentsApi } from './api';

const TIERS: Array<{ key: ValueTier; label: string }> = [
  { key: 'A', label: 'A · топ 20%' },
  { key: 'B', label: 'B · наступні 30%' },
  { key: 'C', label: 'C · решта' },
];

const SEGMENT_COLOR: Record<SegmentKey, string> = {
  new: 'text-info',
  active: 'text-success',
  cooling: 'text-warning',
  sleeping: 'text-orange-500',
  lost: 'text-error',
};

const PAGE_SIZE = 25;

export function SegmentsPage() {
  const [segment, setSegment] = useState<SegmentKey | undefined>();
  const [tier, setTier] = useState<ValueTier | undefined>();
  const [search, setSearch] = useState('');
  const [searchDraft, setSearchDraft] = useState('');
  const [page, setPage] = useState(1);

  const q = useQuery({
    queryKey: ['segments', { segment, tier, search, page }],
    queryFn: () => segmentsApi.overview({ segment, tier, search: search || undefined, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  const pick = (s: SegmentKey) => {
    setSegment((cur) => (cur === s ? undefined : s));
    setPage(1);
  };
  const pickTier = (t: ValueTier) => {
    setTier((cur) => (cur === t ? undefined : t));
    setPage(1);
  };

  const totalPages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;
  const segLabel = (k: SegmentKey) => q.data?.summary.find((s) => s.key === k)?.label ?? k;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold md:text-xl">Сегменти клієнтів</h1>
        <p className="mt-0.5 text-sm text-base-content/50">
          За давністю останньої покупки та цінністю (виторг за весь час). Збірний «Покупець основний» і внутрішня «База» не враховуються.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {(q.data?.summary ?? []).map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => pick(s.key)}
            title={s.hint}
            className={`card-elevated p-3 text-left transition ${
              segment === s.key ? 'ring-2 ring-primary' : 'hover:bg-base-100/60'
            }`}
          >
            <div className={`text-xs font-medium ${SEGMENT_COLOR[s.key]}`}>{s.label}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{fmt.num(s.count)}</div>
            <div className="text-xs text-base-content/50">{fmt.money(s.revenue)}</div>
            <div className="mt-1 text-[11px] text-base-content/40">
              A {s.tiers.A} · B {s.tiers.B} · C {s.tiers.C}
            </div>
          </button>
        ))}
      </div>

      <div className="card-elevated overflow-hidden">
        <div className="flex flex-col gap-3 px-4 py-4 md:flex-row md:flex-wrap md:items-center md:px-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setSearch(searchDraft.trim());
              setPage(1);
            }}
            className="relative w-full md:w-72"
          >
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-base-content/30" />
            <input
              type="search"
              placeholder="Пошук за ім'ям..."
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              className="input input-bordered input-sm w-full rounded-xl bg-base-100 pl-9"
            />
          </form>
          <div className="flex flex-wrap items-center gap-2 md:ml-auto">
            {TIERS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => pickTier(t.key)}
                className={`btn btn-xs rounded-full ${tier === t.key ? 'btn-primary' : 'btn-ghost border-base-300'}`}
              >
                {t.label}
              </button>
            ))}
            {(segment || tier) && (
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => {
                  setSegment(undefined);
                  setTier(undefined);
                  setPage(1);
                }}
              >
                Скинути
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="table table-sm">
            <thead>
              <tr className="border-b border-base-200 text-xs text-base-content/40">
                <th className="bg-transparent font-medium">Клієнт</th>
                <th className="bg-transparent font-medium">Сегмент</th>
                <th className="bg-transparent font-medium">Цінність</th>
                <th className="bg-transparent text-right font-medium">Чеків</th>
                <th className="bg-transparent text-right font-medium">Виторг</th>
                <th className="bg-transparent text-right font-medium">Прибуток</th>
                <th className="bg-transparent text-right font-medium">Без покупки</th>
              </tr>
            </thead>
            <tbody>
              {q.data?.items.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-sm text-base-content/40">
                    Немає клієнтів за цим фільтром
                  </td>
                </tr>
              )}
              {q.data?.items.map((c) => (
                <tr key={c.id} className="border-b border-base-100 hover:bg-base-100/60">
                  <td>
                    <Link to={`/customers/${c.id}`} className="text-sm font-medium hover:text-primary">
                      {c.name}
                    </Link>
                  </td>
                  <td className={`text-sm ${SEGMENT_COLOR[c.segment]}`}>{segLabel(c.segment)}</td>
                  <td className="text-sm font-semibold">{c.tier}</td>
                  <td className="text-right text-sm tabular-nums">{fmt.num(c.ordersCount)}</td>
                  <td className="text-right text-sm tabular-nums">{fmt.money(c.revenue)}</td>
                  <td className="text-right text-sm tabular-nums">{fmt.money(c.profit)}</td>
                  <td className="text-right text-sm tabular-nums text-base-content/60">{c.daysSince} дн.</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between px-4 py-3 text-xs text-base-content/50 md:px-5">
          <span>{q.data ? `${fmt.num(q.data.total)} клієнтів` : 'Завантаження...'}</span>
          <div className="flex items-center gap-2">
            <button className="btn btn-ghost btn-xs" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              <ChevronLeft size={14} />
            </button>
            <span>
              {page} / {totalPages}
            </span>
            <button
              className="btn btn-ghost btn-xs"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
