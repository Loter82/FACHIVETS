import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { telegramApi } from '../telegram/api';
import { campaignsApi, type Campaign, type CampaignItem, type GoodHit } from './api';
import { errorText } from './error-text';
import { compressImage } from './image-compress';

interface ItemDraft {
  dataSourceId: string;
  goodExternalId: number;
  name: string;
  oldPrice: string;
  newPrice: string;
}

const MONEY = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function parsePrice(s: string): number | undefined {
  const n = Number(s.trim().replace(',', '.'));
  return s.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : undefined;
}

function toItems(drafts: ItemDraft[]): CampaignItem[] {
  return drafts.map((d) => {
    const oldPrice = parsePrice(d.oldPrice);
    const newPrice = parsePrice(d.newPrice);
    return {
      dataSourceId: d.dataSourceId,
      goodExternalId: d.goodExternalId,
      name: d.name,
      ...(oldPrice !== undefined ? { oldPrice } : {}),
      ...(newPrice !== undefined ? { newPrice } : {}),
    };
  });
}

function fromItems(items: CampaignItem[]): ItemDraft[] {
  return items.map((i) => ({
    dataSourceId: i.dataSourceId,
    goodExternalId: i.goodExternalId,
    name: i.name,
    oldPrice: i.oldPrice !== undefined ? String(i.oldPrice) : '',
    newPrice: i.newPrice !== undefined ? String(i.newPrice) : '',
  }));
}

function priceText(i: CampaignItem): string {
  if (i.oldPrice !== undefined && i.newPrice !== undefined) {
    return `було ${MONEY.format(i.oldPrice)} → зараз ${MONEY.format(i.newPrice)} грн`;
  }
  const one = i.newPrice ?? i.oldPrice;
  return one !== undefined ? `${MONEY.format(one)} грн` : '';
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Локальний вигляд повідомлення, наближений до Telegram. Це лише орієнтир: точний текст формує сервер. */
function Preview(props: {
  title: string;
  items: CampaignItem[];
  body: string;
  photoUrl: string | null;
  linkUrl: string;
  linkLabel: string;
}) {
  return (
    <div className="mx-auto w-full max-w-xs overflow-hidden rounded-2xl bg-base-200/60 text-sm shadow-sm">
      {props.photoUrl && <img src={props.photoUrl} alt="" className="max-h-72 w-full object-cover" />}
      <div className="space-y-2 p-3">
        <div className="font-bold">{props.title || 'Заголовок'}</div>
        {props.items.length > 0 && (
          <ul className="space-y-0.5">
            {props.items.map((i) => (
              <li key={`${i.dataSourceId}:${i.goodExternalId}`}>
                • {i.name}
                {priceText(i) && ` — ${priceText(i)}`}
              </li>
            ))}
          </ul>
        )}
        {props.body && <div className="whitespace-pre-wrap">{props.body}</div>}
      </div>
      {props.linkUrl && (
        <div className="border-t border-base-300/60 p-2 text-center font-medium text-primary">
          {props.linkLabel.trim() || 'Детальніше'}
        </div>
      )}
    </div>
  );
}

export function CampaignForm({ campaign, onClose }: { campaign: Campaign | null; onClose: () => void }) {
  const qc = useQueryClient();
  const readOnly = campaign !== null && campaign.status !== 'DRAFT';
  const [id, setId] = useState<string | null>(campaign?.id ?? null);
  const [title, setTitle] = useState(campaign?.title ?? '');
  const [body, setBody] = useState(campaign?.body ?? '');
  const [linkUrl, setLinkUrl] = useState(campaign?.linkUrl ?? '');
  const [linkLabel, setLinkLabel] = useState(campaign?.linkLabel ?? 'Детальніше');
  const [items, setItems] = useState<ItemDraft[]>(fromItems(campaign?.items ?? []));
  // Фото: збережене на сервері (existing), нове ще не завантажене (pending) або прибране (removed).
  const [pending, setPending] = useState<Blob | null>(null);
  const [removed, setRemoved] = useState(false);
  const [existingUrl, setExistingUrl] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 300);

  const pendingUrl = useMemo(() => (pending ? URL.createObjectURL(pending) : null), [pending]);
  useEffect(() => () => void (pendingUrl && URL.revokeObjectURL(pendingUrl)), [pendingUrl]);

  useEffect(() => {
    if (!campaign?.hasPhoto) return;
    let url: string | null = null;
    let cancelled = false;
    campaignsApi
      .photoBlob(campaign.id)
      .then((b) => {
        if (cancelled) return;
        url = URL.createObjectURL(b);
        setExistingUrl(url);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [campaign?.id, campaign?.hasPhoto]);

  const photoUrl = pendingUrl ?? (removed ? null : existingUrl);

  const goods = useQuery({
    queryKey: ['campaign-goods', dq],
    queryFn: () => campaignsApi.searchGoods(dq),
    enabled: !readOnly && dq.length >= 2,
  });
  const subs = useQuery({ queryKey: ['telegram-subscribers'], queryFn: telegramApi.subscribers, enabled: !readOnly });
  const clientCount = (subs.data ?? []).filter((s) => s.approved && s.partner !== null).length;

  const input = () => ({
    title,
    body,
    linkUrl: linkUrl.trim() === '' ? null : linkUrl.trim(),
    linkLabel,
    items: toItems(items),
  });

  /** Зберігає текст і фото; повертає id чернетки. */
  const persist = async (): Promise<string> => {
    const saved = id ? await campaignsApi.update(id, input()) : await campaignsApi.create(input());
    setId(saved.id);
    if (pending) {
      await campaignsApi.setPhoto(saved.id, pending);
      // Збережене фото лишається в превʼю: тримаємо власний URL, бо ефект завантаження вже не спрацює.
      setExistingUrl(URL.createObjectURL(pending));
      setPending(null);
    } else if (removed) {
      await campaignsApi.clearPhoto(saved.id);
      setExistingUrl(null); // інакше видалене фото «воскресне» у превʼю
    }
    setRemoved(false);
    void qc.invalidateQueries({ queryKey: ['campaigns'] });
    return saved.id;
  };

  const save = useMutation({
    mutationFn: persist,
    onSuccess: () => setInfo('Чернетку збережено'),
  });
  const test = useMutation({
    mutationFn: async () => campaignsApi.sendTest(await persist()),
    onSuccess: (r) => setInfo(`Тест надіслано: ${r.sent}`),
  });
  const send = useMutation({
    mutationFn: async () => campaignsApi.send(await persist()),
    onSuccess: onClose,
  });
  const busy = save.isPending || test.isPending || send.isPending;
  const error = localError ?? (save.error ?? test.error ?? send.error ? errorText(save.error ?? test.error ?? send.error) : null);

  const addGood = (g: GoodHit) => {
    if (items.some((i) => i.dataSourceId === g.dataSourceId && i.goodExternalId === g.goodExternalId)) return;
    setItems([
      ...items,
      {
        dataSourceId: g.dataSourceId,
        goodExternalId: g.goodExternalId,
        name: g.name,
        oldPrice: g.price !== null ? String(g.price) : '',
        newPrice: '',
      },
    ]);
    setQ('');
  };
  const patchItem = (idx: number, patch: Partial<ItemDraft>) =>
    setItems(items.map((it, i) => (i === idx ? { ...it, ...patch } : it)));

  const pickPhoto = async (file: File | undefined) => {
    setLocalError(null);
    if (!file) return;
    try {
      setPending(await compressImage(file));
      setRemoved(false);
    } catch (e) {
      setLocalError((e as Error).message);
    }
  };

  const confirmSend = () => {
    setInfo(null);
    const n = subs.data ? String(clientCount) : 'підключеним';
    if (window.confirm(`Надіслати ${n} клієнтам? Це не можна скасувати.`)) send.mutate();
  };

  const previewItems = toItems(items);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button className="btn btn-ghost btn-sm" onClick={onClose}>
          ← До списку
        </button>
        <h1 className="text-lg font-semibold md:text-xl">{readOnly ? 'Пост' : id ? 'Редагування поста' : 'Новий пост'}</h1>
      </div>

      {readOnly && campaign && (
        <div className="alert py-2 text-sm">
          {campaign.status === 'SENDING' ? 'Надсилається' : 'Надіслано'}: доставлено {campaign.delivered} з {campaign.total}
          {campaign.blocked > 0 && `, бот заблокували ${campaign.blocked}`}
          {campaign.failed > 0 && `, помилок ${campaign.failed}`}. Відправлений пост можна лише переглянути або скопіювати.
        </div>
      )}
      {error && <div className="alert alert-error py-2 text-sm">{error}</div>}
      {info && !error && <div className="alert alert-success py-2 text-sm">{info}</div>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <fieldset disabled={readOnly || busy} className="card-elevated space-y-4 p-4">
          <label className="block space-y-1">
            <span className="text-sm font-medium">Заголовок</span>
            <input
              className="input input-bordered w-full"
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Наприклад: Товар дня"
            />
          </label>

          <div className="space-y-2">
            <span className="text-sm font-medium">Товари</span>
            {!readOnly && (
              <input
                className="input input-bordered input-sm w-full"
                placeholder="Пошук товару за назвою, кодом чи штрихкодом"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            )}
            {(goods.data ?? []).length > 0 && (
              <div className="max-h-48 overflow-y-auto rounded-lg border border-base-200">
                {(goods.data ?? []).map((g) => (
                  <button
                    key={`${g.dataSourceId}:${g.goodExternalId}`}
                    type="button"
                    className="flex w-full items-center justify-between gap-2 border-b border-base-200/60 px-3 py-1.5 text-left text-sm hover:bg-base-200/60"
                    onClick={() => addGood(g)}
                  >
                    <span>
                      {g.name}
                      {g.code && <span className="text-xs text-base-content/40"> · {g.code}</span>}
                    </span>
                    <span className="shrink-0 text-xs text-base-content/50">{g.price !== null ? `${MONEY.format(g.price)} грн` : ''}</span>
                  </button>
                ))}
              </div>
            )}
            {dq.length >= 2 && goods.data && goods.data.length === 0 && (
              <div className="text-xs text-base-content/50">Нічого не знайдено.</div>
            )}
            {items.map((it, idx) => (
              <div key={`${it.dataSourceId}:${it.goodExternalId}`} className="rounded-lg border border-base-200 p-2">
                <div className="flex items-start justify-between gap-2 text-sm">
                  <span className="font-medium">{it.name}</span>
                  {!readOnly && (
                    <button type="button" className="btn btn-ghost btn-xs" onClick={() => setItems(items.filter((_, i) => i !== idx))}>
                      Прибрати
                    </button>
                  )}
                </div>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <label className="space-y-0.5 text-xs text-base-content/60">
                    Було, грн
                    <input
                      className="input input-bordered input-xs w-full"
                      inputMode="decimal"
                      value={it.oldPrice}
                      onChange={(e) => patchItem(idx, { oldPrice: e.target.value })}
                    />
                  </label>
                  <label className="space-y-0.5 text-xs text-base-content/60">
                    Зараз, грн
                    <input
                      className="input input-bordered input-xs w-full"
                      inputMode="decimal"
                      value={it.newPrice}
                      onChange={(e) => patchItem(idx, { newPrice: e.target.value })}
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>

          <label className="block space-y-1">
            <span className="text-sm font-medium">Опис</span>
            <textarea
              className="textarea textarea-bordered h-32 w-full"
              maxLength={3000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </label>

          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_12rem]">
            <label className="block space-y-1">
              <span className="text-sm font-medium">Посилання</span>
              <input
                className="input input-bordered w-full"
                placeholder="https://…"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium">Підпис кнопки</span>
              <input
                className="input input-bordered w-full"
                maxLength={40}
                value={linkLabel}
                onChange={(e) => setLinkLabel(e.target.value)}
              />
            </label>
          </div>

          <div className="space-y-2">
            <span className="text-sm font-medium">Фото</span>
            <div className="flex flex-wrap items-center gap-2">
              {!readOnly && (
                <input
                  type="file"
                  accept="image/*"
                  className="file-input file-input-bordered file-input-sm"
                  onChange={(e) => {
                    void pickPhoto(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              )}
              {!readOnly && photoUrl && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setPending(null);
                    setRemoved(true);
                  }}
                >
                  Прибрати фото
                </button>
              )}
            </div>
            <div className="text-xs text-base-content/50">Фото стискається в браузері до 1280 px, ліміт 2 МБ.</div>
          </div>

          {!readOnly && (
            <div className="flex flex-wrap gap-2 pt-2">
              <button type="button" className="btn btn-outline btn-sm" disabled={busy || !title.trim()} onClick={() => save.mutate()}>
                Зберегти чернетку
              </button>
              <button type="button" className="btn btn-outline btn-sm" disabled={busy || !title.trim()} onClick={() => test.mutate()}>
                Тест собі
              </button>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || !title.trim()} onClick={confirmSend}>
                Надіслати
              </button>
            </div>
          )}
        </fieldset>

        <div className="space-y-2">
          <div className="text-sm font-medium">Так побачить клієнт</div>
          <Preview title={title} items={previewItems} body={body} photoUrl={photoUrl} linkUrl={linkUrl.trim()} linkLabel={linkLabel} />
        </div>
      </div>
    </div>
  );
}
