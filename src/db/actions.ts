import { buildStatementId, generateCardPurchaseTransactions } from '../domain/cards';
import { computePurchaseTotalCostBrlCents } from '../domain/currencies';
import { computeDebtStatus, getDebtRemainingCents } from '../domain/debts';
import { validateStrategyTargets } from '../domain/investments';
import { generateId, getTodayIso, getYearMonth } from '../domain/money';
import type {
  Account,
  AppSettings,
  BucketKey,
  CreditCard,
  CurrencyConfig,
  CurrencyPurchase,
  Debt,
  DividendRecord,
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
  targetDb: FinancasDB = db,
): Promise<void> {
  await updateSettings({ investorProfileResult: result }, targetDb);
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
      'description' | 'category' | 'amountCents' | 'date' | 'competenceMonth' | 'sourceId' | 'targetAccountId' | 'paid' | 'notes'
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
  input: Omit<Debt, 'id' | 'createdAt' | 'payments' | 'status'> & { id?: string },
  targetDb: FinancasDB = db,
): Promise<string> {
  const id = input.id ?? generateId('debt');
  const existing = input.id ? await targetDb.debts.get(input.id) : undefined;
  const nextDebt: Debt = {
    id,
    debtorName: input.debtorName.trim(),
    originalAmountCents: Math.max(0, Math.round(input.originalAmountCents)),
    date: input.date,
    paymentMethod: input.paymentMethod,
    expectedDate: input.expectedDate,
    status: existing?.status ?? 'open',
    notes: input.notes?.trim() || undefined,
    payments: existing?.payments ?? [],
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
          method: payment.method,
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
    notes?: string;
  },
  targetDb: FinancasDB = db,
): Promise<string> {
  const id = input.id ?? generateId('ast');
  await targetDb.investmentAssets.put({
    id,
    bucketKey: input.bucketKey,
    name: input.name.trim(),
    assetType: input.assetType,
    valueCents: Math.max(0, Math.round(input.valueCents)),
    notes: input.notes?.trim() || undefined,
    updatedAt: new Date().toISOString(),
  });
  return id;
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
