import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { telegramApi, type PartnerCandidate, type TelegramSubscriber } from './api';

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' });
}

function errorText(err: unknown): string {
  const msg = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message;
  if (Array.isArray(msg)) return msg.join('; ');
  return msg ?? 'Не вдалося виконати дію';
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

const candLabel = (c: PartnerCandidate) => (c.cardNumber ? `${c.name} · картка ${c.cardNumber}` : c.name);

function SubscriberRow({
  s,
  busy,
  onLink,
  onUnlink,
  onApprove,
}: {
  s: TelegramSubscriber;
  busy: boolean;
  onLink: (id: string, c: PartnerCandidate) => void;
  onUnlink: (id: string) => void;
  onApprove: (id: string, approved: boolean, asStaff?: boolean) => void;
}) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 300);
  const search = useQuery({
    queryKey: ['telegram-partner-search', dq],
    queryFn: () => telegramApi.searchPartners(dq),
    enabled: !s.partner && dq.length >= 2,
  });

  const isClient = s.partner !== null;
  const needsLink = !isClient;
  const found = search.data ?? [];

  return (
    <tr className="border-b border-base-200/60 align-top">
      <td>
        <div className="font-medium">{s.firstName ?? '—'}</div>
        <div className="text-xs text-base-content/50">{s.username ? `@${s.username}` : `id ${s.chatId}`}</div>
        {s.phone && <div className="text-xs text-base-content/50">+{s.phone}</div>}
        <div className="text-xs text-base-content/40">{fmtDate(s.createdAt)}</div>
      </td>
      <td className="min-w-64 text-sm">
        {isClient && (
          <div className="space-y-1">
            <span className="badge badge-primary badge-sm">Клієнт</span>
            <div>{candLabel(s.partner!)}</div>
            <button className="btn btn-ghost btn-xs" disabled={busy} onClick={() => onUnlink(s.id)}>
              Відв’язати
            </button>
          </div>
        )}
        {needsLink && (
          <div className="space-y-2">
            {s.approved ? (
              <span className="badge badge-ghost badge-sm">Персонал</span>
            ) : (
              <span className="badge badge-warning badge-sm">Не прив’язано</span>
            )}
            {s.candidates.length > 0 ? (
              <div className="space-y-1">
                <div className="text-xs text-base-content/50">Збіг за телефоном:</div>
                {s.candidates.map((c) => (
                  <button
                    key={`${c.dataSourceId}:${c.partnerExternalId}`}
                    className="btn btn-outline btn-xs h-auto w-full justify-start whitespace-normal py-1 text-left"
                    disabled={busy}
                    onClick={() => onLink(s.id, c)}
                  >
                    Прив’язати: {candLabel(c)}
                  </button>
                ))}
              </div>
            ) : (
              <div className="text-xs text-base-content/50">{s.phone ? 'За цим номером у Unipro нікого не знайдено.' : 'Номер не надано: знайдіть клієнта пошуком.'}</div>
            )}
            <input
              className="input input-bordered input-xs w-full"
              placeholder="Пошук клієнта за іменем чи карткою"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            {found.map((c) => (
              <button
                key={`s:${c.dataSourceId}:${c.partnerExternalId}`}
                className="btn btn-ghost btn-xs h-auto w-full justify-start whitespace-normal py-1 text-left"
                disabled={busy}
                onClick={() => onLink(s.id, c)}
              >
                {candLabel(c)}
              </button>
            ))}
          </div>
        )}
      </td>
      <td className="text-right">
        <div className="flex flex-col items-end gap-2">
          <input
            type="checkbox"
            className="toggle toggle-primary toggle-sm"
            checked={s.approved}
            disabled={busy || (needsLink && !s.approved)}
            onChange={(e) => onApprove(s.id, e.target.checked)}
            aria-label={`Отримує повідомлення: ${s.firstName ?? s.chatId}`}
          />
          {needsLink && !s.approved && (
            <button
              className="btn btn-ghost btn-xs"
              disabled={busy}
              onClick={() => {
                if (window.confirm('Схвалити як персонал? Людина отримуватиме стрічку ВСІХ продажів магазину.')) {
                  onApprove(s.id, true, true);
                }
              }}
            >
              Схвалити як персонал
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

export function TelegramPage() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['telegram-status'], queryFn: telegramApi.status });
  const subs = useQuery({
    queryKey: ['telegram-subscribers'],
    queryFn: telegramApi.subscribers,
    enabled: status.data?.enabled === true,
    refetchInterval: 15_000,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['telegram-subscribers'] });
  const approve = useMutation({
    mutationFn: (v: { id: string; approved: boolean; asStaff?: boolean }) =>
      telegramApi.setApproved(v.id, v.approved, v.asStaff),
    onSuccess: refresh,
  });
  const link = useMutation({
    mutationFn: (v: { id: string; c: PartnerCandidate }) =>
      telegramApi.link(v.id, { dataSourceId: v.c.dataSourceId, partnerExternalId: v.c.partnerExternalId }),
    onSuccess: refresh,
  });
  const unlink = useMutation({ mutationFn: (id: string) => telegramApi.unlink(id), onSuccess: refresh });
  const busy = approve.isPending || link.isPending || unlink.isPending;
  const error = approve.error ?? link.error ?? unlink.error;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold md:text-xl">Telegram: стрічка продажів і чеки клієнтам</h1>
        <p className="mt-0.5 text-sm text-base-content/50">
          Персонал отримує повідомлення про кожен продаж. Клієнт, прив’язаний до своєї картки в Unipro, отримує лише чеки
          власних покупок: після схвалення — свій останній чек, далі кожну нову покупку.
        </p>
      </div>

      {status.data && !status.data.enabled && (
        <div className="card-elevated space-y-2 p-4 text-sm">
          <div className="font-medium">Бот ще не підключений</div>
          <ol className="list-decimal space-y-1 pl-5 text-base-content/70">
            <li>У Telegram відкрийте @BotFather, створіть бота командою /newbot і скопіюйте токен.</li>
            <li>
              Додайте токен у змінні сервісу API на Railway під назвою <b>TELEGRAM_BOT_TOKEN</b> (сервіс перезапуститься).
            </li>
            <li>Поверніться сюди: тут з'явиться список тих, хто натиснув Start у вашому боті.</li>
          </ol>
        </div>
      )}

      {error && <div className="alert alert-error py-2 text-sm">{errorText(error)}</div>}

      {status.data?.enabled && (
        <div className="card-elevated overflow-hidden">
          {subs.data && subs.data.length === 0 ? (
            <div className="p-6 text-sm text-base-content/60">
              Поки нікого. Попросіть людину відкрити вашого бота, натиснути Start і поділитися номером, і вона з'явиться тут.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="table table-sm">
                <thead>
                  <tr className="border-b border-base-200 text-xs text-base-content/40">
                    <th>Підписник</th>
                    <th>Клієнт Unipro</th>
                    <th className="text-right">Отримує повідомлення</th>
                  </tr>
                </thead>
                <tbody>
                  {(subs.data ?? []).map((s) => (
                    <SubscriberRow
                      key={s.id}
                      s={s}
                      busy={busy}
                      onLink={(id, c) => link.mutate({ id, c })}
                      onUnlink={(id) => unlink.mutate(id)}
                      onApprove={(id, approved, asStaff) => approve.mutate({ id, approved, asStaff })}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
