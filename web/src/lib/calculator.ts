import { Expense, NetSettlement, SettlementBasis, SettlementCategory } from './types';

export interface SplitResult {
  tomoakiAmount: number;
  yasukoAmount: number;
}

/**
 * 金額と割合から智明・康子の負担額を計算
 * 端数は四捨五入し、tomoakiAmount + yasukoAmount === amount を常に保証
 */
export function calculateSplit(amount: number, ratio: string): SplitResult {
  if (ratio === '智明全額') {
    return { tomoakiAmount: amount, yasukoAmount: 0 };
  }
  if (ratio === '康子全額') {
    return { tomoakiAmount: 0, yasukoAmount: amount };
  }
  if (ratio === '5:5' || ratio === '折半' || ratio === '半分') {
    const tomo = Math.round(amount * 0.5);
    return { tomoakiAmount: tomo, yasukoAmount: amount - tomo };
  }
  if (ratio === '6:4') {
    const tomo = Math.round(amount * 0.6);
    return { tomoakiAmount: tomo, yasukoAmount: amount - tomo };
  }
  if (ratio === '1:2') {
    const tomo = Math.round(amount * (1.0 / 3.0));
    return { tomoakiAmount: tomo, yasukoAmount: amount - tomo };
  }

  // "7:3" などの汎用解析
  const match = ratio.match(/^(\d+):(\d+)$/);
  if (match) {
    const a = parseInt(match[1], 10);
    const b = parseInt(match[2], 10);
    if (a + b > 0) {
      const tomo = Math.round(amount * (a / (a + b)));
      return { tomoakiAmount: tomo, yasukoAmount: amount - tomo };
    }
  }

  // デフォルト 6:4
  const tomo = Math.round(amount * 0.6);
  return { tomoakiAmount: tomo, yasukoAmount: amount - tomo };
}

/**
 * 1件の支出に対する「精算調整額」を算出（ExcelのJ列・K列の計算式に準拠）
 * - 家族カード口座は「ことら入金（智明60%:康子40%）」で既に6:4の共有資金になっている前提
 *   - 智明全額の買い物 ➔ 智明が40%（康子資金分）を精算 (+0.4)
 *   - 康子全額の買い物 ➔ 康子が60%（智明資金分）を精算 (-0.6)
 *   - 5:5の買い物 ➔ 康子が10%を精算 (-0.1)
 *   - 6:4の共通買い物 ➔ 精算0円（調整不要）
 * @returns tomoakiAdj: プラスなら「智明 ➔ 康子」、マイナスなら「康子 ➔ 智明」
 */
export function calculateItemAdjustment(exp: Pick<Expense, 'amount' | 'payer' | 'tomoaki_amount' | 'yasuko_amount'>): {
  tomoakiAdj: number;
  yasukoAdj: number;
} {
  if (exp.payer === '家族カード') {
    const familyCardTomoakiFunded = Math.round(exp.amount * 0.6);
    const tomoakiAdj = exp.tomoaki_amount - familyCardTomoakiFunded;
    return {
      tomoakiAdj,
      yasukoAdj: -tomoakiAdj,
    };
  } else if (exp.payer === '智明') {
    // 智明が個人の財布から全額立替 -> 康子負担分を康子が支払う
    return {
      tomoakiAdj: -exp.yasuko_amount,
      yasukoAdj: exp.yasuko_amount,
    };
  } else {
    // 康子が個人の財布から全額立替 -> 智明負担分を智明が支払う
    return {
      tomoakiAdj: exp.tomoaki_amount,
      yasukoAdj: -exp.tomoaki_amount,
    };
  }
}

export function isJointAccountContribution(exp: Pick<Expense, 'entry_type' | 'title' | 'memo'>): boolean {
  if (exp.entry_type === 'kotora_charge' || exp.entry_type === 'kotora_settle') return true;

  // Excel移行分や手入力の明細では、送金の種別が保存されていないことがある。
  const transfer = /送金|ことら\s*入金|(?:共同|家族(?:カード)?)口座(?:への?|に)?\s*入金/;
  return transfer.test(exp.title) || transfer.test(exp.memo ?? '');
}

function getSettlementCategory(exp: Expense): SettlementCategory {
  if (isJointAccountContribution(exp)) return 'jointAccount';
  if (exp.amount < 0 || exp.entry_type === 'income_offset' || exp.category === '収入/入金') return 'incomeOffset';
  return exp.payer === '家族カード' ? 'familyCard' : 'personalAdvance';
}

function createBasisGroups() {
  return {
    jointAccount: new Map<string, SettlementBasis>(),
    personalAdvance: new Map<string, SettlementBasis>(),
    familyCard: new Map<string, SettlementBasis>(),
    incomeOffset: new Map<string, SettlementBasis>(),
  };
}

function collectBasis(groups: ReturnType<typeof createBasisGroups>) {
  return {
    jointAccount: [...groups.jointAccount.values()],
    personalAdvance: [...groups.personalAdvance.values()],
    familyCard: [...groups.familyCard.values()],
    incomeOffset: [...groups.incomeOffset.values()],
  };
}

/**
 * 未精算の支出リストからネット要精算額を算出（ExcelのJ列・K列方式に準拠）
 */
export function calculateNetSettlement(
  unsettledExpenses: Expense[],
  _familyCardPayer = '智明'
): NetSettlement {
  let tomoakiToYasuko = 0;
  let yasukoToTomoaki = 0;
  const jointAccount = { tomoakiToYasuko: 0, yasukoToTomoaki: 0 };
  const basisGroups = {
    tomoakiToYasuko: createBasisGroups(),
    yasukoToTomoaki: createBasisGroups(),
  };
  const details: NetSettlement['details'] = {
    tomoakiToYasuko: { personalAdvance: [], familyCard: [] },
    yasukoToTomoaki: { personalAdvance: [], familyCard: [] },
  };
  let totalExpenses = 0;
  let tomoakiTotalShare = 0;
  let yasukoTotalShare = 0;

  for (const exp of unsettledExpenses) {
    totalExpenses += exp.amount;
    tomoakiTotalShare += exp.tomoaki_amount;
    yasukoTotalShare += exp.yasuko_amount;

    const { tomoakiAdj } = calculateItemAdjustment(exp);
    const toYasuko = Math.max(tomoakiAdj, 0);
    const toTomoaki = Math.max(-tomoakiAdj, 0);
    tomoakiToYasuko += toYasuko;
    yasukoToTomoaki += toTomoaki;
    if (tomoakiAdj === 0) continue;

    const category = getSettlementCategory(exp);
    if (category === 'jointAccount') {
      jointAccount.tomoakiToYasuko += toYasuko;
      jointAccount.yasukoToTomoaki += toTomoaki;
    }

    const direction = tomoakiAdj > 0 ? 'tomoakiToYasuko' : 'yasukoToTomoaki';
    const adjustment = Math.abs(tomoakiAdj);
    if (category === 'personalAdvance' || category === 'familyCard') {
      details[direction][category].push({ expense: exp, adjustment });
    }

    const groups = basisGroups[direction][category];
    const ratio = exp.split_ratio || '6:4';
    const key = JSON.stringify([exp.payer, ratio, Math.sign(exp.amount)]);
    const group = groups.get(key) ?? {
      payer: exp.payer, ratio, amount: 0, tomoakiAmount: 0, yasukoAmount: 0, adjustment: 0,
    };
    group.amount += exp.amount;
    group.tomoakiAmount += exp.tomoaki_amount;
    group.yasukoAmount += exp.yasuko_amount;
    group.adjustment += adjustment;
    groups.set(key, group);
  }

  const difference = tomoakiToYasuko - yasukoToTomoaki;
  let direction: NetSettlement['direction'] = '精算なし';
  if (difference > 0) {
    direction = '智明 ➔ 康子';
  } else if (difference < 0) {
    direction = '康子 ➔ 智明';
  }

  return {
    direction,
    amount: Math.abs(difference),
    unsettledCount: unsettledExpenses.length,
    tomoakiToYasuko,
    yasukoToTomoaki,
    jointAccount,
    basis: {
      tomoakiToYasuko: collectBasis(basisGroups.tomoakiToYasuko),
      yasukoToTomoaki: collectBasis(basisGroups.yasukoToTomoaki),
    },
    details,
    totalExpenses,
    tomoakiTotalShare,
    yasukoTotalShare,
  };
}

export function calculateJointAccountDeposit(settlement: NetSettlement) {
  if (settlement.direction === '精算なし') return null;

  const tomoakiReceives = settlement.direction === '康子 ➔ 智明';
  const recipientShare = tomoakiReceives ? 60 : 40;

  // 入金のうち、相手の持分が直接送金と同じ精算額になるよう逆算する。
  return {
    payer: tomoakiReceives ? '康子' : '智明',
    recipient: tomoakiReceives ? '智明' : '康子',
    recipientShare,
    amount: Math.round((settlement.amount * 100) / recipientShare),
  };
}

