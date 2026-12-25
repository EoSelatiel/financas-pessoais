import { computeCardStatementSummary, type CardStatementSummary } from './cards';
import { getDebtRemainingCents } from './debts';
import { getNextMonth, getYearMonth } from './money';
import { expandRecurringForMonth } from './recurring';
import type {
  Account,
  CardStatement,
  CreditCard,
  Debt,
  RecurringRule,
  Transaction,
} from './types';

export interface CategorySlice {
  category: string;
  amountCents: number;
  percent: number;
}

export interface NextMonthOverview {
  month: string;
  checkingBalanceCents: number;
  boxesBalanceCents: number;
  expectedIncomeCents: number;
  totalCardInvoicesCents: number;
  fixedBillsAccountCents: number;
  otherAccountExpensesCents: number;
  receivablesNextMonthCents: number;
  projectedLeftoverCents: number;
  projectedLeftoverWithReceivablesCents: number;
  cardSummaries: CardStatementSummary[];
  categorySpending: CategorySlice[];
  totalSpendingCents: number;
}

export interface DashboardInputs {
  accounts: Account[];
  cards: CreditCard[];
  cardStatements: CardStatement[];
  transactions: Transaction[];
  recurringRules: RecurringRule[];
  debts: Debt[];
  todayIso: string;
}

/**
 * Calcula a visão da tela Início focada no PRÓXIMO mês.
 * Exceção: `checkingBalanceCents` e `boxesBalanceCents` refletem o saldo ATUAL.
 * Dívidas a receber NÃO entram no caixa nem na sobra principal até serem marcadas como recebidas.
 */
export function computeNextMonthOverview(inputs: DashboardInputs): NextMonthOverview {
  const month = getNextMonth(inputs.todayIso);

  const activeAccounts = inputs.accounts.filter((a) => !a.archived);
  const checkingBalanceCents = activeAccounts
    .filter((a) => a.type === 'checking')
    .reduce((sum, a) => sum + a.balanceCents, 0);
  const boxesBalanceCents = activeAccounts
    .filter((a) => a.type === 'box')
    .reduce((sum, a) => sum + a.balanceCents, 0);

  const monthTxs = inputs.transactions.filter((tx) => tx.competenceMonth === month);
  const virtualOccurrences = expandRecurringForMonth(inputs.recurringRules, monthTxs, month);

  const statementMap = new Map(
    inputs.cardStatements.filter((s) => s.month === month).map((s) => [s.cardId, s]),
  );

  const categoryMap = new Map<string, number>();
  const addCategory = (cat: string, cents: number) => {
    if (cents <= 0) return;
    categoryMap.set(cat || 'Outros', (categoryMap.get(cat || 'Outros') ?? 0) + cents);
  };

  // Cartões (respeitando modo manual vs compra a compra para evitar soma em dobro)
  const activeCards = inputs.cards.filter((c) => !c.archived);
  const cardSummaries: CardStatementSummary[] = activeCards.map((card) => {
    const cardRecurring = virtualOccurrences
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

    if (summary.mode === 'manual_total') {
      addCategory('Fatura de Cartão', summary.effectiveTotalCents);
    } else {
      for (const tx of summary.items) {
        if (tx.type === 'expense') addCategory(tx.category, tx.amountCents);
      }
      for (const rec of summary.recurringItems) {
        addCategory(rec.category, rec.amountCents);
      }
    }

    return summary;
  });

  const totalCardInvoicesCents = cardSummaries.reduce((sum, s) => sum + s.effectiveTotalCents, 0);

  // Receitas previstas (conta/caixinha)
  const txIncome = monthTxs
    .filter((tx) => tx.type === 'income' && tx.sourceType === 'account')
    .reduce((sum, tx) => sum + tx.amountCents, 0);
  const recIncome = virtualOccurrences
    .filter((occ) => occ.rule.type === 'income' && occ.rule.sourceType === 'account')
    .reduce((sum, occ) => sum + occ.amountCents, 0);
  const expectedIncomeCents = txIncome + recIncome;

  // Contas fixas (despesas recorrentes diretas da conta)
  const fixedMaterialized = monthTxs.filter(
    (tx) => tx.type === 'expense' && tx.sourceType === 'account' && Boolean(tx.recurringRuleId),
  );
  const fixedVirtual = virtualOccurrences.filter(
    (occ) => occ.rule.type === 'expense' && occ.rule.sourceType === 'account',
  );
  const fixedBillsAccountCents =
    fixedMaterialized.reduce((sum, tx) => sum + tx.amountCents, 0) +
    fixedVirtual.reduce((sum, occ) => sum + occ.amountCents, 0);

  for (const tx of fixedMaterialized) addCategory(tx.category, tx.amountCents);
  for (const occ of fixedVirtual) addCategory(occ.category, occ.amountCents);

  // Outros gastos diretos em conta/caixinha no próximo mês
  const otherAccountTxs = monthTxs.filter(
    (tx) => tx.type === 'expense' && tx.sourceType === 'account' && !tx.recurringRuleId,
  );
  const otherAccountExpensesCents = otherAccountTxs.reduce((sum, tx) => sum + tx.amountCents, 0);
  for (const tx of otherAccountTxs) addCategory(tx.category, tx.amountCents);

  // Valores a receber no próximo mês (informativo, não entra no caixa até receber)
  const receivablesNextMonthCents = inputs.debts
    .filter(
      (d) =>
        (d.status === 'open' || d.status === 'partial') &&
        getYearMonth(d.expectedDate) === month,
    )
    .reduce((sum, d) => sum + getDebtRemainingCents(d), 0);

  const totalSpendingCents =
    totalCardInvoicesCents + fixedBillsAccountCents + otherAccountExpensesCents;
  const projectedLeftoverCents = expectedIncomeCents - totalSpendingCents;
  const projectedLeftoverWithReceivablesCents =
    projectedLeftoverCents + receivablesNextMonthCents;

  // Agrupar categorias (top 5 + Outros se houver mais)
  const sorted = Array.from(categoryMap.entries())
    .map(([category, amountCents]) => ({ category, amountCents }))
    .sort((a, b) => b.amountCents - a.amountCents);

  const top = sorted.slice(0, 5);
  const restCents = sorted.slice(5).reduce((sum, item) => sum + item.amountCents, 0);
  if (restCents > 0) {
    const existingOther = top.find((t) => t.category === 'Outros');
    if (existingOther) {
      existingOther.amountCents += restCents;
    } else {
      top.push({ category: 'Outros', amountCents: restCents });
    }
  }

  const categorySpending: CategorySlice[] = top.map((item) => ({
    category: item.category,
    amountCents: item.amountCents,
    percent: totalSpendingCents > 0 ? Math.round((item.amountCents / totalSpendingCents) * 100) : 0,
  }));

  return {
    month,
    checkingBalanceCents,
    boxesBalanceCents,
    expectedIncomeCents,
    totalCardInvoicesCents,
    fixedBillsAccountCents,
    otherAccountExpensesCents,
    receivablesNextMonthCents,
    projectedLeftoverCents,
    projectedLeftoverWithReceivablesCents,
    cardSummaries,
    categorySpending,
    totalSpendingCents,
  };
}
