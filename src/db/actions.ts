import {
  classifyLegacyStockItems,
  mergeLegacyStockIntoAsset,
  mergeTwoAssets,
  normalizeAssetTicker,
  stockItemToAsset,
} from '../domain/assetUnification';
import { buildStatementId, generateCardPurchaseTransactions } from '../domain/cards';
import { computePurchaseTotalCostBrlCents } from '../domain/currencies';
import { computeDebtStatus, getDebtRemainingCents } from '../domain/debts';
import { DEFAULT_CHARTS_LAYOUT } from '../domain/chartWidgets';
import { validateStrategyTargets } from '../domain/investments';
import { generateId, getTodayIso, getYearMonth } from '../domain/money';
import { DEFAULT_THEME, validateThemeInput } from '../domain/theme';
import type {
  Account,
  AppSettings,
  AppTheme,
  BucketKey,
  ChartWidgetConfig,
  CreditCard,
  CurrencyConfig,
  CurrencyPurchase,
  Debt,
  DividendRecord,
  EmergencyFundConfig,
  InvestmentAsset,
  InvestmentAssetStockData,
  InvestmentStrategy,
  InvestorProfileResult,
  RecurringRule,
  StatementMode,
  Transaction,
  TravelGoal,
} from '../domain/types';
import { db, ensureInitialData, type FinancasDB } from './database';

async function applyBalanceDelta(
  targetDb: FinancasDB,
  accountId: string,
  deltaCents: number,
): Promise<void> {
  if (!accountId || deltaCents === 0) return;
  const acc = await targetDb.accounts.get(accountId);
  if (!acc) return;
  await targetDb.accounts.update(accountId, {
    balanceCents: acc.balanceCents + deltaCents,
  });
}

function getTransactionAccountImpact(
  tx: Pick<Transaction, 'type' | 'sourceType' | 'sourceId' | 'targetAccountId' | 'amountCents' | 'paid'>,
): { accountId: string; delta: number }[] {
  if (!tx.paid || tx.sourceType !== 'account') return [];
  if (tx.type === 'income') {
    return [{ accountId: tx.sourceId, delta: tx.amountCents }];
  }
  if (tx.type === 'expense') {
    return [{ accountId: tx.sourceId, delta: -tx.amountCents }];
  }
  if (tx.type === 'transfer' && tx.targetAccountId) {
    return [
      { accountId: tx.sourceId, delta: -tx.amountCents },
      { accountId: tx.targetAccountId, delta: tx.amountCents },
    ];
  }
  return [];
}

// ==========================================
// CONFIGURAÇÕES
// ==========================================
export async function updateSettings(
  patch: Partial<Omit<AppSettings, 'id'>>,
  targetDb: FinancasDB = db,
): Promise<void> {
  await ensureInitialData(targetDb);
  await targetDb.settings.update('app', patch);
}

export async function saveInvestorProfileResult(
  result: InvestorProfileResult,
  answers: Record<string, number> = {},
  targetDb: FinancasDB = db,
): Promise<void> {
  const safeAnswers = { ...answers };
  await updateSettings(
    {
      investorProfileResult: { ...result, answers: safeAnswers },
      investorProfileAnswers: safeAnswers,
    },
    targetDb,
  );
}

export async function saveInvestorProfileAnswers(
  answers: Record<string, number>,
  targetDb: FinancasDB = db,
): Promise<void> {
  await updateSettings({ investorProfileAnswers: { ...answers } }, targetDb);
}

export async function clearInvestorProfile(targetDb: FinancasDB = db): Promise<void> {
  await updateSettings(
    { investorProfileResult: null, investorProfileAnswers: {} },
    targetDb,
  );
}

/**
 * Aplica um tema validado tocando EXCLUSIVAMENTE a tabela `settings`.
 * Garante estruturalmente que nenhum dado financeiro é alterado ou apagado.
 */
export async function applyTheme(
  theme: AppTheme,
  targetDb: FinancasDB = db,
): Promise<void> {
  const validation = validateThemeInput(theme);
  if (!validation.ok || !validation.theme) {
    throw new Error(validation.errors[0] ?? 'Tema inválido.');
  }
  await ensureInitialData(targetDb);
  await targetDb.transaction('rw', [targetDb.settings], async () => {
    await targetDb.settings.update('app', { theme: validation.theme });
  });
}

export async function resetThemeToDefault(targetDb: FinancasDB = db): Promise<void> {
  await ensureInitialData(targetDb);
  await targetDb.transaction('rw', [targetDb.settings], async () => {
    await targetDb.settings.update('app', { theme: DEFAULT_THEME });
  });
}

export async function saveChartsLayout(
  layout: ChartWidgetConfig[],
  targetDb: FinancasDB = db,
): Promise<void> {
  await ensureInitialData(targetDb);
  await targetDb.transaction('rw', [targetDb.settings], async () => {
    await targetDb.settings.update('app', { chartsLayout: layout });
  });
}

export async function resetChartsLayout(targetDb: FinancasDB = db): Promise<void> {
  await ensureInitialData(targetDb);
  await targetDb.transaction('rw', [targetDb.settings], async () => {
    await targetDb.settings.update('app', {
      chartsLayout: DEFAULT_CHARTS_LAYOUT.map((w) => ({ ...w })),
    });
  });
}

/**
 * Salva a Caixinha de Emergência isoladamente em `settings.emergencyFund`.
 * Nunca altera `accounts` nem `investmentAssets` (sem soma duplicada e fora da estratégia).
 */
export async function saveEmergencyFund(
  fund: EmergencyFundConfig,
  targetDb: FinancasDB = db,
): Promise<void> {
  await ensureInitialData(targetDb);
  await targetDb.transaction('rw', [targetDb.settings], async () => {
    await targetDb.settings.update('app', {
      emergencyFund: {
        ...fund,
        currentAmountCents: Math.max(0, Math.round(fund.currentAmountCents)),
        targetAmountCents: Math.max(0, Math.round(fund.targetAmountCents)),
        currencyCode: (fund.currencyCode || 'BRL').toUpperCase(),
        updatedAt: new Date().toISOString(),
      },
    });
  });
}

// ==========================================
// CONTAS E CAIXINHAS
// ==========================================
export async function saveAccount(
  input: Omit<Account, 'id' | 'createdAt' | 'archived'> & { id?: string },
  targetDb: FinancasDB = db,
): Promise<string> {
  const id = input.id ?? generateId('acc');
  const existing = input.id ? await targetDb.accounts.get(input.id) : undefined;
  await targetDb.accounts.put({
    id,
    name: input.name.trim(),
    type: input.type,
    balanceCents: Math.round(input.balanceCents),
    goalCents: input.goalCents ? Math.round(input.goalCents) : undefined,
    color: input.color,
    archived: existing?.archived ?? false,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  });
  return id;
}

export async function archiveAccount(id: string, targetDb: FinancasDB = db): Promise<void> {
  await targetDb.accounts.update(id, { archived: true });
}

// ==========================================
// CARTÕES E FATURAS
// ==========================================
export async function saveCard(
  input: Omit<CreditCard, 'id' | 'createdAt' | 'archived'> & { id?: string },
  targetDb: FinancasDB = db,
): Promise<string> {
  const id = input.id ?? generateId('card');
  const existing = input.id ? await targetDb.cards.get(input.id) : undefined;
  await targetDb.cards.put({
    id,
    name: input.name.trim(),
    closingDay: Math.max(1, Math.min(31, Math.round(input.closingDay))),
    dueDay: Math.max(1, Math.min(31, Math.round(input.dueDay))),
    payRule: input.payRule,
    limitCents: input.limitCents ? Math.round(input.limitCents) : undefined,
    defaultAccountId: input.defaultAccountId || undefined,
    archived: existing?.archived ?? false,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  });
  return id;
}

export async function archiveCard(id: string, targetDb: FinancasDB = db): Promise<void> {
  await targetDb.cards.update(id, { archived: true });
}

export async function setCardStatementMode(
  cardId: string,
  month: string,
  mode: StatementMode,
  manualTotalCents?: number,
  targetDb: FinancasDB = db,
): Promise<void> {
  const id = buildStatementId(cardId, month);
  const existing = await targetDb.cardStatements.get(id);
  await targetDb.cardStatements.put({
    id,
    cardId,
    month,
    mode,
    manualTotalCents:
      manualTotalCents !== undefined
        ? Math.max(0, Math.round(manualTotalCents))
        : existing?.manualTotalCents ?? 0,
    paid: existing?.paid ?? false,
    paidAt: existing?.paidAt,
    paidAccountId: existing?.paidAccountId,
    paidAmountCents: existing?.paidAmountCents,
  });
}

export async function toggleCardStatementPaid(
  cardId: string,
  month: string,
  effectiveTotalCents: number,
  accountId: string,
  payNow: boolean,
  targetDb: FinancasDB = db,
): Promise<void> {
  await targetDb.transaction('rw', [targetDb.cardStatements, targetDb.accounts], async () => {
    const id = buildStatementId(cardId, month);
    const existing = await targetDb.cardStatements.get(id);

    if (payNow) {
      if (existing?.paid) return;
      const amount = Math.max(0, Math.round(effectiveTotalCents));
      await applyBalanceDelta(targetDb, accountId, -amount);
      await targetDb.cardStatements.put({
        id,
        cardId,
        month,
        mode: existing?.mode ?? 'itemized',
        manualTotalCents: existing?.manualTotalCents ?? 0,
        paid: true,
        paidAt: getTodayIso(),
        paidAccountId: accountId,
        paidAmountCents: amount,
      });
    } else if (existing?.paid) {
      if (existing.paidAccountId && existing.paidAmountCents) {
        await applyBalanceDelta(targetDb, existing.paidAccountId, existing.paidAmountCents);
      }
      await targetDb.cardStatements.put({
        ...existing,
        paid: false,
        paidAt: undefined,
        paidAccountId: undefined,
        paidAmountCents: undefined,
      });
    }
  });
}

// ==========================================
// LANÇAMENTOS (CONTA, CAIXINHA E CARTÃO)
// ==========================================
export async function createAccountOrTransferTransaction(
  input: {
    type: 'income' | 'expense' | 'transfer';
    description: string;
    category: string;
    amountCents: number;
    date: string;
    competenceMonth?: string;
    sourceId: string;
    targetAccountId?: string;
    paid: boolean;
    notes?: string;
    recurringRuleId?: string;
    salaryTag?: Transaction['salaryTag'];
  },
  targetDb: FinancasDB = db,
): Promise<string> {
  return targetDb.transaction('rw', [targetDb.transactions, targetDb.accounts], async () => {
    const tx: Transaction = {
      id: generateId('tx'),
      type: input.type,
      description: input.description.trim(),
      category: input.category,
      amountCents: Math.max(0, Math.round(input.amountCents)),
      date: input.date,
      competenceMonth: input.competenceMonth ?? getYearMonth(input.date),
      sourceType: 'account',
      sourceId: input.sourceId,
      targetAccountId: input.targetAccountId,
      paid: input.paid,
      paidAt: input.paid ? input.date : undefined,
      recurringRuleId: input.recurringRuleId,
      salaryTag: input.salaryTag,
      notes: input.notes?.trim() || undefined,
      createdAt: new Date().toISOString(),
    };
    await targetDb.transactions.put(tx);
    for (const impact of getTransactionAccountImpact(tx)) {
      await applyBalanceDelta(targetDb, impact.accountId, impact.delta);
    }
    return tx.id;
  });
}

export async function createCardPurchase(
  input: {
    cardId: string;
    description: string;
    category: string;
    totalAmountCents: number;
    purchaseDate: string;
    installments: number;
    notes?: string;
  },
  targetDb: FinancasDB = db,
): Promise<Transaction[]> {
  const card = await targetDb.cards.get(input.cardId);
  if (!card) throw new Error('Cartão não encontrado.');

  const txs = generateCardPurchaseTransactions({
    card,
    description: input.description.trim(),
    category: input.category,
    totalAmountCents: Math.max(0, Math.round(input.totalAmountCents)),
    purchaseDate: input.purchaseDate,
    installments: input.installments,
    notes: input.notes?.trim() || undefined,
  });

  await targetDb.transactions.bulkPut(txs);
  return txs;
}

export async function updateTransaction(
  id: string,
  patch: Partial<
    Pick<
      Transaction,
      | 'description'
      | 'category'
      | 'amountCents'
      | 'date'
      | 'competenceMonth'
      | 'sourceId'
      | 'targetAccountId'
      | 'paid'
      | 'salaryTag'
      | 'notes'
    >
  >,
  targetDb: FinancasDB = db,
): Promise<void> {
  await targetDb.transaction('rw', [targetDb.transactions, targetDb.accounts], async () => {
    const prev = await targetDb.transactions.get(id);
    if (!prev) return;

    // Reverte impacto anterior
    for (const impact of getTransactionAccountImpact(prev)) {
      await applyBalanceDelta(targetDb, impact.accountId, -impact.delta);
    }

    const updated: Transaction = {
      ...prev,
      ...patch,
      description: patch.description !== undefined ? patch.description.trim() : prev.description,
      amountCents: patch.amountCents !== undefined ? Math.max(0, Math.round(patch.amountCents)) : prev.amountCents,
      paidAt:
        patch.paid === undefined
          ? prev.paidAt
          : patch.paid
            ? prev.paidAt ?? getTodayIso()
            : undefined,
    };

    await targetDb.transactions.put(updated);
    for (const impact of getTransactionAccountImpact(updated)) {
      await applyBalanceDelta(targetDb, impact.accountId, impact.delta);
    }
  });
}

export async function toggleTransactionPaid(
  id: string,
  paid: boolean,
  targetDb: FinancasDB = db,
): Promise<void> {
  await updateTransaction(id, { paid }, targetDb);
}

export async function deleteTransaction(
  id: string,
  deleteInstallmentGroup = false,
  targetDb: FinancasDB = db,
): Promise<void> {
  await targetDb.transaction('rw', [targetDb.transactions, targetDb.accounts], async () => {
    const tx = await targetDb.transactions.get(id);
    if (!tx) return;

    if (deleteInstallmentGroup && tx.installmentGroupId) {
      const group = await targetDb.transactions
        .where('installmentGroupId')
        .equals(tx.installmentGroupId)
        .toArray();
      for (const item of group) {
        for (const impact of getTransactionAccountImpact(item)) {
          await applyBalanceDelta(targetDb, impact.accountId, -impact.delta);
        }
      }
      await targetDb.transactions.bulkDelete(group.map((g) => g.id));
      return;
    }

    for (const impact of getTransactionAccountImpact(tx)) {
      await applyBalanceDelta(targetDb, impact.accountId, -impact.delta);
    }
    await targetDb.transactions.delete(id);
  });
}

// ==========================================
// RECORRENTES / FIXOS
// ==========================================
export async function saveRecurringRule(
  input: Omit<RecurringRule, 'id' | 'createdAt' | 'exceptions'> & { id?: string },
  targetDb: FinancasDB = db,
): Promise<string> {
  const id = input.id ?? generateId('rec');
  const existing = input.id ? await targetDb.recurringRules.get(input.id) : undefined;
  await targetDb.recurringRules.put({
    id,
    type: input.type,
    description: input.description.trim(),
    category: input.category,
    amountCents: Math.max(0, Math.round(input.amountCents)),
    dayOfMonth: Math.max(1, Math.min(31, Math.round(input.dayOfMonth))),
    paymentMethod: input.paymentMethod || undefined,
    sourceType: input.sourceType,
    sourceId: input.sourceId,
    startMonth: input.startMonth,
    endMonth: input.endMonth || undefined,
    active: input.active,
    exceptions: existing?.exceptions ?? {},
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  });
  return id;
}

export async function deleteRecurringRule(id: string, targetDb: FinancasDB = db): Promise<void> {
  await targetDb.recurringRules.delete(id);
}

export async function skipRecurringMonth(
  ruleId: string,
  month: string,
  targetDb: FinancasDB = db,
): Promise<void> {
  const rule = await targetDb.recurringRules.get(ruleId);
  if (!rule) return;
  const exceptions = { ...rule.exceptions, [month]: { ...rule.exceptions[month], skipped: true } };
  await targetDb.recurringRules.update(ruleId, { exceptions });
}

export async function unskipRecurringMonth(
  ruleId: string,
  month: string,
  targetDb: FinancasDB = db,
): Promise<void> {
  const rule = await targetDb.recurringRules.get(ruleId);
  if (!rule) return;
  const prevEx = rule.exceptions[month] ?? {};
  const exceptions = { ...rule.exceptions, [month]: { ...prevEx, skipped: false } };
  await targetDb.recurringRules.update(ruleId, { exceptions });
}

export async function setRecurringMonthOverride(
  ruleId: string,
  month: string,
  overrideAmountCents: number | null,
  targetDb: FinancasDB = db,
): Promise<void> {
  const rule = await targetDb.recurringRules.get(ruleId);
  if (!rule) return;
  const prevEx = rule.exceptions[month] ?? {};
  const nextEx =
    overrideAmountCents === null
      ? { ...prevEx, overrideAmountCents: undefined }
      : { ...prevEx, overrideAmountCents: Math.max(0, Math.round(overrideAmountCents)), skipped: false };
  const exceptions = { ...rule.exceptions, [month]: nextEx };
  await targetDb.recurringRules.update(ruleId, { exceptions });
}

export async function materializeRecurringOccurrence(
  rule: RecurringRule,
  month: string,
  date: string,
  amountCents: number,
  paid: boolean,
  targetDb: FinancasDB = db,
): Promise<string> {
  return targetDb.transaction('rw', [targetDb.transactions, targetDb.accounts], async () => {
    const tx: Transaction = {
      id: generateId('tx'),
      type: rule.type,
      description: rule.description,
      category: rule.category,
      amountCents: Math.max(0, Math.round(amountCents)),
      date,
      competenceMonth: month,
      sourceType: rule.sourceType,
      sourceId: rule.sourceId,
      paid: rule.sourceType === 'account' ? paid : false,
      paidAt: rule.sourceType === 'account' && paid ? date : undefined,
      recurringRuleId: rule.id,
      createdAt: new Date().toISOString(),
    };
    await targetDb.transactions.put(tx);
    for (const impact of getTransactionAccountImpact(tx)) {
      await applyBalanceDelta(targetDb, impact.accountId, impact.delta);
    }
    return tx.id;
  });
}

// ==========================================
// DÍVIDAS (QUEM ME DEVE)
// ==========================================
export async function saveDebt(
  input: Omit<Debt, 'id' | 'createdAt' | 'payments' | 'status'> & {
    id?: string;
    updatedPaymentMethods?: Record<string, string>;
  },
  targetDb: FinancasDB = db,
): Promise<string> {
  const id = input.id ?? generateId('debt');
  const existing = input.id ? await targetDb.debts.get(input.id) : undefined;
  const lentMethod = (input.lentMethod || input.paymentMethod || 'Pix').trim();
  const payments = (existing?.payments ?? []).map((p) => {
    const edited = input.updatedPaymentMethods?.[p.id];
    if (edited !== undefined) {
      return { ...p, method: edited.trim() || p.method };
    }
    return p;
  });
  const nextDebt: Debt = {
    id,
    debtorName: input.debtorName.trim(),
    originalAmountCents: Math.max(0, Math.round(input.originalAmountCents)),
    principalAmountCents:
      input.principalAmountCents !== undefined
        ? Math.max(0, Math.round(input.principalAmountCents))
        : existing?.principalAmountCents,
    interestMode: input.interestMode ?? existing?.interestMode,
    interestPercent: input.interestPercent,
    interestScope: input.interestScope,
    interestRegime: input.interestRegime,
    interestMonths: input.interestMonths,
    installmentCount: input.installmentCount,
    installmentSchedule: input.installmentSchedule,
    date: input.date,
    paymentMethod: lentMethod,
    lentMethod,
    expectedReceiveMethod: input.expectedReceiveMethod?.trim() || undefined,
    expectedDate: input.expectedDate,
    status: existing?.status ?? 'open',
    notes: input.notes?.trim() || undefined,
    payments,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  };
  nextDebt.status = computeDebtStatus(nextDebt);
  await targetDb.debts.put(nextDebt);
  return id;
}

export async function recordDebtPayment(
  debtId: string,
  payment: {
    amountCents: number;
    date: string;
    method: string;
    accountId: string;
  },
  targetDb: FinancasDB = db,
): Promise<void> {
  await targetDb.transaction(
    'rw',
    [targetDb.debts, targetDb.transactions, targetDb.accounts],
    async () => {
      const debt = await targetDb.debts.get(debtId);
      if (!debt) return;

      const remaining = getDebtRemainingCents(debt);
      const amountCents = Math.min(remaining, Math.max(0, Math.round(payment.amountCents)));
      if (amountCents <= 0) return;

      // Cria receita recebida imediatamente no caixa da conta escolhida
      const receivedMethod = payment.method.trim() || 'Pix';
      const txId = generateId('tx');
      const tx: Transaction = {
        id: txId,
        type: 'income',
        description: `Recebimento: ${debt.debtorName}`,
        category: 'Recebimento',
        amountCents,
        date: payment.date,
        competenceMonth: getYearMonth(payment.date),
        sourceType: 'account',
        sourceId: payment.accountId,
        paid: true,
        paidAt: payment.date,
        debtId: debt.id,
        notes: `Recebido via ${receivedMethod}`,
        createdAt: new Date().toISOString(),
      };
      await targetDb.transactions.put(tx);
      await applyBalanceDelta(targetDb, payment.accountId, amountCents);

      const payments = [
        ...debt.payments,
        {
          id: generateId('dp'),
          date: payment.date,
          amountCents,
          method: receivedMethod,
          accountId: payment.accountId,
          transactionId: txId,
        },
      ];
      const updated: Debt = { ...debt, payments, status: 'open' };
      updated.status = computeDebtStatus(updated);
      await targetDb.debts.put(updated);
    },
  );
}

export async function markDebtUncollectible(
  debtId: string,
  uncollectible: boolean,
  targetDb: FinancasDB = db,
): Promise<void> {
  const debt = await targetDb.debts.get(debtId);
  if (!debt) return;
  const updated: Debt = {
    ...debt,
    status: uncollectible ? 'uncollectible' : 'open',
  };
  updated.status = computeDebtStatus(updated);
  await targetDb.debts.put(updated);
}

export type DeleteDebtPaymentMode = 'revert_payments' | 'keep_payments';

export interface DeletedDebtUndoSnapshot {
  debt: Debt;
  mode: DeleteDebtPaymentMode;
  removedTransactions: Transaction[];
  detachedTransactionIds: string[];
  balanceDeltas: { accountId: string; revertedCents: number }[];
}

/**
 * Exclui uma dívida com escolha explícita para eventuais pagamentos já registrados:
 * - 'revert_payments': remove os lançamentos de recebimento e desconta dos saldos das contas.
 * - 'keep_payments': mantém lançamentos e saldos, apenas desvinculando `debtId`.
 * Retorna um snapshot completo para permitir "Desfazer".
 */
export async function deleteDebt(
  debtId: string,
  mode: DeleteDebtPaymentMode = 'keep_payments',
  targetDb: FinancasDB = db,
): Promise<DeletedDebtUndoSnapshot | null> {
  let snapshot: DeletedDebtUndoSnapshot | null = null;

  await targetDb.transaction(
    'rw',
    [targetDb.debts, targetDb.transactions, targetDb.accounts],
    async () => {
      const debt = await targetDb.debts.get(debtId);
      if (!debt) return;

      const byDebtId = await targetDb.transactions.where('debtId').equals(debtId).toArray();
      const linkedMap = new Map<string, Transaction>();
      for (const tx of byDebtId) linkedMap.set(tx.id, tx);
      for (const p of debt.payments) {
        if (p.transactionId && !linkedMap.has(p.transactionId)) {
          const tx = await targetDb.transactions.get(p.transactionId);
          if (tx) linkedMap.set(tx.id, tx);
        }
      }

      const linkedTxs = Array.from(linkedMap.values());
      const removedTransactions: Transaction[] = [];
      const detachedTransactionIds: string[] = [];
      const balanceDeltas: { accountId: string; revertedCents: number }[] = [];

      if (mode === 'revert_payments') {
        for (const tx of linkedTxs) {
          if (tx.paid && tx.sourceType === 'account') {
            await applyBalanceDelta(targetDb, tx.sourceId, -tx.amountCents);
            balanceDeltas.push({ accountId: tx.sourceId, revertedCents: tx.amountCents });
          }
          removedTransactions.push({ ...tx });
          await targetDb.transactions.delete(tx.id);
        }
      } else {
        for (const tx of linkedTxs) {
          await targetDb.transactions.update(tx.id, { debtId: undefined });
          detachedTransactionIds.push(tx.id);
        }
      }

      await targetDb.debts.delete(debtId);

      snapshot = {
        debt: {
          ...debt,
          payments: debt.payments.map((p) => ({ ...p })),
          installmentSchedule: debt.installmentSchedule
            ? debt.installmentSchedule.map((i) => ({ ...i }))
            : undefined,
        },
        mode,
        removedTransactions,
        detachedTransactionIds,
        balanceDeltas,
      };
    },
  );

  return snapshot;
}

/**
 * Restaura uma dívida excluída (e seus lançamentos/saldos conforme o modo escolhido na exclusão).
 */
export async function restoreDeletedDebt(
  snapshot: DeletedDebtUndoSnapshot,
  targetDb: FinancasDB = db,
): Promise<void> {
  await targetDb.transaction(
    'rw',
    [targetDb.debts, targetDb.transactions, targetDb.accounts],
    async () => {
      await targetDb.debts.put(snapshot.debt);

      if (snapshot.mode === 'revert_payments') {
        if (snapshot.removedTransactions.length > 0) {
          await targetDb.transactions.bulkPut(snapshot.removedTransactions);
        }
        for (const d of snapshot.balanceDeltas) {
          await applyBalanceDelta(targetDb, d.accountId, d.revertedCents);
        }
      } else {
        for (const txId of snapshot.detachedTransactionIds) {
          await targetDb.transactions.update(txId, { debtId: snapshot.debt.id });
        }
      }
    },
  );
}

// ==========================================
// INVESTIMENTOS & ESTRATÉGIA
// ==========================================
export async function saveInvestmentStrategy(
  strategy: InvestmentStrategy,
  targetDb: FinancasDB = db,
): Promise<void> {
  const validation = validateStrategyTargets(strategy.buckets);
  if (!validation.isValid) {
    throw new Error(validation.statusText);
  }
  await targetDb.investmentStrategy.put({
    ...strategy,
    id: 'strategy',
    updatedAt: new Date().toISOString(),
  });
}

export async function saveStrategyMetadataOnly(
  buckets: InvestmentStrategy['buckets'],
  targetDb: FinancasDB = db,
): Promise<void> {
  await targetDb.investmentStrategy.put({
    id: 'strategy',
    buckets,
    updatedAt: new Date().toISOString(),
  });
}

export async function saveInvestmentAsset(
  input: {
    id?: string;
    bucketKey: BucketKey;
    name: string;
    assetType: string;
    valueCents: number;
    ticker?: string;
    quantity?: number;
    unitPriceCents?: number;
    stockData?: InvestmentAssetStockData;
    notes?: string;
  },
  targetDb: FinancasDB = db,
): Promise<string> {
  const id = input.id ?? generateId('ast');
  const ticker = normalizeAssetTicker(input.ticker);
  const quantity =
    input.quantity !== undefined ? Math.max(0, Math.floor(input.quantity)) : undefined;
  const unitPriceCents =
    input.unitPriceCents !== undefined ? Math.max(0, Math.round(input.unitPriceCents)) : undefined;
  const computedValueCents =
    quantity !== undefined && unitPriceCents !== undefined
      ? quantity * unitPriceCents
      : Math.max(0, Math.round(input.valueCents));

  await targetDb.investmentAssets.put({
    id,
    bucketKey: input.bucketKey,
    name: input.name.trim(),
    assetType: input.assetType,
    valueCents: computedValueCents,
    ticker,
    quantity,
    unitPriceCents,
    stockData: input.stockData
      ? {
          ...input.stockData,
          annualDividends: input.stockData.annualDividends.map((d) => ({ ...d })),
        }
      : undefined,
    notes: input.notes?.trim() || undefined,
    updatedAt: new Date().toISOString(),
  });
  return id;
}

export async function bulkSaveInvestmentAssets(
  assets: InvestmentAsset[],
  targetDb: FinancasDB = db,
): Promise<void> {
  if (assets.length === 0) return;
  await targetDb.investmentAssets.bulkPut(assets);
}

export interface AssetUnificationMigrationResult {
  autoMigratedCount: number;
  removedAlreadyMigratedCount: number;
  pendingDuplicateCount: number;
}

/**
 * Migra itens legados de `settings.stockAssistant.items` para `investmentAssets`.
 * Itens sem conflito são migrados automaticamente.
 * Possíveis duplicados permanecem em `settings.stockAssistant.items` até o usuário revisar e confirmar.
 */
export async function runAssetUnificationMigration(
  targetDb: FinancasDB = db,
): Promise<AssetUnificationMigrationResult> {
  let result: AssetUnificationMigrationResult = {
    autoMigratedCount: 0,
    removedAlreadyMigratedCount: 0,
    pendingDuplicateCount: 0,
  };

  await targetDb.transaction('rw', [targetDb.settings, targetDb.investmentAssets], async () => {
    const settings = await targetDb.settings.get('app');
    const legacyItems = settings?.stockAssistant?.items ?? [];
    if (!settings || legacyItems.length === 0) return;

    const currentAssets = await targetDb.investmentAssets.toArray();
    const classified = classifyLegacyStockItems(currentAssets, legacyItems);

    if (classified.safeToAutoMigrate.length > 0) {
      const converted = classified.safeToAutoMigrate.map((item) => stockItemToAsset(item));
      await targetDb.investmentAssets.bulkPut(converted);
    }

    const pendingItems = classified.duplicateCandidates.map((c) => c.legacyStock);
    const shouldUpdateSettings =
      classified.safeToAutoMigrate.length > 0 || classified.alreadyMigratedIds.length > 0;

    if (shouldUpdateSettings && settings.stockAssistant) {
      await targetDb.settings.put({
        ...settings,
        stockAssistant: {
          ...settings.stockAssistant,
          items: pendingItems,
        },
      });
    }

    result = {
      autoMigratedCount: classified.safeToAutoMigrate.length,
      removedAlreadyMigratedCount: classified.alreadyMigratedIds.length,
      pendingDuplicateCount: pendingItems.length,
    };
  });

  return result;
}

export interface LegacyDuplicateDecision {
  legacyStockId: string;
  action: 'merge' | 'separate';
  targetAssetId?: string;
}

/**
 * Aplica a decisão explícita do usuário sobre possíveis duplicados entre `settings.stockAssistant.items`
 * e `investmentAssets`.
 */
export async function resolveLegacyDuplicates(
  decisions: LegacyDuplicateDecision[],
  targetDb: FinancasDB = db,
): Promise<{ mergedCount: number; separatedCount: number }> {
  if (decisions.length === 0) return { mergedCount: 0, separatedCount: 0 };

  let mergedCount = 0;
  let separatedCount = 0;

  await targetDb.transaction('rw', [targetDb.settings, targetDb.investmentAssets], async () => {
    const settings = await targetDb.settings.get('app');
    const stockCfg = settings?.stockAssistant;
    if (!settings || !stockCfg || stockCfg.items.length === 0) return;

    const legacyById = new Map(stockCfg.items.map((it) => [it.id, it]));
    const resolvedIds = new Set<string>();

    for (const d of decisions) {
      const legacy = legacyById.get(d.legacyStockId);
      if (!legacy) continue;

      if (d.action === 'merge' && d.targetAssetId) {
        const existing = await targetDb.investmentAssets.get(d.targetAssetId);
        if (existing) {
          const merged = mergeLegacyStockIntoAsset(existing, legacy);
          await targetDb.investmentAssets.put(merged);
          resolvedIds.add(legacy.id);
          mergedCount += 1;
          continue;
        }
      }

      // 'separate' ou fallback se o alvo não existir mais
      const newAsset = stockItemToAsset(legacy);
      await targetDb.investmentAssets.put(newAsset);
      resolvedIds.add(legacy.id);
      separatedCount += 1;
    }

    if (resolvedIds.size > 0) {
      await targetDb.settings.put({
        ...settings,
        stockAssistant: {
          ...stockCfg,
          items: stockCfg.items.filter((it) => !resolvedIds.has(it.id)),
        },
      });
    }
  });

  return { mergedCount, separatedCount };
}

/**
 * Une dois ativos internos já dentro de `investmentAssets`, preservando `primaryId`
 * e atualizando vínculos de dividendos.
 */
export async function mergeInternalAssetPair(
  primaryId: string,
  duplicateId: string,
  targetDb: FinancasDB = db,
): Promise<boolean> {
  if (primaryId === duplicateId) return false;
  let mergedOk = false;

  await targetDb.transaction('rw', [targetDb.investmentAssets, targetDb.dividends], async () => {
    const [primary, duplicate] = await Promise.all([
      targetDb.investmentAssets.get(primaryId),
      targetDb.investmentAssets.get(duplicateId),
    ]);
    if (!primary || !duplicate) return;

    const merged = mergeTwoAssets(primary, duplicate);
    await targetDb.investmentAssets.put(merged);

    const linkedDividends = await targetDb.dividends
      .where('assetId')
      .equals(duplicateId)
      .toArray();
    for (const div of linkedDividends) {
      await targetDb.dividends.update(div.id, {
        assetId: primaryId,
        assetName: merged.ticker ? `${merged.ticker}` : merged.name,
      });
    }

    await targetDb.investmentAssets.delete(duplicateId);
    mergedOk = true;
  });

  return mergedOk;
}

export async function deleteInvestmentAsset(id: string, targetDb: FinancasDB = db): Promise<void> {
  await targetDb.investmentAssets.delete(id);
}

export async function saveDividend(
  input: Omit<DividendRecord, 'id' | 'month'> & { id?: string },
  targetDb: FinancasDB = db,
): Promise<string> {
  const id = input.id ?? generateId('div');
  await targetDb.dividends.put({
    id,
    assetId: input.assetId || undefined,
    assetName: input.assetName.trim(),
    date: input.date,
    month: getYearMonth(input.date),
    amountCents: Math.max(0, Math.round(input.amountCents)),
    notes: input.notes?.trim() || undefined,
  });
  return id;
}

export async function deleteDividend(id: string, targetDb: FinancasDB = db): Promise<void> {
  await targetDb.dividends.delete(id);
}

// ==========================================
// MOEDAS ESTRANGEIRAS E VIAGEM
// ==========================================
export async function saveCurrencyConfig(
  input: Pick<CurrencyConfig, 'code' | 'name' | 'symbol' | 'currentRateMicros' | 'rateDate' | 'rateSource'>,
  targetDb: FinancasDB = db,
): Promise<void> {
  await targetDb.currencies.put({
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    symbol: input.symbol.trim(),
    currentRateMicros: Math.max(0, Math.round(input.currentRateMicros)),
    rateDate: input.rateDate,
    rateSource: input.rateSource,
    updatedAt: new Date().toISOString(),
  });
}

export async function updateCurrencyRate(
  code: string,
  rateMicros: number,
  rateDate: string,
  rateSource: 'api' | 'manual',
  targetDb: FinancasDB = db,
): Promise<void> {
  await targetDb.currencies.update(code.toUpperCase(), {
    currentRateMicros: Math.max(0, Math.round(rateMicros)),
    rateDate,
    rateSource,
    updatedAt: new Date().toISOString(),
  });
}

export async function saveCurrencyPurchase(
  input: Omit<CurrencyPurchase, 'id' | 'totalCostBrlCents'> & { id?: string },
  targetDb: FinancasDB = db,
): Promise<string> {
  const id = input.id ?? generateId('fxp');
  const foreignCents = Math.max(0, Math.round(input.foreignCents));
  const rateMicros = Math.max(0, Math.round(input.rateMicros));
  const iofCents = Math.max(0, Math.round(input.iofCents));
  const spreadCents = Math.max(0, Math.round(input.spreadCents));
  const totalCostBrlCents = computePurchaseTotalCostBrlCents(
    foreignCents,
    rateMicros,
    iofCents,
    spreadCents,
  );

  await targetDb.currencyPurchases.put({
    id,
    currencyCode: input.currencyCode.toUpperCase(),
    date: input.date,
    foreignCents,
    rateMicros,
    iofCents,
    spreadCents,
    totalCostBrlCents,
    storageLocation: input.storageLocation.trim() || 'Não informado',
    notes: input.notes?.trim() || undefined,
  });
  return id;
}

export async function deleteCurrencyPurchase(id: string, targetDb: FinancasDB = db): Promise<void> {
  await targetDb.currencyPurchases.delete(id);
}

export async function saveTravelGoal(
  input: Omit<TravelGoal, 'id'> & { id?: string },
  targetDb: FinancasDB = db,
): Promise<string> {
  const id = input.id ?? generateId('goal');
  await targetDb.travelGoals.put({
    id,
    currencyCode: input.currencyCode.toUpperCase(),
    name: input.name.trim(),
    targetForeignCents: Math.max(0, Math.round(input.targetForeignCents)),
    targetDate: input.targetDate,
    notes: input.notes?.trim() || undefined,
  });
  return id;
}

export async function deleteTravelGoal(id: string, targetDb: FinancasDB = db): Promise<void> {
  await targetDb.travelGoals.delete(id);
}
