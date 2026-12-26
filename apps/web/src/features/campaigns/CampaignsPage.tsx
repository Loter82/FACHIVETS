import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { campaignsApi, type Campaign } from './api';
import { CampaignForm } from './CampaignForm';
import { errorText } from './error-text';

const STATUS: Record<Campaign['status'], { label: string; cls: string }> = {
  DRAFT: { label: 'Чернетка', cls: 'badge-ghost' },
  SENDING: { label: 'Надсилається', cls: 'badge-warning' },
  SENT: { label: 'Надіслано', cls: 'badge-success' },
};

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' });
}

export function CampaignsPage() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Campaign | 'new' | null>(null);
  const list = useQuery({
    queryKey: ['campaigns'],
    queryFn: campaignsApi.list,
    // Поки щось надсилається, оновлюємо лічильники раз на 3 с.
    refetchInterval: (q) => (q.state.data?.some((c) => c.status === 'SENDING') ? 3_000 : false),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['campaigns'] });
  const copy = useMutation({
    mutationFn: (id: string) => campaignsApi.copy(id),
    onSuccess: (c) => {
      void refresh();
      setEditing(c);
    },
  });
  const remove = useMutation({ mutationFn: (id: string) => campaignsApi.remove(id), onSuccess: refresh });

  if (editing) {
    const current = editing === 'new' ? null : (list.data?.find((c) => c.id === editing.id) ?? editing);
    return (
      <CampaignForm
        campaign={current}
        onClose={() => {
          setEditing(null);
          void refresh();
        }}
      />
    );
  }

  const error = copy.error ?? remove.error ?? list.error;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold md:text-xl">Кампанії: акції та товар дня</h1>
          <p className="mt-0.5 text-sm text-base-content/50">
            Рекламний пост у Telegram: товари, опис, фото, посилання. Отримують лише клієнти, яких ви схвалили на сторінці
            Telegram.
          </p>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => setEditing('new')}>
          Новий пост
        </button>
      </div>

      {error && <div className="alert alert-error py-2 text-sm">{errorText(error)}</div>}

      <div className="card-elevated overflow-hidden">
        {list.data && list.data.length === 0 ? (
          <div className="p-6 text-sm text-base-content/60">Постів ще немає. Натисніть «Новий пост».</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table table-sm">
              <thead>
                <tr className="border-b border-base-200 text-xs text-base-content/40">
                  <th>Пост</th>
                  <th>Статус</th>
                  <th>Доставлено</th>
                  <th>Помилок</th>
                  <th>Дата</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(list.data ?? []).map((c) => (
                  <tr key={c.id} className="border-b border-base-200/60">
                    <td className="font-medium">{c.title}</td>
                    <td>
                      <span className={`badge badge-sm ${STATUS[c.status].cls}`}>{STATUS[c.status].label}</span>
                    </td>
                    <td>{c.status === 'DRAFT' ? '—' : `${c.delivered} / ${c.total}`}</td>
                    <td>{c.status === 'DRAFT' ? '—' : c.failed + c.blocked}</td>
                    <td className="text-xs text-base-content/60">{fmtDate(c.sentAt ?? c.createdAt)}</td>
                    <td className="text-right">
                      <div className="flex justify-end gap-1">
                        <button className="btn btn-ghost btn-xs" onClick={() => setEditing(c)}>
                          {c.status === 'DRAFT' ? 'Редагувати' : 'Переглянути'}
                        </button>
                        <button className="btn btn-ghost btn-xs" disabled={copy.isPending} onClick={() => copy.mutate(c.id)}>
                          Копіювати
                        </button>
                        {c.status === 'DRAFT' && (
                          <button
                            className="btn btn-ghost btn-xs text-error"
                            disabled={remove.isPending}
                            onClick={() => {
                              if (window.confirm(`Видалити чернетку «${c.title}»?`)) remove.mutate(c.id);
                            }}
                          >
                            Видалити
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
