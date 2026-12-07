import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, Phone } from 'lucide-react';
import { fmt } from '@/shared/lib/format';
import { Card, DataAsOf, Empty, Row, initials, useDashboardActions } from './ui';

const FIRST = 10;

/** «Актуальне на сьогодні»: замовити, подорожчало, перестали купувати. */
export function TodayPage() {
  const q = useDashboardActions();
  const data = q.data;

  return (
    <div className="mx-auto flex max-w-md flex-col gap-3.5 pb-8 text-[#F5F5F7]">
      <div className="flex items-center gap-2.5">
        <Link
          to="/"
          aria-label="Назад на дашборд"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1B1B1F]"
        >
          <ChevronLeft size={22} aria-hidden />
        </Link>
        <h1 className="text-xl font-bold">Актуальне на сьогодні</h1>
      </div>

      {q.isLoading && <Empty text="Рахуємо…" />}
      {q.isError && <Empty text="Не вдалося завантажити. Оновіть сторінку." />}

      {data && (
        <>
          <div className="text-[13px] text-[#A6A6AE]">
            <DataAsOf at={data.dataAsOf} />
          </div>

          <List
            title="Замовити"
            hint="вистачить на 14 днів або менше"
            items={data.reorder}
            render={(r) => (
              <Row
                key={r.goodId}
                mark={`${r.daysLeft}д`}
                title={r.name}
                sub={`залишок ${fmt.num(r.stock, 2)} ${r.unit ?? ''} · ~${fmt.num(r.perDay, 2)} на день${
                  r.supplierName ? ` · ${r.supplierName}` : ''
                }`}
                right={r.stock <= 0 ? 'немає' : `${r.daysLeft} дн.`}
                tone={r.daysLeft <= 7 ? 'text-[#FBBF24]' : ''}
                sub2={r.lastPrice === null ? undefined : `закупка ${fmt.money(r.lastPrice, 2)}`}
              />
            )}
          />

          <List
            title="Подорожчало в закупці"
            hint="а ціна продажу не змінилась"
            items={data.priceRises}
            render={(r) => (
              <Row
                key={r.goodId}
                mark={`+${Math.round(r.risePct)}%`}
                title={r.name}
                sub={
                  <>
                    закупка {fmt.money(r.buyPrev, 2)} → {fmt.money(r.buyLast, 2)}
                    <br />
                    продаж {fmt.money(r.salePrice, 2)} без змін
                  </>
                }
                right={`${r.marginAfter}%`}
                tone="text-[#FF8A8A]"
                sub2={`маржа була ${r.marginBefore}%`}
              />
            )}
          />

          <List
            title="Перестали купувати"
            hint="удвічі довше за звичне"
            items={data.lostCustomers}
            render={(c) => (
              <div key={c.customerId} className="flex items-center gap-2">
                <Link to={`/customers/${c.customerId}`} className="block min-w-0 flex-1">
                  <Row
                    mark={initials(c.name)}
                    title={c.name}
                    sub={`зазвичай раз на ${c.usualDays} дн.`}
                    right={`${c.daysSince} дн.`}
                    sub2={`за рік ${fmt.money(c.yearRevenue)}`}
                  />
                </Link>
                {c.phone && (
                  <a
                    href={`tel:${c.phone.replace(/[^+\d]/g, '')}`}
                    aria-label={`Подзвонити: ${c.name}`}
                    className="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-[#26262B]"
                  >
                    <Phone size={18} aria-hidden />
                  </a>
                )}
              </div>
            )}
          />
        </>
      )}
    </div>
  );
}

function List<T>({
  title,
  hint,
  items,
  render,
}: {
  title: string;
  hint: string;
  items: T[];
  render: (item: T) => ReactNode;
}) {
  const [all, setAll] = useState(false);
  return (
    <Card title={`${title} · ${items.length}`}>
      <p className="text-xs text-[#A6A6AE]">{hint}</p>
      {items.length === 0 && <Empty text="Зараз нічого немає" />}
      {(all ? items : items.slice(0, FIRST)).map(render)}
      {items.length > FIRST && (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="mt-1 min-h-[44px] w-full rounded-full bg-[#26262B] text-sm font-semibold"
        >
          {all ? 'Згорнути' : `Показати всі (${items.length})`}
        </button>
      )}
    </Card>
  );
}
