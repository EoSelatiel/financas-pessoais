import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  saveChartsLayout,
  saveRecurringRule,
  setRecurringMonthOverride,
  skipRecurringMonth,
  unskipRecurringMonth,
} from '../db/actions';
import { DEFAULT_CHARTS_LAYOUT } from '../domain/chartWidgets';
import { ensureInitialData, FinancasDB } from '../db/database';
import { generateCardPurchaseTransactions } from '../domain/cards';
import { computeChartsOverview, UNDETAILED_INVOICE_LABEL } from '../domain/charts';
import { computeNextMonthOverview } from '../domain/dashboard';
import { expandRecurringForMonth } from '../domain/recurring';
import type { CardStatement, CreditCard } from '../domain/types';

describe('despesas fixas (caso Passagem, R$ 300) e tela Gráficos', () => {
  let testDb: FinancasDB;

  beforeEach(async () => {
    testDb = new FinancasDB(`charts_db_${Math.random().toString(36).slice(2)}`);
    await testDb.open();
    await ensureInitialData(testDb);
  });

  it('cria "Passagem, R$ 300", reflete no Início e em todos os gráficos aplicáveis', async () => {
    const id = await saveRecurringRule(
      {
        type: 'expense',
        description: 'Passagem',
        category: 'Transporte',
        amountCents: 30000, // R$ 300,00
        dayOfMonth: 5,
        paymentMethod: 'Pix',
        sourceType: 'account',
        sourceId: 'acc_main',
        startMonth: '2026-12',
        active: true,
      },
      testDb,
    );

    const rules = await testDb.recurringRules.toArray();
    const accounts = await testDb.accounts.toArray();

    // Aparece em Dez/2026 e Jan/2027
    const janOcc = expandRecurringForMonth(rules, [], '2027-01');
    expect(janOcc).toHaveLength(1);
    expect(janOcc[0].description).toBe('Passagem');
    expect(janOcc[0].amountCents).toBe(30000);

    // Aparece no Início (próximo mês a partir de 2026-12-25 = 2027-01)
    const home = computeNextMonthOverview({
      accounts,
      cards: [],
      cardStatements: [],
      transactions: [],
      recurringRules: rules,
      debts: [],
      todayIso: '2026-12-25',
    });
    expect(home.fixedBillsAccountCents).toBe(30000);
    expect(home.categorySpending[0].category).toBe('Transporte');
    expect(home.categorySpending[0].amountCents).toBe(30000);

    // Aparece em Gráficos (categorias, mensal e fatia Fixas)
    const charts = computeChartsOverview({
      cards: [],
      cardStatements: [],
      transactions: [],
      recurringRules: rules,
      selectedMonth: '2027-01',
    });
    expect(charts.typeBreakdown.fixedCents).toBe(30000);
    expect(charts.categorySpending[0].category).toBe('Transporte');

    // Altera valor SOMENTE em Jan/2027 (Fev/2027 continua R$ 300,00)
    await setRecurringMonthOverride(id, '2027-01', 35000, testDb);
    const rulesAfterOverride = await testDb.recurringRules.toArray();
    expect(expandRecurringForMonth(rulesAfterOverride, [], '2027-01')[0].amountCents).toBe(35000);
    expect(expandRecurringForMonth(rulesAfterOverride, [], '2027-02')[0].amountCents).toBe(30000);

    // Pula somente Jan/2027 (Fev/2027 continua ativo)
    await skipRecurringMonth(id, '2027-01', testDb);
    const rulesAfterSkip = await testDb.recurringRules.toArray();
    expect(expandRecurringForMonth(rulesAfterSkip, [], '2027-01')).toHaveLength(0);
    expect(expandRecurringForMonth(rulesAfterSkip, [], '2027-02')).toHaveLength(1);

    // Reativa Jan/2027
    await unskipRecurringMonth(id, '2027-01', testDb);
    const rulesAfterUnskip = await testDb.recurringRules.toArray();
    expect(expandRecurringForMonth(rulesAfterUnskip, [], '2027-01')).toHaveLength(1);
  });

  it('exibe fatura manual como "Fatura não detalhada" sem somar em dobro e lista parcelas futuras', () => {
    const card: CreditCard = {
      id: 'card_1',
      name: 'Cartão',
      closingDay: 22,
      dueDay: 5,
      payRule: 'first_business_day',
      archived: false,
      createdAt: '2026-12-01',
    };
    const instTxs = generateCardPurchaseTransactions({
      card,
      description: 'Notebook',
      category: 'Compras',
      totalAmountCents: 300000,
      purchaseDate: '2026-12-10',
      installments: 3,
    });
    const manualStmt: CardStatement = {
      id: 'card_1:2027-01',
      cardId: 'card_1',
      month: '2027-01',
      mode: 'manual_total',
      manualTotalCents: 150000,
      paid: false,
    };

    const charts = computeChartsOverview({
      cards: [card],
      cardStatements: [manualStmt],
      transactions: instTxs,
      recurringRules: [],
      selectedMonth: '2027-01',
    });

    // Não soma os R$ 1.000 da parcela com os R$ 1.500 da fatura manual
    expect(charts.totalExpenseCents).toBe(150000);
    expect(charts.categorySpending[0].category).toBe(UNDETAILED_INVOICE_LABEL);
    expect(charts.typeBreakdown.undetailedInvoiceCents).toBe(150000);
    // Ainda lista o plano de parcelas futuras
    expect(charts.upcomingInstallments.plans).toHaveLength(1);
    expect(charts.upcomingInstallments.totalRemainingCents).toBe(300000);
  });

  it('persiste o redimensionamento do card "Fixas × Parcelas × Avulsos" no Dexie', async () => {
    const resized = DEFAULT_CHARTS_LAYOUT.map((w) =>
      w.id === 'w_exp_type' ? { ...w, size: 'full' as const } : w,
    );
    await saveChartsLayout(resized, testDb);
    const saved = await testDb.settings.get('app');
    const card = saved?.chartsLayout?.find((w) => w.id === 'w_exp_type');
    expect(card?.size).toBe('full');
  });
});
