import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { deleteDebt, recordDebtPayment, restoreDeletedDebt, saveDebt } from '../db/actions';
import { ensureInitialData, FinancasDB } from '../db/database';
import {
  BACKUP_APP_ID,
  BACKUP_SCHEMA_VERSION,
  exportDebtsToCsv,
  validateBackupPayload,
} from '../domain/backup';
import {
  calculateInterest,
  computeDebtStatus,
  computeDebtTerms,
  formatTransferMethod,
  getDebtExpectedInMonthCents,
  getDebtLentMethod,
  getDebtPaidCents,
  getDebtReceivedMethodsSummary,
  getDebtRemainingCents,
  isDebtOverdue,
  splitTransferMethod,
} from '../domain/debts';
import { createEmptyStrategy } from '../domain/investments';
import { DEFAULT_SETTINGS } from '../db/database';
import type { Debt } from '../domain/types';

describe('dívidas (quem me deve)', () => {
  const baseDebt: Debt = {
    id: 'd1',
    debtorName: 'Maria',
    originalAmountCents: 50000,
    date: '2026-11-01',
    paymentMethod: 'Pix',
    expectedDate: '2026-12-10',
    status: 'open',
    payments: [],
    createdAt: '2026-11-01',
  };

  it('detecta atraso corretamente e não apaga dívida', () => {
    expect(isDebtOverdue(baseDebt, '2026-12-25')).toBe(true);
    expect(isDebtOverdue(baseDebt, '2026-12-05')).toBe(false);
  });

  it('calcula pagamento parcial e quitação', () => {
    const partial: Debt = {
      ...baseDebt,
      payments: [{ id: 'p1', date: '2026-12-05', amountCents: 20000, method: 'Pix', accountId: 'a1' }],
    };
    expect(getDebtPaidCents(partial)).toBe(20000);
    expect(getDebtRemainingCents(partial)).toBe(30000);
    expect(computeDebtStatus(partial)).toBe('partial');

    const paid: Debt = {
      ...partial,
      payments: [
        ...partial.payments,
        { id: 'p2', date: '2026-12-20', amountCents: 30000, method: 'Pix', accountId: 'a1' },
      ],
    };
    expect(computeDebtStatus(paid)).toBe('paid');
    expect(isDebtOverdue(paid, '2027-01-10')).toBe(false);
  });

  it('preserva status "não vou receber" (uncollectible)', () => {
    const lost: Debt = { ...baseDebt, status: 'uncollectible' };
    expect(computeDebtStatus(lost)).toBe('uncollectible');
    expect(isDebtOverdue(lost, '2027-01-10')).toBe(false);
  });

  it('edita todos os campos (inclusive valor) preservando pagamentos já recebidos e saldo da conta', async () => {
    const testDb = new FinancasDB(`debt_edit_${Math.random().toString(36).slice(2)}`);
    await testDb.open();
    await ensureInitialData(testDb);

    const id = await saveDebt(
      {
        debtorName: 'Carlos',
        originalAmountCents: 60000,
        date: '2026-11-01',
        paymentMethod: 'Pix',
        expectedDate: '2027-01-10',
        notes: 'Inicial',
      },
      testDb,
    );

    await recordDebtPayment(
      id,
      { amountCents: 25000, date: '2026-12-05', method: 'Pix', accountId: 'acc_main' },
      testDb,
    );
    const accAfterPayment = await testDb.accounts.get('acc_main');
    expect(accAfterPayment?.balanceCents).toBe(25000);

    // Editar tudo e aumentar valor para R$ 800,00
    await saveDebt(
      {
        id,
        debtorName: 'Carlos Silva',
        originalAmountCents: 80000,
        date: '2026-11-02',
        paymentMethod: 'Transferência',
        expectedDate: '2027-02-15',
        notes: 'Atualizado',
      },
      testDb,
    );
    let updated = (await testDb.debts.get(id))!;
    expect(updated.debtorName).toBe('Carlos Silva');
    expect(updated.originalAmountCents).toBe(80000);
    expect(updated.paymentMethod).toBe('Transferência');
    expect(updated.notes).toBe('Atualizado');
    expect(updated.payments).toHaveLength(1);
    expect(updated.payments[0].amountCents).toBe(25000);
    expect(getDebtRemainingCents(updated)).toBe(55000);
    expect(updated.status).toBe('partial');
    expect((await testDb.accounts.get('acc_main'))?.balanceCents).toBe(25000);

    // Reduzir para igual ao já recebido -> quitada preservando pagamento
    await saveDebt({ ...updated, originalAmountCents: 25000 }, testDb);
    updated = (await testDb.debts.get(id))!;
    expect(updated.status).toBe('paid');
    expect(updated.payments).toHaveLength(1);

    // Aumentar novamente -> volta a parcial preservando pagamento
    await saveDebt({ ...updated, originalAmountCents: 40000 }, testDb);
    updated = (await testDb.debts.get(id))!;
    expect(updated.status).toBe('partial');
    expect(getDebtRemainingCents(updated)).toBe(15000);
    expect(updated.payments).toHaveLength(1);
  });

  it('calcula juros e parcelas nos 3 exemplos exatos e no modo porcentagem', () => {
    // 100 que voltam 150 = ganho de 50 (50%)
    const ex1 = computeDebtTerms({
      principalCents: 10000,
      interestMode: 'final_amount',
      finalAmountCents: 15000,
      installmentCount: 1,
    });
    expect(ex1.totalToReceiveCents).toBe(15000);
    expect(ex1.gainCents).toBe(5000);
    expect(ex1.gainPercent).toBe(50);

    // 500 em 2x de 300 = total 600, ganho de 100 (20%)
    const ex2 = computeDebtTerms({
      principalCents: 50000,
      interestMode: 'final_amount',
      perInstallmentCents: 30000,
      installmentCount: 2,
    });
    expect(ex2.totalToReceiveCents).toBe(60000);
    expect(ex2.gainCents).toBe(10000);
    expect(ex2.gainPercent).toBe(20);
    expect(ex2.installmentAmountsCents).toEqual([30000, 30000]);

    // 500 em 2x de 250 = sem juros
    const ex3 = computeDebtTerms({
      principalCents: 50000,
      interestMode: 'none',
      installmentCount: 2,
    });
    expect(ex3.totalToReceiveCents).toBe(50000);
    expect(ex3.gainCents).toBe(0);
    expect(ex3.hasInterest).toBe(false);
    expect(ex3.installmentAmountsCents).toEqual([25000, 25000]);

    // Porcentagem: 10% sobre o total
    const pctTotal = computeDebtTerms({
      principalCents: 50000,
      interestMode: 'percent',
      interestPercent: 10,
      interestScope: 'total',
      installmentCount: 2,
    });
    expect(pctTotal.totalToReceiveCents).toBe(55000);
    expect(pctTotal.gainCents).toBe(5000);

    // Ao mês simples e compostos
    const simpleM = computeDebtTerms({
      principalCents: 100000,
      interestMode: 'percent',
      interestPercent: 5,
      interestScope: 'monthly',
      interestRegime: 'simple',
      interestMonths: 4,
      installmentCount: 4,
    });
    expect(simpleM.totalToReceiveCents).toBe(120000);

    const compoundM = computeDebtTerms({
      principalCents: 100000,
      interestMode: 'percent',
      interestPercent: 5,
      interestScope: 'monthly',
      interestRegime: 'compound',
      interestMonths: 4,
      installmentCount: 4,
    });
    expect(compoundM.totalToReceiveCents).toBe(121551);

    // Cronograma de parcelas + pagamento parcial alocado por mês
    const scheduled: Debt = {
      ...baseDebt,
      originalAmountCents: 60000,
      principalAmountCents: 50000,
      installmentCount: 2,
      installmentSchedule: [
        { number: 1, dueDate: '2027-01-10', amountCents: 30000 },
        { number: 2, dueDate: '2027-02-10', amountCents: 30000 },
      ],
      payments: [{ id: 'p1', date: '2027-01-05', amountCents: 30000, method: 'Pix', accountId: 'a1' }],
    };
    expect(getDebtExpectedInMonthCents(scheduled, '2027-01')).toBe(0);
    expect(getDebtExpectedInMonthCents(scheduled, '2027-02')).toBe(30000);
  });

  it('registra separadamente como emprestei e como recebi em cada pagamento parcial', async () => {
    const testDb = new FinancasDB(`debt_methods_${Math.random().toString(36).slice(2)}`);
    await testDb.open();
    await ensureInitialData(testDb);

    expect(formatTransferMethod('Outro', 'Cheque')).toBe('Outro (Cheque)');
    expect(splitTransferMethod('Outro (Cheque)')).toEqual({ base: 'Outro', detail: 'Cheque' });
    expect(splitTransferMethod('Dinheiro')).toEqual({ base: 'Dinheiro', detail: '' });

    const id = await saveDebt(
      {
        debtorName: 'Lucas',
        originalAmountCents: 60000,
        date: '2026-12-01',
        paymentMethod: 'Dinheiro',
        lentMethod: 'Dinheiro',
        expectedReceiveMethod: 'Pix',
        expectedDate: '2027-01-10',
      },
      testDb,
    );

    await recordDebtPayment(
      id,
      { amountCents: 20000, date: '2026-12-10', method: 'Pix', accountId: 'acc_main' },
      testDb,
    );
    await recordDebtPayment(
      id,
      { amountCents: 25000, date: '2026-12-15', method: 'Transferência', accountId: 'acc_main' },
      testDb,
    );
    await recordDebtPayment(
      id,
      { amountCents: 15000, date: '2026-12-20', method: 'Outro (Cheque)', accountId: 'acc_main' },
      testDb,
    );

    let debt = (await testDb.debts.get(id))!;
    expect(getDebtLentMethod(debt)).toBe('Dinheiro');
    expect(debt.expectedReceiveMethod).toBe('Pix');
    expect(debt.payments.map((p) => p.method)).toEqual(['Pix', 'Transferência', 'Outro (Cheque)']);
    expect(getDebtReceivedMethodsSummary(debt)).toBe('Pix, Transferência, Outro (Cheque)');
    expect((await testDb.accounts.get('acc_main'))?.balanceCents).toBe(60000);

    const txs = await testDb.transactions.toArray();
    expect(txs.some((t) => t.notes === 'Recebido via Pix')).toBe(true);
    expect(txs.some((t) => t.notes === 'Recebido via Transferência')).toBe(true);
    expect(txs.some((t) => t.notes === 'Recebido via Outro (Cheque)')).toBe(true);

    // Editar como emprestou e corrigir 1º pagamento sem perder histórico nem alterar saldo
    const p1Id = debt.payments[0].id;
    await saveDebt(
      {
        ...debt,
        lentMethod: 'Transferência',
        paymentMethod: 'Transferência',
        updatedPaymentMethods: { [p1Id]: 'Dinheiro' },
      },
      testDb,
    );
    debt = (await testDb.debts.get(id))!;
    expect(getDebtLentMethod(debt)).toBe('Transferência');
    expect(debt.payments[0].method).toBe('Dinheiro');
    expect((await testDb.accounts.get('acc_main'))?.balanceCents).toBe(60000);

    // CSV separado
    const csv = exportDebtsToCsv([debt]);
    expect(csv).toContain('Devedor;Data;Previsão;Como Emprestei;Como Recebi');
    expect(csv).toContain('Transferência');
    expect(csv).toMatch(/Dinheiro \(R\$\s200,00\)/);
    expect(csv).toMatch(/Transferência \(R\$\s250,00\)/);
    expect(csv).toMatch(/Outro \(Cheque\) \(R\$\s150,00\)/);

    // Migração retrocompatível de dívida antiga sem lentMethod
    const legacyValidation = validateBackupPayload({
      app: BACKUP_APP_ID,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: '2026-12-25T00:00:00Z',
      data: {
        settings: DEFAULT_SETTINGS,
        accounts: [],
        cards: [],
        cardStatements: [],
        transactions: [],
        recurringRules: [],
        debts: [baseDebt],
        investmentStrategy: createEmptyStrategy(),
        investmentAssets: [],
        dividends: [],
        currencies: [],
        currencyPurchases: [],
        travelGoals: [],
      },
    });
    expect(legacyValidation.ok).toBe(true);
    expect(legacyValidation.file?.data.debts[0].lentMethod).toBe('Pix');
  });

  it('exclui dívida sem pagamentos, com revert_payments e keep_payments, e permite Desfazer', async () => {
    const testDb = new FinancasDB(`financas_debt_del_${Math.random().toString(36).slice(2)}`);
    await ensureInitialData(testDb);

    // 1) Dívida sem pagamentos
    const noPayId = await saveDebt(
      {
        debtorName: 'Carlos',
        originalAmountCents: 10000,
        date: '2026-12-01',
        paymentMethod: 'Pix',
        expectedDate: '2027-01-01',
      },
      testDb,
    );
    const snapNoPay = await deleteDebt(noPayId, 'revert_payments', testDb);
    expect(snapNoPay).not.toBeNull();
    expect(await testDb.debts.get(noPayId)).toBeUndefined();
    await restoreDeletedDebt(snapNoPay!, testDb);
    expect(await testDb.debts.get(noPayId)).toBeDefined();

    // 2) Dívida com pagamento parcial: revert_payments desconta do saldo e remove tx
    const debtId = await saveDebt(
      {
        debtorName: 'João',
        originalAmountCents: 50000,
        date: '2026-12-01',
        paymentMethod: 'Pix',
        expectedDate: '2027-01-10',
      },
      testDb,
    );
    await recordDebtPayment(
      debtId,
      { amountCents: 20000, date: '2026-12-10', method: 'Pix', accountId: 'acc_main' },
      testDb,
    );
    expect((await testDb.accounts.get('acc_main'))?.balanceCents).toBe(20000);
    expect(await testDb.transactions.where('debtId').equals(debtId).count()).toBe(1);

    const revertSnap = await deleteDebt(debtId, 'revert_payments', testDb);
    expect(revertSnap?.removedTransactions).toHaveLength(1);
    expect(await testDb.debts.get(debtId)).toBeUndefined();
    expect(await testDb.transactions.where('debtId').equals(debtId).count()).toBe(0);
    expect((await testDb.accounts.get('acc_main'))?.balanceCents).toBe(0);

    // Desfazer restaura dívida, lançamento e saldo (+200)
    await restoreDeletedDebt(revertSnap!, testDb);
    expect(await testDb.debts.get(debtId)).toBeDefined();
    expect(await testDb.transactions.where('debtId').equals(debtId).count()).toBe(1);
    expect((await testDb.accounts.get('acc_main'))?.balanceCents).toBe(20000);

    // 3) Excluir com keep_payments: saldo e lançamento ficam intactos, debtId é limpo
    const keepSnap = await deleteDebt(debtId, 'keep_payments', testDb);
    expect(keepSnap?.detachedTransactionIds).toHaveLength(1);
    expect(await testDb.debts.get(debtId)).toBeUndefined();
    expect((await testDb.accounts.get('acc_main'))?.balanceCents).toBe(20000);
    const detachedTx = await testDb.transactions.get(keepSnap!.detachedTransactionIds[0]);
    expect(detachedTx?.debtId).toBeUndefined();

    // Desfazer re-vincula debtId
    await restoreDeletedDebt(keepSnap!, testDb);
    expect((await testDb.transactions.get(detachedTx!.id))?.debtId).toBe(debtId);
  });
});

describe('calculadora de juros simples e compostos', () => {
  it('calcula exatamente sem aportes mensais', () => {
    const res = calculateInterest({
      principalCents: 100000, // R$ 1.000,00
      ratePercent: 1,
      ratePeriod: 'monthly',
      duration: 12,
      durationUnit: 'months',
    });

    // Simples: 1000 * (1 + 0.01 * 12) = 1120,00
    expect(res.simpleTotalCents).toBe(112000);
    // Composto: 1000 * (1.01)^12 = 1126,83
    expect(res.compoundTotalCents).toBe(112683);
    expect(res.differenceCents).toBe(683);
  });

  it('suporta taxa anual equivalente e aportes mensais', () => {
    const res12NoContrib = calculateInterest({
      principalCents: 100000,
      ratePercent: 12,
      ratePeriod: 'annual',
      duration: 1,
      durationUnit: 'years',
    });
    // Taxa anual equivalente: em 12 meses sem aporte ambos rendem exatamente 12%
    expect(res12NoContrib.simpleTotalCents).toBe(112000);
    expect(res12NoContrib.compoundTotalCents).toBe(112000);

    const res24 = calculateInterest({
      principalCents: 100000,
      monthlyContributionCents: 50000,
      ratePercent: 12,
      ratePeriod: 'annual',
      duration: 2,
      durationUnit: 'years',
    });
    expect(res24.investedCents).toBe(1300000);
    expect(res24.compoundTotalCents).toBeGreaterThan(res24.simpleTotalCents);
  });
});
