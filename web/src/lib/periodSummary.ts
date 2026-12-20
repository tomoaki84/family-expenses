import { isJointAccountContribution } from './calculator';
import { Expense, Payer } from './types';

export interface DateRange {
  /** YYYY-MM-DD（含む）。null は下限なし */
  from: string | null;
  /** YYYY-MM-DD（含む）。null は上限なし */
  to: string | null;
}

/** 期間集計での明細の区分 */
export type SpendingKind = 'living' | 'transfer' | 'income';

export interface KindSummary {
  total: number;
  count: number;
  tomoaki: number;
  yasuko: number;
  byPayer: Record<Payer, number>;
  items: Expense[];
}

export interface PeriodSummary {
  /** 生活費支出 + 送金・口座入金 */
  outflowTotal: number;
  living: KindSummary;
  transfer: KindSummary;
  income: KindSummary;
}

/**
 * 明細を期間集計用の区分に分ける。
 * - transfer: ことら送金・共同口座への入金など、夫婦間・口座間のお金の移動
 * - income: 給付金・お祝い金などの受領や、マイナス金額の相殺
 * - living: それ以外の生活費支出
 */
export function classifySpending(exp: Expense): SpendingKind {
  if (isJointAccountContribution(exp)) return 'transfer';
  if (exp.amount < 0 || exp.entry_type === 'income_offset' || exp.category === '収入/入金') return 'income';
  return 'living';
}

export function isInRange(date: string, range: DateRange): boolean {
  const d = date.slice(0, 10);
  if (range.from && d < range.from) return false;
  if (range.to && d > range.to) return false;
  return true;
}

function emptyKind(): KindSummary {
  return {
    total: 0,
    count: 0,
    tomoaki: 0,
    yasuko: 0,
    byPayer: { 智明: 0, 康子: 0, 家族カード: 0 },
    items: [],
  };
}

export function summarizePeriod(expenses: Expense[], range: DateRange): PeriodSummary {
  const summary = { living: emptyKind(), transfer: emptyKind(), income: emptyKind() };

  for (const exp of expenses) {
    if (!exp.date || !isInRange(exp.date, range)) continue;
    const kind = summary[classifySpending(exp)];
    kind.total += exp.amount;
    kind.count += 1;
    kind.tomoaki += exp.tomoaki_amount;
    kind.yasuko += exp.yasuko_amount;
    kind.byPayer[exp.payer] = (kind.byPayer[exp.payer] ?? 0) + exp.amount;
    kind.items.push(exp);
  }

  for (const kind of Object.values(summary)) {
    kind.items.sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
  }

  return {
    outflowTotal: summary.living.total + summary.transfer.total,
    ...summary,
  };
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}

export function toDateString(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 'YYYY-MM' の月初〜月末 */
export function monthRange(month: string): DateRange {
  const [y, m] = month.split('-').map(Number);
  return { from: `${month}-01`, to: toDateString(new Date(y, m, 0)) };
}

/** 範囲がちょうど1ヶ月分なら 'YYYY-MM' を返す */
export function rangeToMonth(range: DateRange): string | null {
  if (!range.from || !range.to) return null;
  const month = range.from.slice(0, 7);
  const full = monthRange(month);
  return full.from === range.from && full.to === range.to ? month : null;
}

export function formatRangeLabel(range: DateRange): string {
  const month = rangeToMonth(range);
  if (month) {
    const [y, m] = month.split('-');
    return `${y}年${Number(m)}月`;
  }
  const fmt = (s: string) => s.replace(/-/g, '/');
  if (!range.from && !range.to) return '全期間';
  if (!range.from) return `〜${fmt(range.to!)}`;
  if (!range.to) return `${fmt(range.from)}〜`;
  return `${fmt(range.from)}〜${fmt(range.to)}`;
}
