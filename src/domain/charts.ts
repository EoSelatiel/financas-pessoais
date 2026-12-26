import { computeCardStatementSummary } from './cards';
import { addMonths } from './money';
import { expandRecurringForMonth } from './recurring';
import type { CardStatement, CreditCard, RecurringRule, Transaction } from './types';

export const UNDETAILED_INVOICE_LABEL = 'Fatura não detalhada';

export interface ChartCategorySlice {
  category: string;
  amountCents: number;
  percent: number;
}

export interface MonthlyCashflowPoint {
  month: string;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
}

export interface ExpenseTypeBreakdown {
  fixedCents: number;
  installmentsCents: number;
  oneOffCents: number;
  undetailedInvoiceCents: number;
  totalCents: number;
  slices: { key: string; label: string; amountCents: number; percent: number }[];
}

export interface UpcomingInstallmentMonth {
  month: string;
  totalCents: number;
  count: number;
}

export interface ActiveInstallmentPlan {
  groupId: string;
  description: string;
  cardName: string;
  installmentTotal: number;
  remainingCount: number;
  nextMonth: string;
  nextAmountCents: number;
  remainingTotalCents: number;
}

export interface ChartsOverview {
  month: string;
  totalExpenseCents: number;
  totalIncomeCents: number;
  categorySpending: ChartCategorySlice[];
  monthlySeries: MonthlyCashflowPoint[];
  typeBreakdown: ExpenseTypeBreakdown;
  upcomingInstallments: {
    monthlyTotals: UpcomingInstallmentMonth[];
    plans: ActiveInstallmentPlan[];
    totalRemainingCents: number;
  };
}

export interface ChartsInputs {
  cards: CreditCard[];
  cardStatements: CardStatement[];
  transactions: Transaction[];
  recurringRules: RecurringRule[];
  selectedMonth: string;
}

function computeMonthTotals(inputs: ChartsInputs, month: string) {
  const monthTxs = inputs.transactions.filter((tx) => tx.competenceMonth === month);
  const virtualOcc = expandRecurringForMonth(inputs.recurringRules, monthTxs, month);
  const statementMap = new Map(
    inputs.cardStatements.filter((s) => s.month === month).map((s) => [s.cardId, s]),
  );

  const categoryMap = new Map<string, number>();
  const addCat = (cat: string, cents: number) => {
    if (cents <= 0) return;
    categoryMap.set(cat || 'Outros', (categoryMap.get(cat || 'Outros') ?? 0) + cents);
  };

  let fixedCents = 0;
  let installmentsCents = 0;
  let oneOffCents = 0;
  let undetailedInvoiceCents = 0;

  // Cartões (sem soma em dobro)
  const activeCards = inputs.cards.filter((c) => !c.archived);
  let cardTotalCents = 0;

  for (const card of activeCards) {
    const cardRecurring = virtualOcc
      .filter((occ) => occ.rule.sourceType === 'card' && occ.rule.sourceId === card.id)
      .map((occ) => ({
        amountCents: occ.amountCents,
        category: occ.category,
        description: occ.description,
      }));
    const summary = computeCardStatementSummary(
      card,
      month,
      statementMap.get(card.id),
      monthTxs,
      cardRecurring,
    );
    cardTotalCents += summary.effectiveTotalCents;

    if (summary.mode === 'manual_total') {
      if (summary.effectiveTotalCents > 0) {
        addCat(UNDETAILED_INVOICE_LABEL, summary.effectiveTotalCents);
        undetailedInvoiceCents += summary.effectiveTotalCents;
      }
    } else {
      for (const tx of summary.items) {
        if (tx.type !== 'expense') continue;
        addCat(tx.category, tx.amountCents);
        if (tx.recurringRuleId) {
          fixedCents += tx.amountCents;
        } else if (tx.installmentTotal && tx.installmentTotal > 1) {
          installmentsCents += tx.amountCents;
        } else {
          oneOffCents += tx.amountCents;
        }
      }
      for (const rec of summary.recurringItems) {
        addCat(rec.category, rec.amountCents);
        fixedCents += rec.amountCents;
      }
    }
  }

  // Conta/caixinha - receitas
  const txIncome = monthTxs
    .filter((tx) => tx.type === 'income' && tx.sourceType === 'account')
    .reduce((sum, tx) => sum + tx.amountCents, 0);
  const recIncome = virtualOcc
    .filter((occ) => occ.rule.type === 'income' && occ.rule.sourceType === 'account')
    .reduce((sum, occ) => sum + occ.amountCents, 0);
  const totalIncomeCents = txIncome + recIncome;

  // Conta/caixinha - despesas
  const accountExpenses = monthTxs.filter(
    (tx) => tx.type === 'expense' && tx.sourceType === 'account',
  );
  const accountRecExpenses = virtualOcc.filter(
    (occ) => occ.rule.type === 'expense' && occ.rule.sourceType === 'account',
  );

  let accountExpenseSum = 0;
  for (const tx of accountExpenses) {
    accountExpenseSum += tx.amountCents;
    addCat(tx.category, tx.amountCents);
    if (tx.recurringRuleId) {
      fixedCents += tx.amountCents;
    } else if (tx.installmentTotal && tx.installmentTotal > 1) {
      installmentsCents += tx.amountCents;
    } else {
      oneOffCents += tx.amountCents;
    }
  }
  for (const occ of accountRecExpenses) {
    accountExpenseSum += occ.amountCents;
    addCat(occ.category, occ.amountCents);
    fixedCents += occ.amountCents;
  }

  const totalExpenseCents = cardTotalCents + accountExpenseSum;

  return {
    totalIncomeCents,
    totalExpenseCents,
    categoryMap,
    fixedCents,
    installmentsCents,
    oneOffCents,
    undetailedInvoiceCents,
  };
}

/**
 * Calcula todos os dados da tela "Gráficos" com filtro por mês e regra anti-duplicidade.
 */
export function computeChartsOverview(inputs: ChartsInputs): ChartsOverview {
  const current = computeMonthTotals(inputs, inputs.selectedMonth);

  // 1. Gastos por categoria (top 5 + Outros mantendo "Fatura não detalhada" legível)
  const sortedCats = Array.from(current.categoryMap.entries())
    .map(([category, amountCents]) => ({ category, amountCents }))
    .sort((a, b) => b.amountCents - a.amountCents);
  const topCats = sortedCats.slice(0, 5);
  const restCats = sortedCats.slice(5).reduce((sum, c) => sum + c.amountCents, 0);
  if (restCats > 0) {
    const existingOther = topCats.find((c) => c.category === 'Outros');
    if (existingOther) existingOther.amountCents += restCats;
    else topCats.push({ category: 'Outros', amountCents: restCats });
  }
  const categorySpending: ChartCategorySlice[] = topCats.map((c) => ({
    category: c.category,
    amountCents: c.amountCents,
    percent:
      current.totalExpenseCents > 0
        ? Math.round((c.amountCents / current.totalExpenseCents) * 100)
        : 0,
  }));

  // 2. Receitas x Despesas (6 meses: -4 até +1 ao redor do mês selecionado)
  const monthlySeries: MonthlyCashflowPoint[] = [];
  for (let offset = -4; offset <= 1; offset++) {
    const m = addMonths(inputs.selectedMonth, offset);
    const totals = computeMonthTotals(inputs, m);
    monthlySeries.push({
      month: m,
      incomeCents: totals.totalIncomeCents,
      expenseCents: totals.totalExpenseCents,
      netCents: totals.totalIncomeCents - totals.totalExpenseCents,
    });
  }

  // 3. Fixas x Parcelas x Gastos avulsos (+ Fatura não detalhada quando houver)
  const breakdownItems = [
    { key: 'fixed', label: 'Fixas', amountCents: current.fixedCents },
    { key: 'installments', label: 'Parcelas', amountCents: current.installmentsCents },
    { key: 'oneOff', label: 'Avulsos', amountCents: current.oneOffCents },
  ];
  if (current.undetailedInvoiceCents > 0) {
    breakdownItems.push({
      key: 'undetailed',
      label: UNDETAILED_INVOICE_LABEL,
      amountCents: current.undetailedInvoiceCents,
    });
  }
  const nonZeroBreakdown = breakdownItems.filter((b) => b.amountCents > 0);
  const typeTotal = current.totalExpenseCents;

  // 4. Parcelas que ainda faltam a partir do mês selecionado em diante
  const cardMap = new Map(inputs.cards.map((c) => [c.id, c.name]));
  const futureInstallmentTxs = inputs.transactions
    .filter(
      (tx) =>
        tx.type === 'expense' &&
        Boolean(tx.installmentGroupId) &&
        (tx.installmentTotal ?? 1) > 1 &&
        tx.competenceMonth >= inputs.selectedMonth,
    )
    .sort((a, b) => a.competenceMonth.localeCompare(b.competenceMonth));

  const monthAgg = new Map<string, { totalCents: number; count: number }>();
  const planAgg = new Map<string, Transaction[]>();

  for (const tx of futureInstallmentTxs) {
    const curM = monthAgg.get(tx.competenceMonth) ?? { totalCents: 0, count: 0 };
    curM.totalCents += tx.amountCents;
    curM.count += 1;
    monthAgg.set(tx.competenceMonth, curM);

    const gid = tx.installmentGroupId as string;
    const list = planAgg.get(gid) ?? [];
    list.push(tx);
    planAgg.set(gid, list);
  }

  const monthlyTotals: UpcomingInstallmentMonth[] = Array.from(monthAgg.entries())
    .map(([month, v]) => ({ month, totalCents: v.totalCents, count: v.count }))
    .sort((a, b) => a.month.localeCompare(b.month));

  const plans: ActiveInstallmentPlan[] = Array.from(planAgg.entries())
    .map(([groupId, items]) => {
      const sorted = [...items].sort((a, b) => a.competenceMonth.localeCompare(b.competenceMonth));
      const next = sorted[0];
      return {
        groupId,
        description: next.description,
        cardName:
          next.sourceType === 'card' ? cardMap.get(next.sourceId) ?? 'Cartão' : 'Conta',
        installmentTotal: next.installmentTotal ?? sorted.length,
        remainingCount: sorted.length,
        nextMonth: next.competenceMonth,
        nextAmountCents: next.amountCents,
        remainingTotalCents: sorted.reduce((sum, item) => sum + item.amountCents, 0),
      };
    })
    .sort((a, b) => b.remainingTotalCents - a.remainingTotalCents);

  return {
    month: inputs.selectedMonth,
    totalExpenseCents: current.totalExpenseCents,
    totalIncomeCents: current.totalIncomeCents,
    categorySpending,
    monthlySeries,
    typeBreakdown: {
      fixedCents: current.fixedCents,
      installmentsCents: current.installmentsCents,
      oneOffCents: current.oneOffCents,
      undetailedInvoiceCents: current.undetailedInvoiceCents,
      totalCents: typeTotal,
      slices: nonZeroBreakdown.map((item) => ({
        ...item,
        percent: typeTotal > 0 ? Math.round((item.amountCents / typeTotal) * 100) : 0,
      })),
    },
    upcomingInstallments: {
      monthlyTotals,
      plans,
      totalRemainingCents: futureInstallmentTxs.reduce((sum, tx) => sum + tx.amountCents, 0),
    },
  };
}
