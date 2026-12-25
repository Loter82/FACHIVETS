import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { telegramApi } from './api';

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' });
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
  const toggle = useMutation({
    mutationFn: ({ id, approved }: { id: string; approved: boolean }) => telegramApi.setApproved(id, approved),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['telegram-subscribers'] }),
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold md:text-xl">Telegram: стрічка продажів</h1>
        <p className="mt-0.5 text-sm text-base-content/50">
          Схвалені підписники отримують повідомлення про кожен новий продаж: клієнт, час, товари й сума.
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

      {status.data?.enabled && (
        <div className="card-elevated overflow-hidden">
          {subs.data && subs.data.length === 0 ? (
            <div className="p-6 text-sm text-base-content/60">
              Поки нікого. Попросіть людину відкрити вашого бота й натиснути Start, і вона з'явиться тут.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="table table-sm">
                <thead>
                  <tr className="border-b border-base-200 text-xs text-base-content/40">
                    <th>Підписник</th>
                    <th>Заявка</th>
                    <th className="text-right">Отримує продажі</th>
                  </tr>
                </thead>
                <tbody>
                  {(subs.data ?? []).map((s) => (
                    <tr key={s.id} className="border-b border-base-200/60">
                      <td>
                        <div className="font-medium">{s.firstName ?? '—'}</div>
                        <div className="text-xs text-base-content/50">{s.username ? `@${s.username}` : `id ${s.chatId}`}</div>
                      </td>
                      <td className="text-sm text-base-content/60">{fmtDate(s.createdAt)}</td>
                      <td className="text-right">
                        <input
                          type="checkbox"
                          className="toggle toggle-primary toggle-sm"
                          checked={s.approved}
                          disabled={toggle.isPending}
                          onChange={(e) => toggle.mutate({ id: s.id, approved: e.target.checked })}
                          aria-label={`Отримує продажі: ${s.firstName ?? s.chatId}`}
                        />
                      </td>
                    </tr>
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
