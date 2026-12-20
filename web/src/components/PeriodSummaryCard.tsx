'use client';

import React, { useMemo } from 'react';
import { ChevronDown } from 'lucide-react';
import { Expense, Payer } from '../lib/types';
import { DateRange, formatRangeLabel, KindSummary, summarizePeriod } from '../lib/periodSummary';

interface PeriodSummaryCardProps {
  expenses: Expense[];
  range: DateRange;
}

const yen = (n: number) => `${n < 0 ? '-' : ''}¥${Math.abs(n).toLocaleString()}`;
const PAYERS: Payer[] = ['智明', '康子', '家族カード'];

function ItemList({ items }: { items: Expense[] }) {
  if (items.length === 0) {
    return <p className="py-2 text-center text-[11px] text-slate-400">該当する明細はありません</p>;
  }
  return (
    <ul className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
      {items.map((e) => (
        <li key={e.id} className="flex items-center gap-2 py-1.5">
          <span className="w-20 shrink-0 tabular-nums text-slate-400">{e.date.slice(0, 10).replace(/-/g, '/')}</span>
          <span className="min-w-0 flex-1 truncate text-slate-700" title={e.memo ?? undefined}>
            {e.title}
          </span>
          <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{e.payer}</span>
          <span className="w-20 shrink-0 text-right font-bold tabular-nums text-slate-800">{yen(e.amount)}</span>
        </li>
      ))}
    </ul>
  );
}

function KindRow({
  label,
  note,
  kind,
  accent,
  indent = false,
  showPayers = false,
}: {
  label: string;
  note: string;
  kind: KindSummary;
  accent: string;
  indent?: boolean;
  showPayers?: boolean;
}) {
  return (
    <details className={`group rounded-xl border border-slate-200 ${indent ? 'ml-4' : ''}`}>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 md:min-h-11 [&::-webkit-details-marker]:hidden">
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${accent}`} />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold text-slate-800">{label}</span>
          <span className="block text-[11px] text-slate-400">{note}</span>
        </span>
        <span className="text-right">
          <span className="block text-sm font-bold tabular-nums text-slate-900">{yen(kind.total)}</span>
          <span className="block text-[11px] text-slate-400">{kind.count}件</span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-2 border-t border-slate-100 px-3 pb-3 pt-2">
        {showPayers && (
          <div className="grid grid-cols-3 gap-1.5 text-center">
            {PAYERS.map((p) => (
              <div key={p} className="rounded-lg bg-slate-50 px-2 py-1.5">
                <div className="text-[10px] text-slate-500">{p}から</div>
                <div className="text-xs font-bold tabular-nums text-slate-800">{yen(kind.byPayer[p])}</div>
              </div>
            ))}
          </div>
        )}
        <div className="flex justify-between text-[11px] text-slate-500">
          <span>智明負担 {yen(kind.tomoaki)}</span>
          <span>康子負担 {yen(kind.yasuko)}</span>
        </div>
        <ItemList items={kind.items} />
      </div>
    </details>
  );
}

export const PeriodSummaryCard: React.FC<PeriodSummaryCardProps> = ({ expenses, range }) => {
  const summary = useMemo(() => summarizePeriod(expenses, range), [expenses, range]);
  const outflowCount = summary.living.count + summary.transfer.count;

  return (
    <div className="bg-white rounded-2xl p-4 md:p-5 border border-slate-200 shadow-2xs space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider">期間の支出 ({formatRangeLabel(range)})</h2>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900">{yen(summary.outflowTotal)}</p>
        </div>
        <p className="text-[11px] text-slate-400">生活費 + 送金・口座入金 / {outflowCount}件</p>
      </div>

      <div className="space-y-2">
        <KindRow
          label="生活費"
          note="買い物・固定費などの支出"
          kind={summary.living}
          accent="bg-sky-600"
        />
        <KindRow
          label="送金・口座入金"
          note="ことら送金・共同口座への入金など"
          kind={summary.transfer}
          accent="bg-amber-500"
          showPayers
        />
        <KindRow
          label="収入・相殺（支出合計には含めない）"
          note="給付金・お祝い金・マイナス明細"
          kind={summary.income}
          accent="bg-emerald-500"
        />
      </div>
    </div>
  );
};
