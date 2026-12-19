import { describe, it, expect } from 'vitest';
import { calculateJointAccountDeposit, calculateSplit, calculateNetSettlement } from './calculator';
import { Expense } from './types';

describe('calculateSplit', () => {
  it('5:5折半で端数が四捨五入され合計が一致すること', () => {
    const res = calculateSplit(1001, '5:5');
    expect(res.tomoakiAmount).toBe(501);
    expect(res.yasukoAmount).toBe(500);
    expect(res.tomoakiAmount + res.yasukoAmount).toBe(1001);
  });

  it('6:4で正しく計算されること', () => {
    const res = calculateSplit(1000, '6:4');
    expect(res.tomoakiAmount).toBe(600);
    expect(res.yasukoAmount).toBe(400);
  });

  it('1:2で正しく計算されること (前撮り 159000)', () => {
    const res = calculateSplit(159000, '1:2');
    expect(res.tomoakiAmount).toBe(53000);
    expect(res.yasukoAmount).toBe(106000);
  });

  it('智明全額・康子全額が正しく計算されること', () => {
    const t = calculateSplit(16000, '智明全額');
    expect(t.tomoakiAmount).toBe(16000);
    expect(t.yasukoAmount).toBe(0);

    const y = calculateSplit(16000, '康子全額');
    expect(y.tomoakiAmount).toBe(0);
    expect(y.yasukoAmount).toBe(16000);
  });

  it('マイナス金額（お祝い金・出産一時金の公平分配）でも合計が一致すること', () => {
    const res = calculateSplit(-100000, '6:4');
    expect(res.tomoakiAmount).toBe(-60000);
    expect(res.yasukoAmount).toBe(-40000);
    expect(res.tomoakiAmount + res.yasukoAmount).toBe(-100000);
  });
});

describe('calculateNetSettlement', () => {
  it('智明立替と康子立替が相殺され、差額が正しく計算されること', () => {
    const dummyExpenses: Partial<Expense>[] = [
      {
        payer: '智明',
        amount: 10000,
        tomoaki_amount: 6000,
        yasuko_amount: 4000,
      },
      {
        payer: '康子',
        amount: 5000,
        tomoaki_amount: 3000,
        yasuko_amount: 2000,
      }
    ];

    // 智明立替: 康子から智明へ 4000円
    // 康子立替: 智明から康子へ 3000円
    // ネット: 康子から智明へ 1000円
    const net = calculateNetSettlement(dummyExpenses as Expense[]);
    expect(net.direction).toBe('康子 ➔ 智明');
    expect(net.amount).toBe(1000);
    expect(net.yasukoToTomoaki).toBe(4000);
    expect(net.tomoakiToYasuko).toBe(3000);
  });

  it('家族カード決済（6:4）は既に6:4共有資金のため精算なしになること', () => {
    const dummyExpenses: Partial<Expense>[] = [
      {
        payer: '家族カード',
        amount: 3960,
        tomoaki_amount: 2376,
        yasuko_amount: 1584,
      }
    ];

    const net = calculateNetSettlement(dummyExpenses as Expense[]);
    expect(net.direction).toBe('精算なし');
    expect(net.amount).toBe(0);
  });

  it('家族カード決済で康子全額の場合、康子が智明共有資金分（60%）を精算すること', () => {
    const dummyExpenses: Partial<Expense>[] = [
      {
        payer: '家族カード',
        amount: 10000,
        tomoaki_amount: 0,
        yasuko_amount: 10000,
      }
    ];

    const net = calculateNetSettlement(dummyExpenses as Expense[]);
    expect(net.direction).toBe('康子 ➔ 智明');
    expect(net.amount).toBe(6000);
  });

  it('出産一時金受領（マイナス支出）によって相殺還元されること', () => {
    const dummyExpenses: Partial<Expense>[] = [
      {
        payer: '康子',
        amount: -100000,
        tomoaki_amount: -60000,
        yasuko_amount: -40000,
      }
    ];

    // 康子が10万円受け取った（分配比率6:4）
    // 康子立替（受領）: 智明から康子へ -60000円 ＝ 康子から智明へ +60000円
    const net = calculateNetSettlement(dummyExpenses as Expense[]);
    expect(net.direction).toBe('康子 ➔ 智明');
    expect(net.amount).toBe(60000);
  });

  it('返金と家族カードの調整が相殺しても、方向別の合計が残ること', () => {
    const net = calculateNetSettlement([
      { payer: '智明', amount: -1000, tomoaki_amount: -600, yasuko_amount: -400 },
      { payer: '家族カード', amount: 1000, tomoaki_amount: 200, yasuko_amount: 800 },
    ] as Expense[]);

    expect(net).toMatchObject({
      direction: '精算なし',
      amount: 0,
      unsettledCount: 2,
      tomoakiToYasuko: 400,
      yasukoToTomoaki: 400,
    });
  });

  it('送金と共同口座入金を、各方向の精算調整額の内訳に集計すること', () => {
    const expenses: Partial<Expense>[] = [
      { payer: '智明', amount: 10000, tomoaki_amount: 6000, yasuko_amount: 4000, title: '送金', entry_type: 'expense' },
      { payer: '康子', amount: 5000, tomoaki_amount: 3000, yasuko_amount: 2000, title: '振込', memo: '共同口座への入金' },
      { payer: '康子', amount: 1000, tomoaki_amount: 600, yasuko_amount: 400, title: '振込', entry_type: 'kotora_charge' },
      { payer: '康子', amount: 2000, tomoaki_amount: 1200, yasuko_amount: 800, title: '振込', entry_type: 'kotora_settle' },
      { payer: '康子', amount: -1000, tomoaki_amount: -600, yasuko_amount: -400, title: '給付金入金', category: '収入/入金' },
      { payer: '智明', amount: 6000, tomoaki_amount: 3600, yasuko_amount: 2400, title: 'スーパー' },
    ];

    const net = calculateNetSettlement(expenses as Expense[]);
    expect(net).toMatchObject({
      direction: '康子 ➔ 智明',
      amount: 2200,
      tomoakiToYasuko: 4800,
      yasukoToTomoaki: 7000,
      jointAccount: { tomoakiToYasuko: 4800, yasukoToTomoaki: 4000 },
    });
  });

  it('精算方向・内訳・負担割合ごとに元の明細額と精算調整額を集計すること', () => {
    const expenses: Partial<Expense>[] = [
      { payer: '智明', title: '送金', amount: 10000, split_ratio: '6:4', tomoaki_amount: 6000, yasuko_amount: 4000 },
      { payer: '智明', title: '送金', amount: 5000, split_ratio: '6:4', tomoaki_amount: 3000, yasuko_amount: 2000 },
      { payer: '智明', title: '送金', amount: 2000, split_ratio: '5:5', tomoaki_amount: 1000, yasuko_amount: 1000 },
      { payer: '智明', title: '買い物', amount: 3000, split_ratio: '実額指定', tomoaki_amount: 2300, yasuko_amount: 700 },
      { payer: '康子', title: '給付金', amount: -1000, split_ratio: '6:4', tomoaki_amount: -600, yasuko_amount: -400 },
      { payer: '家族カード', title: '買い物', amount: 1000, split_ratio: '6:4', tomoaki_amount: 600, yasuko_amount: 400 },
      { payer: '家族カード', title: '買い物', amount: 2000, split_ratio: '5:5', tomoaki_amount: 1000, yasuko_amount: 1000 },
      { payer: '康子', title: '買い物', amount: 1000, split_ratio: '5:5', tomoaki_amount: 500, yasuko_amount: 500 },
      { payer: '康子', title: '給付金', category: '収入/入金', amount: 100, split_ratio: '6:4', tomoaki_amount: 60, yasuko_amount: 40 },
    ];

    const { amount, basis, details } = calculateNetSettlement(expenses as Expense[]);
    expect(amount).toBe(7940);
    expect(details).toEqual({
      yasukoToTomoaki: {
        personalAdvance: [{ expense: expenses[3], adjustment: 700 }],
        familyCard: [{ expense: expenses[6], adjustment: 200 }],
      },
      tomoakiToYasuko: {
        personalAdvance: [{ expense: expenses[7], adjustment: 500 }],
        familyCard: [],
      },
    });
    expect(basis).toEqual({
      yasukoToTomoaki: {
        jointAccount: [
          { payer: '智明', ratio: '6:4', amount: 15000, tomoakiAmount: 9000, yasukoAmount: 6000, adjustment: 6000 },
          { payer: '智明', ratio: '5:5', amount: 2000, tomoakiAmount: 1000, yasukoAmount: 1000, adjustment: 1000 },
        ],
        personalAdvance: [
          { payer: '智明', ratio: '実額指定', amount: 3000, tomoakiAmount: 2300, yasukoAmount: 700, adjustment: 700 },
        ],
        familyCard: [
          { payer: '家族カード', ratio: '5:5', amount: 2000, tomoakiAmount: 1000, yasukoAmount: 1000, adjustment: 200 },
        ],
        incomeOffset: [
          { payer: '康子', ratio: '6:4', amount: -1000, tomoakiAmount: -600, yasukoAmount: -400, adjustment: 600 },
        ],
      },
      tomoakiToYasuko: {
        jointAccount: [],
        personalAdvance: [
          { payer: '康子', ratio: '5:5', amount: 1000, tomoakiAmount: 500, yasukoAmount: 500, adjustment: 500 },
        ],
        familyCard: [],
        incomeOffset: [
          { payer: '康子', ratio: '6:4', amount: 100, tomoakiAmount: 60, yasukoAmount: 40, adjustment: 60 },
        ],
      },
    });
  });
});

describe('calculateJointAccountDeposit', () => {
  it.each([
    { payer: '智明', recipient: '智明', depositor: '康子', directAmount: 1694523, depositAmount: 2824205, share: 60 },
    { payer: '康子', recipient: '康子', depositor: '智明', directAmount: 1001, depositAmount: 2503, share: 40 },
  ] as const)('$depositor の入金に含まれる $recipient の持分が精算額と一致すること', (example) => {
    const expense = {
      payer: example.payer,
      amount: example.directAmount,
      tomoaki_amount: example.payer === '康子' ? example.directAmount : 0,
      yasuko_amount: example.payer === '智明' ? example.directAmount : 0,
    } as Expense;
    const deposit = calculateJointAccountDeposit(calculateNetSettlement([expense]));

    expect(deposit).toEqual({
      payer: example.depositor,
      recipient: example.recipient,
      recipientShare: example.share,
      amount: example.depositAmount,
    });
    const { tomoakiAmount, yasukoAmount } = calculateSplit(example.depositAmount, '6:4');
    expect(example.recipient === '智明' ? tomoakiAmount : yasukoAmount).toBe(example.directAmount);
  });

  it('精算額がゼロの場合は入金不要になること', () => {
    expect(calculateJointAccountDeposit(calculateNetSettlement([]))).toBeNull();
  });
});
