import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { dashboardApi } from '../api';

export const useDashboardActions = () =>
  useQuery({
    queryKey: ['dashboard-actions'],
    queryFn: () => dashboardApi.actions(),
    staleTime: 5 * 60_000,
  });

const STALE_MS = 2 * 60 * 60_000;

/** «дані на 18:40»; червоним, коли синхронізації давно не було. */
export function DataAsOf({ at }: { at: string | null | undefined }) {
  if (at === undefined) return null;
  if (at === null) return <span className="text-[#FF8A8A]">дані ще не синхронізовані</span>;
  const date = new Date(at);
  const today = date.toDateString() === new Date().toDateString();
  const text = date.toLocaleString('uk-UA', {
    ...(today ? {} : { day: '2-digit', month: '2-digit' }),
    hour: '2-digit',
    minute: '2-digit',
  });
  const stale = Date.now() - date.getTime() > STALE_MS;
  return <span className={stale ? 'text-[#FF8A8A]' : ''}>дані на {text}</span>;
}

export function Card({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <section className="rounded-[22px] bg-[#1B1B1F] px-4 py-3.5">
      <div className="flex items-baseline justify-between gap-2 pb-1">
        <h2 className="text-base font-semibold">{title}</h2>
        {aside && <span className="text-xs text-[#A6A6AE]">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

export function Row({
  mark,
  title,
  sub,
  right,
  sub2,
  tone = '',
}: {
  mark: string;
  title: ReactNode;
  sub: ReactNode;
  right: string;
  sub2?: string;
  tone?: string;
}) {
  return (
    <div className="flex items-center gap-3 py-2.5">
      <div className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-[#26262B] text-xs font-bold">
        {mark}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[15px] font-medium leading-snug">{title}</div>
        <div className="text-xs text-[#A6A6AE]">{sub}</div>
      </div>
      <div className="flex-none text-right">
        <div className={`text-[15px] font-semibold tabular-nums ${tone}`}>{right}</div>
        {sub2 && <div className="text-xs text-[#A6A6AE]">{sub2}</div>}
      </div>
    </div>
  );
}

export const initials = (name: string): string =>
  name
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?';

export const Empty = ({ text }: { text: string }) => (
  <p className="py-3 text-sm text-[#A6A6AE]">{text}</p>
);
