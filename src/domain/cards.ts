import { getCardEffectivePaymentDate } from './holidays';
import { addMonths, generateId, getYearMonth, splitInstallmentsCents } from './money';
import type { CardStatement, CreditCard, Transaction } from './types';

export function buildStatementId(cardId: string, month: string): string {
  return `${cardId}:${month}`;
}

/**
 * Determina em qual fatura (mês de vencimento YYYY-MM) uma compra feita em `purchaseDateIso` cai.
 * Regras:
 * - Se dia da compra >= closingDay, a compra entra na fatura seguinte (+1 ciclo).
 * - Se dueDay < closingDay, o vencimento da fatura já ocorre no mês calendário seguinte ao fechamento.
 */
export function computeCardFirstStatementMonth(
  purchaseDateIso: string,
  closingDay: number,
  dueDay: number,
): string {
  const purchaseMonth = getYearMonth(purchaseDateIso);
  const purchaseDay = Number(purchaseDateIso.slice(8, 10));
  const afterClosing = purchaseDay >= closingDay;
  const dueInNextMonth = dueDay < closingDay;
  const monthOffset = (afterClosing ? 1 : 0) + (dueInNextMonth ? 1 : 0);
  return addMonths(purchaseMonth, monthOffset);
}

export interface InstallmentDraftInput {
  card: CreditCard;
  description: string;
  category: string;
  totalAmountCents: number;
  purchaseDate: string;
  installments: number;
  notes?: string;
  createdAt?: string;
}

/**
 * Gera os lançamentos de uma compra à vista ou parcelada no cartão,
 * garantindo soma exata em centavos e distribuição automática nos meses seguintes.
 */
export function generateCardPurchaseTransactions(input: InstallmentDraftInput): Transaction[] {
  const count = Math.max(1, Math.min(48, Math.floor(input.installments)));
  const firstMonth = computeCardFirstStatementMonth(
    input.purchaseDate,
    input.card.closingDay,
    input.card.dueDay,
  );
  const amounts = splitInstallmentsCents(input.totalAmountCents, count);
  const groupId = count > 1 ? generateId('inst') : undefined;
  const now = input.createdAt ?? new Date().toISOString();

  return amounts.map((amountCents, index) => {
    const num = index + 1;
    const competenceMonth = addMonths(firstMonth, index);
    return {
      id: generateId('tx'),
      type: 'expense',
      description: input.description,
      category: input.category,
      amountCents,
      date: input.purchaseDate,
      competenceMonth,
      sourceType: 'card',
      sourceId: input.card.id,
      paid: false,
      installmentGroupId: groupId,
      installmentNumber: count > 1 ? num : undefined,
      installmentTotal: count > 1 ? count : undefined,
      notes: input.notes,
      createdAt: now,
    };
  });
}

export interface ProjectedCardRecurringItem {
  amountCents: number;
  category: string;
  description: string;
}

export interface CardStatementSummary {
  card: CreditCard;
  month: string;
  statementId: string;
  mode: 'itemized' | 'manual_total';
  itemizedTotalCents: number;
  manualTotalCents: number;
  effectiveTotalCents: number;
  hasManualOverrideOnItems: boolean;
  effectivePaymentDate: string;
  paid: boolean;
  paidAt?: string;
  paidAccountId?: string;
  itemsCount: number;
  items: Transaction[];
  recurringItems: ProjectedCardRecurringItem[];
}

/**
 * Calcula o resumo da fatura garantindo ZERO soma em dobro:
 * - No modo 'manual_total', apenas `manualTotalCents` conta como total da fatura.
 * - No modo 'itemized', soma os lançamentos do cartão + recorrências projetadas no cartão naquele mês.
 */
export function computeCardStatementSummary(
  card: CreditCard,
  month: string,
  statementRecord: CardStatement | undefined,
  monthCardTransactions: Transaction[],
  monthCardRecurring: ProjectedCardRecurringItem[],
): CardStatementSummary {
  const mode = statementRecord?.mode ?? 'itemized';
  const manualTotalCents = statementRecord?.manualTotalCents ?? 0;

  const items = monthCardTransactions.filter(
    (tx) => tx.sourceType === 'card' && tx.sourceId === card.id && tx.competenceMonth === month,
  );

  const txSum = items.reduce((acc, tx) => acc + (tx.type === 'income' ? -tx.amountCents : tx.amountCents), 0);
  const recSum = monthCardRecurring.reduce((acc, r) => acc + r.amountCents, 0);
  const itemizedTotalCents = Math.max(0, txSum + recSum);

  const effectiveTotalCents = mode === 'manual_total' ? Math.max(0, manualTotalCents) : itemizedTotalCents;
  const hasManualOverrideOnItems = mode === 'manual_total' && itemizedTotalCents > 0;
  const effectivePaymentDate = getCardEffectivePaymentDate(month, card.dueDay, card.payRule);

  return {
    card,
    month,
    statementId: buildStatementId(card.id, month),
    mode,
    itemizedTotalCents,
    manualTotalCents,
    effectiveTotalCents,
    hasManualOverrideOnItems,
    effectivePaymentDate,
    paid: Boolean(statementRecord?.paid),
    paidAt: statementRecord?.paidAt,
    paidAccountId: statementRecord?.paidAccountId,
    itemsCount: items.length + monthCardRecurring.length,
    items,
    recurringItems: monthCardRecurring,
  };
}
