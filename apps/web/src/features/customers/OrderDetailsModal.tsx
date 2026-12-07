import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import type { CustomerOrderDetailsDto, StockCardDocRef } from '@unipro-crm/shared-types';
import { fmt } from '@/shared/lib/format';

interface Props {
  order: StockCardDocRef | null;
  /** Ключ кешу без id документа. */
  queryKey: unknown[];
  load: (docId: string) => Promise<CustomerOrderDetailsDto>;
  onClose: () => void;
}

export function OrderDetailsModal({ order, queryKey, load, onClose }: Props) {
  const open = order !== null;

  const q = useQuery({
    queryKey: [...queryKey, order?.id],
    queryFn: () => load(order!.id),
    enabled: open,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (!open) return;
    // Capture + stopPropagation: якщо документ відкрито поверх іншого вікна,
    // Esc закриває лише документ.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!order) return null;
  const items = q.data?.items ?? [];

  // Портал: відступи батьківської сторінки (space-y-*) не мають зсувати бекдроп.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/40 sm:items-center sm:p-3"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-3xl flex-col overflow-hidden bg-base-100 shadow-2xl sm:max-h-[90vh] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-base-200 px-4 py-3 md:px-5 md:py-4">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold md:text-base">
              {order.docTypeLabel} № {order.docNum ?? '—'}
            </h2>
            <p className="mt-0.5 text-xs text-base-content/50">
              {fmt.datetime(order.dateTime)}
              {order.storeName ? ` · ${order.storeName}` : ''}
            </p>
            {order.description && (
              <p className="mt-1 text-xs text-base-content/60">{order.description}</p>
            )}
          </div>
          <button type="button" className="btn btn-ghost btn-sm btn-circle" onClick={onClose} aria-label="Закрити">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-auto">
          {q.isLoading && (
            <div className="flex justify-center py-12">
              <span className="loading loading-spinner text-primary" />
            </div>
          )}
          {q.error && (
            <div className="py-12 text-center text-sm text-error">Не вдалося завантажити вміст накладної</div>
          )}
          {q.data && items.length === 0 && (
            <div className="py-12 text-center text-sm text-base-content/40">У документі немає позицій</div>
          )}

          {items.length > 0 && (
            <>
              {/* Mobile */}
              <ul className="divide-y divide-base-200 md:hidden">
                {items.map((it) => (
                  <li key={it.id} className="px-4 py-3">
                    <div className="text-sm font-medium">{it.goodName ?? `Товар #${it.goodId}`}</div>
                    {it.goodCode && (
                      <div className="font-mono text-[10px] text-base-content/40">{it.goodCode}</div>
                    )}
                    <div className="mt-1 flex items-center justify-between text-xs">
                      <span className="text-base-content/60">
                        {fmt.num(it.qtty, 2)} × {fmt.money(it.priceOut, 2)}
                        {it.discount > 0 && ` · −${fmt.num(it.discount, 2)}%`}
                      </span>
                      <span className="font-semibold tabular-nums">{fmt.money(it.sum, 2)}</span>
                    </div>
                  </li>
                ))}
              </ul>

              {/* Desktop */}
              <table className="table table-sm hidden md:table">
                <thead className="sticky top-0 bg-base-100">
                  <tr className="border-b border-base-200 text-xs text-base-content/40">
                    <th>#</th>
                    <th>Товар</th>
                    <th className="text-right">К-сть</th>
                    <th className="text-right">Ціна</th>
                    <th className="text-right">Знижка</th>
                    <th className="text-right">Сума</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it, i) => (
                    <tr key={it.id} className="border-b border-base-100">
                      <td className="text-xs text-base-content/40">{i + 1}</td>
                      <td>
                        <div className="text-xs font-medium">{it.goodName ?? `Товар #${it.goodId}`}</div>
                        {it.goodCode && (
                          <div className="font-mono text-[10px] text-base-content/40">{it.goodCode}</div>
                        )}
                      </td>
                      <td className="text-right text-xs tabular-nums">{fmt.num(it.qtty, 2)}</td>
                      <td className="text-right text-xs tabular-nums">{fmt.money(it.priceOut, 2)}</td>
                      <td className="text-right text-xs tabular-nums text-base-content/50">
                        {it.discount > 0 ? `${fmt.num(it.discount, 2)}%` : '—'}
                      </td>
                      <td className="text-right text-xs font-semibold tabular-nums">{fmt.money(it.sum, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-base-200 px-4 py-3 text-sm md:px-5">
          <span className="text-base-content/50">{items.length} поз.</span>
          <span className="font-semibold tabular-nums">Разом: {fmt.money(order.docSum, 2)}</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
