import { describe, expect, it } from 'vitest';
import { classifySpending, formatRangeLabel, monthRange, rangeToMonth, summarizePeriod } from './periodSummary';
import { Expense } from './types';

function exp(partial: Partial<Expense>): Expense {
  return {
    id: Math.random().toString(36),
    date: '2026-11-10',
    title: '買い物',
    amount: 1000,
    payer: '智明',
    split_ratio: '6:4',
    tomoaki_amount: 600,
    yasuko_amount: 400,
    settlement_status: '未精算',
    category: '食費',
    entry_type: 'expense',
    created_at: '2026-11-10T00:00:00Z',
    updated_at: '2026-11-10T00:00:00Z',
    ...partial,
  };
}

describe('classifySpending', () => {
  it('送金・口座入金・給付金・生活費を区別すること', () => {
    expect(classifySpending(exp({ title: 'ことら送金', category: '収入/入金' }))).toBe('transfer');
    expect(classifySpending(exp({ entry_type: 'kotora_charge' }))).toBe('transfer');
    expect(classifySpending(exp({ title: '振込', memo: '共同口座への入金' }))).toBe('transfer');
    expect(classifySpending(exp({ title: '給付金', amount: -5000, category: '収入/入金' }))).toBe('income');
    expect(classifySpending(exp({ title: 'スーパー' }))).toBe('living');
  });
});

describe('summarizePeriod', () => {
  const expenses = [
    exp({ date: '2026-10-31', amount: 9999 }),
    exp({ date: '2026-11-01', amount: 3000, tomoaki_amount: 1800, yasuko_amount: 1200 }),
    exp({ date: '2026-11-15', title: '送金', amount: 20000, payer: '康子', tomoaki_amount: 12000, yasuko_amount: 8000 }),
    exp({ date: '2026-11-20', title: 'ことら入金', amount: 10000, payer: '智明', tomoaki_amount: 6000, yasuko_amount: 4000 }),
    exp({ date: '2026-11-30', title: '給付金', amount: -5000, category: '収入/入金', tomoaki_amount: -3000, yasuko_amount: -2000 }),
    exp({ date: '2026-12-01', amount: 7777 }),
  ];

  it('期間内の明細だけを区分ごとに集計し、送金分を内訳に出すこと', () => {
    const s = summarizePeriod(expenses, { from: '2026-11-01', to: '2026-11-30' });
    expect(s.living.total).toBe(3000);
    expect(s.transfer.total).toBe(30000);
    expect(s.transfer.count).toBe(2);
    expect(s.transfer.byPayer).toEqual({ 智明: 10000, 康子: 20000, 家族カード: 0 });
    expect(s.income.total).toBe(-5000);
    expect(s.outflowTotal).toBe(33000);
    expect(s.transfer.items.map((e) => e.date)).toEqual(['2026-11-20', '2026-11-15']);
  });

  it('片側だけの範囲指定も扱うこと', () => {
    expect(summarizePeriod(expenses, { from: '2026-12-01', to: null }).living.total).toBe(7777);
    expect(summarizePeriod(expenses, { from: null, to: '2026-10-31' }).living.total).toBe(9999);
  });
});

describe('期間ラベル', () => {
  it('月の範囲を相互変換・表示すること', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(rangeToMonth({ from: '2026-11-01', to: '2026-11-30' })).toBe('2026-11');
    expect(rangeToMonth({ from: '2026-11-01', to: '2026-11-29' })).toBeNull();
    expect(formatRangeLabel({ from: '2026-11-01', to: '2026-11-30' })).toBe('2026年11月');
    expect(formatRangeLabel({ from: '2026-11-03', to: '2026-12-10' })).toBe('2026/11/03〜2026/12/10');
    expect(formatRangeLabel({ from: null, to: null })).toBe('全期間');
  });
});
