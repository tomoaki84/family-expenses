'use client';

import React, { useId, useState } from 'react';
import { calculateItemAdjustment, calculateJointAccountDeposit, isJointAccountContribution } from '../lib/calculator';
import { Expense, NetSettlement, SettlementBasis, SettlementLine, SettlementMethod } from '../lib/types';
import { ArrowRight, CheckCircle2, ChevronDown, Plus, Receipt, Sparkles, Trash2, Edit3 } from 'lucide-react';

const recentExpenseCount = 10;
const expenseBreakdown = [
  { key: 'personalAdvance', label: '立替', amountLabel: '支出額' },
  { key: 'familyCard', label: '家族カードの負担調整', amountLabel: '支出額' },
  { key: 'incomeOffset', label: '返金や給付金の相殺', amountLabel: '返金・受取額' },
] as const;

function formatYen(amount: number) {
  return `¥${amount.toLocaleString('ja-JP')}`;
}

function SettlementBreakdownRow({ label, amountLabel, amount, basis, details }: {
  label: string;
  amountLabel: string;
  amount: number;
  basis: SettlementBasis[];
  details?: SettlementLine[];
}) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();

  return (
    <div className="mt-2 space-y-1 rounded-lg bg-white/10 px-2 py-1.5 text-xs">
      {details?.length ? (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={detailsId}
          onClick={() => setExpanded((open) => !open)}
          className="group flex min-h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-md text-left font-semibold hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-amber-200"
        >
          <span>{label}</span>
          <span className="flex shrink-0 items-center gap-2 tabular-nums">
            {formatYen(amount)}
            <ChevronDown aria-hidden="true" className="h-4 w-4 group-aria-expanded:rotate-180" />
          </span>
        </button>
      ) : (
        <dl className="flex justify-between gap-3 font-semibold">
          <dt>{label}</dt>
          <dd className="tabular-nums">{formatYen(amount)}</dd>
        </dl>
      )}
      {basis.length > 0 && (
        <ul className="space-y-1 text-sky-100">
          {basis.map((group) => (
            <li key={JSON.stringify([group.payer, group.ratio, Math.sign(group.amount)])}
              className="flex flex-wrap gap-x-2 tabular-nums">
              <span>{amountLabel} {formatYen(group.amount)}</span>
              <span>負担割合 {group.ratio}</span>
              {group.ratio === '実額指定' && (
                <span className="basis-full">智明 {formatYen(group.tomoakiAmount)} ／ 康子 {formatYen(group.yasukoAmount)}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {details?.length ? (
        <ul id={detailsId} hidden={!expanded} className="divide-y divide-white/15 border-t border-white/20">
          {expanded && details.map(({ expense, adjustment }) => (
            <li key={expense.id} className="py-2">
              <div className="flex justify-between gap-2">
                <span className="min-w-0 break-words font-semibold">{expense.title}</span>
                <span className="shrink-0 tabular-nums">精算分 {formatYen(adjustment)}</span>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-2 text-sky-100">
                <span>{expense.date}</span>
                <span>支払者 {expense.payer}</span>
                <span>支出額 {formatYen(expense.amount)}</span>
                <span>負担割合 {expense.split_ratio || '6:4'}</span>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

interface DashboardTabProps {
  expenses: Expense[];
  settlement: NetSettlement;
  onSettleAll: (method: SettlementMethod) => Promise<void>;
  onEditExpense: (expense: Expense) => void;
  onAddNewExpense: () => void;
  onDeleteExpense?: (id: string) => Promise<void>;
  onNavigateToList?: () => void;
}

export const DashboardTab: React.FC<DashboardTabProps> = ({
  expenses,
  settlement,
  onSettleAll,
  onEditExpense,
  onAddNewExpense,
  onDeleteExpense,
  onNavigateToList,
}) => {
  const [isSettling, setIsSettling] = useState(false);
  const [settlementMethod, setSettlementMethod] = useState<SettlementMethod>('direct');
  const [showAllUnsettled, setShowAllUnsettled] = useState(false);
  const deposit = settlementMethod === 'joint-account' ? calculateJointAccountDeposit(settlement) : null;
  const paymentDirection = deposit ? `${deposit.payer} → 共同口座` : settlement.direction;
  const paymentAmount = deposit?.amount ?? settlement.amount;
  const directions = [
    { key: 'yasukoToTomoaki', label: '康子 → 智明の合計' },
    { key: 'tomoakiToYasuko', label: '智明 → 康子の合計' },
  ] as const;
  const showContributionBreakdown = directions.some(({ key }) => settlement.jointAccount[key] > 0);

  // 今月の支出集計
  const currentMonth = new Date().toISOString().slice(0, 7); // YYYY-MM
  const thisMonthExpenses = expenses.filter((e) => e.date.startsWith(currentMonth));
  const thisMonthTotal = thisMonthExpenses.reduce((sum, e) => sum + e.amount, 0);
  const thisMonthTomoaki = thisMonthExpenses.reduce((sum, e) => sum + e.tomoaki_amount, 0);
  const thisMonthYasuko = thisMonthExpenses.reduce((sum, e) => sum + e.yasuko_amount, 0);

  const unsettledList = expenses.filter((e) => e.settlement_status === '未精算');
  const visibleUnsettled = showAllUnsettled ? unsettledList : unsettledList.slice(0, recentExpenseCount);

  const handleSettleClick = async () => {
    if (settlement.amount === 0) {
      return;
    }
    const paymentMethod = deposit ? '共同口座への入金' : '直接送金';
    const confirmMessage = `${paymentMethod}（${paymentDirection}、¥${paymentAmount.toLocaleString()}）は完了しましたか？\n\n未精算の明細 ${settlement.unsettledCount} 件を一括で「精算済」にします。`;
    if (window.confirm(confirmMessage)) {
      setIsSettling(true);
      try {
        await onSettleAll(settlementMethod);
        alert('精算を完了しました！');
      } catch (err) {
        console.error(err);
        alert('精算処理に失敗しました');
      } finally {
        setIsSettling(false);
      }
    }
  };

  const handleDirectDelete = async (e: React.MouseEvent, exp: Expense) => {
    e.stopPropagation();
    if (!onDeleteExpense) return;
    if (window.confirm(`「${exp.title} (¥${exp.amount.toLocaleString()})」を削除しますか？`)) {
      try {
        await onDeleteExpense(exp.id);
      } catch (err) {
        console.error(err);
        alert('削除に失敗しました');
      }
    }
  };

  return (
    <div className="space-y-5 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-6 pb-20 md:pb-8 items-start">
      {/* 左カラム（PC時 5/12）：要精算カード & 今月のサマリー */}
      <div className="space-y-5 lg:col-span-5 min-w-0">
        {/* 1. 要精算額 ハイライトカード */}
        <div className="bg-linear-to-br from-sky-600 to-indigo-700 text-white rounded-2xl p-5 shadow-lg relative overflow-hidden">
          <div className="absolute top-0 right-0 translate-x-4 -translate-y-4 w-28 h-28 bg-white/10 rounded-full blur-xl pointer-events-none" />

          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold tracking-wide text-sky-100 flex items-center space-x-1">
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              <span>現在の要精算状況</span>
            </span>
            <span className="text-[11px] bg-white/20 px-2 py-0.5 rounded-full font-medium">
              未精算 {settlement.unsettledCount} 件
            </span>
          </div>

          <div>
            <div className="text-xs text-sky-100">差し引きの精算額</div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <div className="text-3xl font-extrabold tabular-nums tracking-tight">{formatYen(settlement.amount)}</div>
              <div className="text-base font-bold text-amber-200">
                {settlement.amount > 0 ? settlement.direction.replace('➔', '→') : '送金不要'}
              </div>
            </div>
          </div>

          {settlement.unsettledCount > 0 ? (
            <div className="mt-3 divide-y divide-white/20 rounded-xl bg-slate-950/20 px-3 text-sm">
              {directions.map(({ key, label }) => {
                const total = settlement[key];
                const jointAccount = settlement.jointAccount[key];
                const basis = settlement.basis[key];
                return (
                  <div key={key} className="py-2">
                    <dl className="flex justify-between gap-3">
                      <dt className="text-sky-100">{label}</dt>
                      <dd className="font-semibold tabular-nums">{formatYen(total)}</dd>
                    </dl>
                    {showContributionBreakdown && (
                      <SettlementBreakdownRow label="うち共同口座への入金分" amountLabel="入金額"
                        amount={jointAccount} basis={basis.jointAccount} />
                    )}
                    {expenseBreakdown.map(({ key: category, label, amountLabel }) => {
                      const groups = basis[category];
                      if (groups.length === 0) return null;
                      const details = category === 'incomeOffset' ? undefined : settlement.details[key][category];

                      return (
                        <SettlementBreakdownRow key={category} label={label} amountLabel={amountLabel}
                          amount={groups.reduce((sum, group) => sum + group.adjustment, 0)}
                          basis={groups} details={details} />
                      );
                    })}
                  </div>
                );
              })}
              {settlement.tomoakiToYasuko + settlement.yasukoToTomoaki > 0 && (
                <details className="text-xs text-sky-100">
                  <summary className="cursor-pointer rounded-sm py-2 font-medium focus-visible:outline-2 focus-visible:outline-amber-200">
                    計算のヒント
                  </summary>
                  <p className="pb-2 leading-relaxed">
                    負担割合は智明・康子の順です。内訳の小計は精算に反映される金額です。
                  </p>
                </details>
              )}
            </div>
          ) : (
            <p className="mt-2 text-xs text-sky-100">未精算の明細はありません</p>
          )}

          {settlement.amount > 0 && (
            <>
              <fieldset disabled={isSettling} className="mt-4">
                <legend className="mb-1.5 text-xs text-sky-100">精算方法</legend>
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-950/20 p-1">
                  <label className="cursor-pointer">
                    <input type="radio" name="settlement-method" className="peer sr-only" checked={settlementMethod === 'direct'} onChange={() => setSettlementMethod('direct')} />
                    <span className="block rounded-lg px-2 py-2 text-center text-sm font-bold peer-checked:bg-white peer-checked:text-sky-800 peer-focus-visible:ring-2 peer-focus-visible:ring-amber-200">直接送金</span>
                  </label>
                  <label className="cursor-pointer">
                    <input type="radio" name="settlement-method" className="peer sr-only" checked={settlementMethod === 'joint-account'} onChange={() => setSettlementMethod('joint-account')} />
                    <span className="block rounded-lg px-2 py-2 text-center text-sm font-bold peer-checked:bg-white peer-checked:text-sky-800 peer-focus-visible:ring-2 peer-focus-visible:ring-amber-200">共同口座に入金</span>
                  </label>
                </div>
              </fieldset>
              {deposit && (
                <div className="mt-3 border-t border-white/20 pt-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <span className="text-sm font-semibold text-sky-100">{paymentDirection}</span>
                    <span className="text-lg font-bold tabular-nums">入金額 {formatYen(paymentAmount)}</span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-sky-100">
                    精算額 {formatYen(settlement.amount)} ÷ {deposit.recipient}の持分 {deposit.recipientShare}%（円単位に四捨五入）
                  </p>
                </div>
              )}
              <button
                onClick={handleSettleClick}
                disabled={isSettling}
                className="mt-4 w-full bg-white text-sky-700 hover:bg-sky-50 active:scale-[0.99] font-bold text-sm py-2.5 px-4 rounded-xl shadow-xs transition-all flex items-center justify-center space-x-1 disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>{isSettling ? '処理中...' : '精算済みにする（一括完了）'}</span>
              </button>
            </>
          )}
        </div>

        {/* 2. 今月の支出サマリーカード */}
        <div className="bg-white rounded-2xl p-4 md:p-5 border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              今月の支出状況 ({currentMonth})
            </h2>
            <span className="text-xs text-slate-400">{thisMonthExpenses.length} 件</span>
          </div>
          <div className="text-2xl font-black text-slate-900 mb-3">
            ¥{thisMonthTotal.toLocaleString()}
          </div>
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
            <div className="bg-slate-50 p-2.5 rounded-lg">
              <span className="text-slate-500 block text-[11px]">智明 負担実額</span>
              <span className="font-bold text-slate-800 text-sm">
                ¥{thisMonthTomoaki.toLocaleString()}
              </span>
            </div>
            <div className="bg-slate-50 p-2.5 rounded-lg">
              <span className="text-slate-500 block text-[11px]">康子 負担実額</span>
              <span className="font-bold text-slate-800 text-sm">
                ¥{thisMonthYasuko.toLocaleString()}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 右カラム（PC時 7/12）：直近の未精算支出 */}
      <div className="bg-white rounded-2xl p-4 md:p-5 border border-slate-200 shadow-2xs lg:col-span-7 min-w-0">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center space-x-1">
            <Receipt className="w-3.5 h-3.5 text-slate-400" />
            <span>未精算の明細 ({settlement.unsettledCount}件)</span>
          </h2>
          <div className="flex items-center space-x-3">
            {onNavigateToList && (
              <button
                onClick={onNavigateToList}
                className="hidden sm:inline-flex items-center space-x-1 text-xs font-semibold text-slate-600 hover:text-sky-600 cursor-pointer"
              >
                <span>一覧・連続登録へ</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              onClick={onAddNewExpense}
              className="text-xs font-semibold text-sky-600 hover:text-sky-700 flex items-center space-x-0.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>手動追加</span>
            </button>
          </div>
        </div>

        {unsettledList.length === 0 ? (
          <div className="text-center py-10 text-slate-400 text-xs">
            未精算の支出はありません
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {visibleUnsettled.map((exp) => {
              const { tomoakiAdj } = calculateItemAdjustment(exp);
              const adjustmentDirection = tomoakiAdj > 0 ? '智明 → 康子' : '康子 → 智明';
              return (
                <div
                  key={exp.id}
                  onClick={() => onEditExpense(exp)}
                  className="py-3 flex items-center justify-between cursor-pointer hover:bg-slate-50/80 -mx-2 px-2 rounded-lg transition-colors group"
                >
                  <div>
                    <div className="font-medium text-slate-900 text-sm flex items-center space-x-1.5">
                      <span>{exp.title}</span>
                      <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded font-normal">
                        {exp.payer}
                      </span>
                      {exp.category && (
                        <span className="hidden sm:inline text-[10px] text-slate-400">
                          · {exp.category}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {exp.date} · 割合 {exp.split_ratio}
                      {exp.memo && <span className="ml-2 text-slate-400">💬 {exp.memo}</span>}
                    </div>
                    {isJointAccountContribution(exp) && (
                      <span className="mt-1 inline-block rounded bg-sky-50 px-1.5 text-[11px] font-medium text-sky-800">
                        共同口座への入金
                      </span>
                    )}
                  </div>

                  <div className="flex items-center space-x-3">
                    <div className="text-right">
                      <div className="font-bold text-slate-900 text-sm">
                        ¥{exp.amount.toLocaleString()}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        智: {formatYen(exp.tomoaki_amount)} / 康: {formatYen(exp.yasuko_amount)}
                      </div>
                      <div className="mt-1 whitespace-nowrap text-xs font-medium tabular-nums text-sky-800">
                        {tomoakiAdj === 0 ? '調整なし' : `${adjustmentDirection} ${formatYen(Math.abs(tomoakiAdj))}`}
                      </div>
                    </div>
                    {onDeleteExpense && (
                      <div className="hidden md:flex items-center space-x-1 opacity-70 group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditExpense(exp);
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-sky-600 hover:bg-sky-50 cursor-pointer"
                          title="編集"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => handleDirectDelete(e, exp)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="削除"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {unsettledList.length > recentExpenseCount && (
          <button
            type="button"
            aria-expanded={showAllUnsettled}
            onClick={() => setShowAllUnsettled((showAll) => !showAll)}
            className="mt-3 w-full cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-50"
          >
            {showAllUnsettled ? `直近${recentExpenseCount}件に戻す` : `未精算の明細をすべて表示（${unsettledList.length}件）`}
          </button>
        )}
      </div>
    </div>
  );
};
