import { describe, expect, it } from 'vitest';
import {
  computeCardFirstStatementMonth,
  computeCardStatementSummary,
  generateCardPurchaseTransactions,
} from '../domain/cards';
import { computeNextMonthOverview } from '../domain/dashboard';
import type { Account, CardStatement, CreditCard, Debt, RecurringRule } from '../domain/types';

const card: CreditCard = {
  id: 'card_1',
  name: 'Cartão Teste',
  closingDay: 22,
  dueDay: 5,
  payRule: 'first_business_day',
  archived: false,
  createdAt: '2026-12-01T00:00:00Z',
};

describe('cartões, parcelamentos e regra anti-duplicidade', () => {
  it('determina corretamente o mês da 1ª fatura antes e após o fechamento', () => {
    // Fecha dia 22, vence dia 5 (mês seguinte ao fechamento)
    expect(computeCardFirstStatementMonth('2026-12-10', 22, 5)).toBe('2027-01');
    expect(computeCardFirstStatementMonth('2026-12-22', 22, 5)).toBe('2027-02');
  });

  it('distribui parcelas nos meses seguintes com centavos exatos', () => {
    const txs = generateCardPurchaseTransactions({
      card,
      description: 'Compra Teste',
      category: 'Compras',
      totalAmountCents: 10000,
      purchaseDate: '2026-12-15',
      installments: 3,
    });
    expect(txs).toHaveLength(3);
    expect(txs.map((t) => t.competenceMonth)).toEqual(['2027-01', '2027-02', '2027-03']);
    expect(txs.map((t) => t.amountCents)).toEqual([3334, 3333, 3333]);
    expect(txs.map((t) => t.installmentNumber)).toEqual([1, 2, 3]);
  });

  it('não soma em dobro quando o modo é "Só total da fatura" (manual_total)', () => {
    const txs = generateCardPurchaseTransactions({
      card,
      description: 'Supermercado',
      category: 'Alimentação',
      totalAmountCents: 50000,
      purchaseDate: '2026-12-10',
      installments: 1,
    });
    const manualStmt: CardStatement = {
      id: 'card_1:2027-01',
      cardId: 'card_1',
      month: '2027-01',
      mode: 'manual_total',
      manualTotalCents: 120000,
      paid: false,
    };

    const summary = computeCardStatementSummary(card, '2027-01', manualStmt, txs, []);
    expect(summary.itemizedTotalCents).toBe(50000);
    expect(summary.effectiveTotalCents).toBe(120000);
    expect(summary.hasManualOverrideOnItems).toBe(true);
  });
});

describe('dashboard focado no PRÓXIMO mês', () => {
  it('separa saldo atual da conta/caixinhas e não soma dívida a receber na sobra principal', () => {
    const accounts: Account[] = [
      {
        id: 'acc_main',
        name: 'Conta',
        type: 'checking',
        balanceCents: 200000,
        color: '#fff',
        archived: false,
        createdAt: '2026-12-01',
      },
      {
        id: 'acc_box',
        name: 'Reserva',
        type: 'box',
        balanceCents: 1000000,
        color: '#fff',
        archived: false,
        createdAt: '2026-12-01',
      },
    ];
    const recurringRules: RecurringRule[] = [
      {
        id: 'r1',
        type: 'income',
        description: 'Salário',
        category: 'Salário',
        amountCents: 500000,
        dayOfMonth: 5,
        sourceType: 'account',
        sourceId: 'acc_main',
        startMonth: '2026-12',
        active: true,
        exceptions: {},
        createdAt: '2026-12-01',
      },
      {
        id: 'r2',
        type: 'expense',
        description: 'Aluguel',
        category: 'Moradia',
        amountCents: 150000,
        dayOfMonth: 10,
        sourceType: 'account',
        sourceId: 'acc_main',
        startMonth: '2026-12',
        active: true,
        exceptions: {},
        createdAt: '2026-12-01',
      },
    ];
    const debts: Debt[] = [
      {
        id: 'd1',
        debtorName: 'Amigo',
        originalAmountCents: 40000,
        date: '2026-12-01',
        paymentMethod: 'Pix',
        expectedDate: '2027-01-15',
        status: 'open',
        payments: [],
        createdAt: '2026-12-01',
      },
    ];
    const manualStmt: CardStatement = {
      id: 'card_1:2027-01',
      cardId: 'card_1',
      month: '2027-01',
      mode: 'manual_total',
      manualTotalCents: 100000,
      paid: false,
    };

    const overview = computeNextMonthOverview({
      accounts,
      cards: [card],
      cardStatements: [manualStmt],
      transactions: [],
      recurringRules,
      debts,
      todayIso: '2026-12-25',
    });

    expect(overview.month).toBe('2027-01');
    expect(overview.checkingBalanceCents).toBe(200000);
    expect(overview.boxesBalanceCents).toBe(1000000);
    expect(overview.expectedIncomeCents).toBe(500000);
    expect(overview.fixedBillsAccountCents).toBe(150000);
    expect(overview.totalCardInvoicesCents).toBe(100000);
    expect(overview.receivablesNextMonthCents).toBe(40000);
    // Sobra principal = 5000 - 1500 - 1000 = 2500 (sem incluir dívida não recebida)
    expect(overview.projectedLeftoverCents).toBe(250000);
    expect(overview.projectedLeftoverWithReceivablesCents).toBe(290000);
  });
});
