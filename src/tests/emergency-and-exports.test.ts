import { describe, expect, it } from 'vitest';
import {
  coerceValidWidgetConfig,
  computeWidgetDataset,
  getValidChartTypes,
  getValidGroupBys,
} from '../domain/chartWidgets';
import {
  computeEmergencyFundSummary,
  computeEssentialMonthlyBrlCents,
  computeFixedAndExtraEssentials,
  computeSalaryBase,
  createDefaultEmergencyFund,
  detectSalaryTag,
} from '../domain/emergencyFund';
import {
  buildBackupFilename,
  buildCsvFilename,
  buildThemeFilename,
} from '../domain/exportNames';
import {
  BACKUP_APP_ID,
  BACKUP_SCHEMA_VERSION,
  validateBackupPayload,
} from '../domain/backup';
import { computePortfolioComparison, createEmptyStrategy } from '../domain/investments';
import type { CurrencyConfig, RecurringRule, Transaction } from '../domain/types';
import { DEFAULT_SETTINGS } from '../db/database';

describe('Caixinha de Emergência (fora da estratégia)', () => {
  it('calcula progresso, quanto falta, meses cobertos e estimativa CDI em BRL', () => {
    const summary = computeEmergencyFundSummary(
      {
        currentAmountCents: 1200000, // R$ 12.000
        targetAmountCents: 2400000, // R$ 24.000
        currencyCode: 'BRL',
        yieldMode: 'cdi',
        yieldRatePercent: 100,
        cdiReferenceAnnualPercent: 10.5,
        storageLocation: 'Tesouro Selic',
        targetDate: '2027-12-25',
        updatedAt: '2026-12-25T00:00:00Z',
      },
      [],
      300000, // R$ 3.000/mês
      [],
      '2026-12-25',
    );

    expect(summary.isForeign).toBe(false);
    expect(summary.progressPercent).toBe(50);
    expect(summary.remainingNativeCents).toBe(1200000);
    expect(summary.monthsCovered).toBe(4);
    expect(summary.effectiveAnnualYieldPercent).toBe(10.5);
    expect(summary.estimatedMonthlyYieldNativeCents).toBeGreaterThan(0);
    expect(summary.monthsToGoal).toBe(12);
    expect(summary.monthlyNeededNativeCents).toBe(100000); // R$ 1.000/mês
  });

  it('converte para BRL e informa data da cotação quando em moeda estrangeira (EUR)', () => {
    const eur: CurrencyConfig = {
      code: 'EUR',
      name: 'Euro',
      symbol: '€',
      currentRateMicros: 62000, // R$ 6,20
      rateDate: '2026-12-24',
      rateSource: 'api',
      updatedAt: '2026-12-24T00:00:00Z',
    };
    const summary = computeEmergencyFundSummary(
      {
        currentAmountCents: 100000, // € 1.000
        targetAmountCents: 200000, // € 2.000
        currencyCode: 'EUR',
        yieldMode: 'annual',
        yieldRatePercent: 3.5,
        cdiReferenceAnnualPercent: 10.5,
        storageLocation: 'Conta Global',
        updatedAt: '2026-12-25T00:00:00Z',
      },
      [eur],
      310000, // R$ 3.100/mês
      [],
      '2026-12-25',
    );

    expect(summary.isForeign).toBe(true);
    expect(summary.currentBrlCents).toBe(620000); // R$ 6.200
    expect(summary.monthsCovered).toBe(2);
    expect(summary.rateDate).toBe('2026-12-24');
  });

  it('não entra no cálculo das porcentagens da estratégia de investimentos', () => {
    const strategy = createEmptyStrategy();
    strategy.buckets[0].targetPercent = 70;
    strategy.buckets[1].targetPercent = 20;
    strategy.buckets[2].targetPercent = 10;

    const comp = computePortfolioComparison(strategy, [
      {
        id: 'a1',
        bucketKey: 'conservative',
        name: 'CDB',
        assetType: 'CDB',
        valueCents: 100000,
        updatedAt: '2026-12-25',
      },
    ]);
    expect(comp.totalCents).toBe(100000);
  });

  it('calcula meta por categorias essenciais multiplicada por 3, 6, 12 e personalizado', () => {
    const categories = [
      { category: 'Moradia', amountCents: 150000, percent: 45 },
      { category: 'Alimentação', amountCents: 80000, percent: 24 },
      { category: 'Transporte', amountCents: 30000, percent: 9 },
      { category: 'Saúde', amountCents: 20000, percent: 6 },
      { category: 'Lazer', amountCents: 50000, percent: 16 },
    ];
    // Padrão: Moradia + Alimentação + Transporte + Saúde = R$ 2.800/mês (Lazer fora)
    const base = { ...createDefaultEmergencyFund(), essentialExpenseSource: 'categories' as const };
    expect(base.targetMonths).toBe(3);
    expect(computeEssentialMonthlyBrlCents(base, categories)).toBe(280000);

    const s3 = computeEmergencyFundSummary({ ...base, targetMonths: 3 }, [], 330000, categories, '2026-12-25');
    expect(s3.targetBrlCents).toBe(840000); // 2800 * 3

    const s6 = computeEmergencyFundSummary({ ...base, targetMonths: 6 }, [], 330000, categories, '2026-12-25');
    expect(s6.targetBrlCents).toBe(1680000); // 2800 * 6

    const s12 = computeEmergencyFundSummary({ ...base, targetMonths: 12 }, [], 330000, categories, '2026-12-25');
    expect(s12.targetBrlCents).toBe(3360000); // 2800 * 12

    const s5 = computeEmergencyFundSummary({ ...base, targetMonths: 5 }, [], 330000, categories, '2026-12-25');
    expect(s5.targetBrlCents).toBe(1400000); // 2800 * 5

    // Alternando categorias (incluindo Lazer e removendo Transporte)
    const customCats = computeEmergencyFundSummary(
      { ...base, essentialCategories: ['Moradia', 'Alimentação', 'Saúde', 'Lazer'], targetMonths: 3 },
      [],
      330000,
      categories,
      '2026-12-25',
    );
    expect(customCats.essentialMonthlyBrlCents).toBe(300000); // 1500+800+200+500
    expect(customCats.targetBrlCents).toBe(900000);
  });

  it('calcula meta no modo manual (R$ 2.500 x 5 = R$ 12.500) e converte para EUR', () => {
    const manualFund = {
      ...createDefaultEmergencyFund(),
      currentAmountCents: 500000, // R$ 5.000
      targetMonths: 5,
      essentialExpenseSource: 'manual' as const,
      manualMonthlyEssentialCents: 250000, // R$ 2.500
    };
    const brlSummary = computeEmergencyFundSummary(manualFund, [], 400000, [], '2026-12-25');
    expect(brlSummary.essentialMonthlyBrlCents).toBe(250000);
    expect(brlSummary.targetBrlCents).toBe(1250000);
    expect(brlSummary.targetNativeCents).toBe(1250000);
    expect(brlSummary.remainingNativeCents).toBe(750000);
    expect(brlSummary.progressPercent).toBe(40);
    expect(brlSummary.monthsCovered).toBe(2);

    const eur: CurrencyConfig = {
      code: 'EUR',
      name: 'Euro',
      symbol: '€',
      currentRateMicros: 50000, // R$ 5,00
      rateDate: '2026-12-25',
      rateSource: 'manual',
      updatedAt: '2026-12-25T00:00:00Z',
    };
    const eurSummary = computeEmergencyFundSummary(
      { ...manualFund, currencyCode: 'EUR', currentAmountCents: 100000 }, // € 1.000 = R$ 5.000
      [eur],
      400000,
      [],
      '2026-12-25',
    );
    expect(eurSummary.targetBrlCents).toBe(1250000); // R$ 12.500
    expect(eurSummary.targetNativeCents).toBe(250000); // € 2.500
    expect(eurSummary.remainingNativeCents).toBe(150000); // € 1.500
    expect(eurSummary.progressPercent).toBe(40);
    expect(eurSummary.monthsCovered).toBe(2);
  });

  it('preserva campos da meta de emergência ao exportar e importar backup', () => {
    const emergencyFund = {
      ...createDefaultEmergencyFund(),
      currentAmountCents: 500000,
      targetAmountCents: 1250000,
      targetMonths: 5,
      essentialExpenseSource: 'manual' as const,
      essentialCategories: ['Moradia', 'Saúde'],
      manualMonthlyEssentialCents: 250000,
      storageLocation: 'Tesouro Selic',
    };
    const backupObject = {
      app: BACKUP_APP_ID,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      appVersion: '1.2.0',
      exportedAt: '2026-12-25T12:00:00Z',
      data: {
        settings: { ...DEFAULT_SETTINGS, emergencyFund },
        accounts: [],
        cards: [],
        cardStatements: [],
        transactions: [],
        recurringRules: [],
        debts: [],
        investmentStrategy: createEmptyStrategy(),
        investmentAssets: [],
        dividends: [],
        currencies: [],
        currencyPurchases: [],
        travelGoals: [],
      },
    };
    const jsonRoundTrip = JSON.parse(JSON.stringify(backupObject));
    const result = validateBackupPayload(jsonRoundTrip);
    expect(result.ok).toBe(true);
    expect(result.file?.data.settings.emergencyFund?.targetMonths).toBe(5);
    expect(result.file?.data.settings.emergencyFund?.essentialExpenseSource).toBe('manual');
    expect(result.file?.data.settings.emergencyFund?.essentialCategories).toEqual(['Moradia', 'Saúde']);
    expect(result.file?.data.settings.emergencyFund?.manualMonthlyEssentialCents).toBe(250000);

    // Backup antigo (v1) sem os novos campos deve migrar com padrões (3 meses, categories)
    const legacyResult = validateBackupPayload({
      ...backupObject,
      schemaVersion: 1,
      data: {
        ...backupObject.data,
        settings: {
          ...DEFAULT_SETTINGS,
          emergencyFund: {
            currentAmountCents: 100000,
            targetAmountCents: 900000,
            currencyCode: 'BRL',
            yieldMode: 'cdi',
            yieldRatePercent: 100,
            cdiReferenceAnnualPercent: 10.5,
            storageLocation: 'CDB',
            updatedAt: '2026-12-01T00:00:00Z',
          },
        },
      },
    });
    expect(legacyResult.ok).toBe(true);
    expect(legacyResult.file?.data.settings.emergencyFund?.targetMonths).toBe(3);
    expect(legacyResult.file?.data.settings.emergencyFund?.essentialExpenseSource).toBe('fixed_and_extras');
    expect(legacyResult.file?.data.settings.emergencyFund?.suggestedSurplusPercent).toBe(50);
    expect(legacyResult.file?.data.settings.emergencyFund?.essentialCategories).toEqual([
      'Moradia',
      'Alimentação',
      'Transporte',
      'Saúde',
    ]);
  });

  it('calcula salário base pela média sem 13º/férias com ajuste, fixas sem duplicar, sobra, aporte e prazo', () => {
    const txs: Transaction[] = [
      {
        id: 's1',
        type: 'income',
        description: 'Salário Outubro',
        category: 'Salário',
        amountCents: 400000,
        date: '2026-10-05',
        competenceMonth: '2026-10',
        sourceType: 'account',
        sourceId: 'acc_main',
        paid: true,
        salaryTag: 'regular',
        createdAt: '2026-10-05',
      },
      {
        id: 's2',
        type: 'income',
        description: 'Salário Novembro',
        category: 'Salário',
        amountCents: 500000,
        date: '2026-11-05',
        competenceMonth: '2026-11',
        sourceType: 'account',
        sourceId: 'acc_main',
        paid: true,
        createdAt: '2026-11-05',
      },
      {
        id: 's3',
        type: 'income',
        description: 'Salário Dezembro',
        category: 'Salário',
        amountCents: 600000,
        date: '2026-12-05',
        competenceMonth: '2026-12',
        sourceType: 'account',
        sourceId: 'acc_main',
        paid: true,
        createdAt: '2026-12-05',
      },
      {
        id: 's13',
        type: 'income',
        description: 'Parcela 13º',
        category: 'Salário',
        amountCents: 500000,
        date: '2026-12-15',
        competenceMonth: '2026-12',
        sourceType: 'account',
        sourceId: 'acc_main',
        paid: true,
        salaryTag: 'thirteenth',
        createdAt: '2026-12-15',
      },
      {
        id: 'sfer',
        type: 'income',
        description: 'Férias 2026',
        category: 'Salário',
        amountCents: 650000,
        date: '2026-12-20',
        competenceMonth: '2026-12',
        sourceType: 'account',
        sourceId: 'acc_main',
        paid: true,
        createdAt: '2026-12-20',
      },
    ];

    expect(detectSalaryTag(txs[3])).toBe('thirteenth');
    expect(detectSalaryTag(txs[4])).toBe('vacation');

    const rules: RecurringRule[] = [
      {
        id: 'r_aluguel',
        type: 'expense',
        description: 'Aluguel',
        category: 'Moradia',
        amountCents: 150000,
        dayOfMonth: 5,
        sourceType: 'account',
        sourceId: 'acc_main',
        startMonth: '2026-01',
        active: true,
        exceptions: {},
        createdAt: '',
      },
      {
        id: 'r_internet',
        type: 'expense',
        description: 'Internet',
        category: 'Assinaturas',
        amountCents: 10000,
        dayOfMonth: 10,
        sourceType: 'account',
        sourceId: 'acc_main',
        startMonth: '2026-01',
        active: true,
        exceptions: {},
        createdAt: '',
      },
      {
        id: 'r_inativa',
        type: 'expense',
        description: 'Academia Antiga',
        category: 'Saúde',
        amountCents: 12000,
        dayOfMonth: 15,
        sourceType: 'account',
        sourceId: 'acc_main',
        startMonth: '2026-01',
        active: false,
        exceptions: {},
        createdAt: '',
      },
    ];

    const fund = {
      ...createDefaultEmergencyFund(),
      currentAmountCents: 300000, // R$ 3.000
      targetMonths: 6,
      essentialExpenseSource: 'fixed_and_extras' as const,
      salaryAdjustmentCents: 50000, // +R$ 500 -> R$ 5.500
      excludedFixedRuleIds: ['r_internet'],
      extraEssentialItems: [
        { id: 'e1', name: 'Mercado', amountCents: 80000 },
        { id: 'e2', name: 'Farmácia', amountCents: 20000 },
      ],
      suggestedSurplusPercent: 50,
    };

    const salary = computeSalaryBase(txs, rules, fund);
    expect(salary.source).toBe('transactions');
    expect(salary.monthsCount).toBe(3);
    expect(salary.averageMonthlyCents).toBe(500000);
    expect(salary.specialItems).toHaveLength(2);
    expect(salary.effectiveMonthlySalaryCents).toBe(550000);

    // Ajuste negativo também funciona
    expect(
      computeSalaryBase(txs, rules, { salaryAdjustmentCents: -20000, excludedSalaryTxIds: [] })
        .effectiveMonthlySalaryCents,
    ).toBe(480000);

    const breakdown = computeFixedAndExtraEssentials(fund, [...rules, rules[0]]); // duplicata ignorada
    expect(breakdown.fixedItems).toHaveLength(2);
    expect(breakdown.fixedTotalCents).toBe(150000);
    expect(breakdown.extraTotalCents).toBe(100000);
    expect(breakdown.totalCents).toBe(250000);

    const summary = computeEmergencyFundSummary(fund, [], 0, [], '2026-12-25', {
      transactions: txs,
      recurringRules: rules,
    });
    expect(summary.essentialMonthlyBrlCents).toBe(250000); // R$ 2.500/mês
    expect(summary.targetBrlCents).toBe(1500000); // R$ 15.000 (2.500 x 6)
    expect(summary.remainingBrlCents).toBe(1200000); // R$ 12.000
    expect(summary.monthlySurplusBrlCents).toBe(300000); // 5.500 - 2.500
    expect(summary.suggestedMonthlyContributionBrlCents).toBe(150000); // 50% da sobra
    expect(summary.estimatedMonthsToComplete).toBe(8); // 12.000 / 1.500
    expect(summary.estimatedCompletionMonth).toBe('2027-08');
  });

  it('sinaliza needsExpensesSetup sem gastos essenciais, ignora salário na meta e calcula prazo pelo aporte planejado', () => {
    const emptyFund = createDefaultEmergencyFund();
    const emptySummary = computeEmergencyFundSummary(emptyFund, [], 0, [], '2026-12-25');
    expect(emptySummary.needsExpensesSetup).toBe(true);
    expect(emptySummary.plannedMonthsToComplete).toBeNull();
    expect(emptySummary.plannedCompletionMonth).toBeNull();

    // Mesmo com salário cadastrado, a meta depende só dos gastos essenciais × meses
    const salaryOnlyTx: Transaction[] = [
      {
        id: 'sal1',
        type: 'income',
        description: 'Salário Mensal',
        category: 'Salário',
        amountCents: 1000000, // R$ 10.000
        date: '2026-12-05',
        competenceMonth: '2026-12',
        sourceType: 'account',
        sourceId: 'acc_main',
        paid: true,
        createdAt: '2026-12-05',
      },
    ];
    const withSalaryNoExpenses = computeEmergencyFundSummary(
      emptyFund,
      [],
      0,
      [],
      '2026-12-25',
      { transactions: salaryOnlyTx, recurringRules: [] },
    );
    expect(withSalaryNoExpenses.needsExpensesSetup).toBe(true);
    expect(withSalaryNoExpenses.targetBrlCents).toBe(0);

    // R$ 2.000 × 6 = R$ 12.000; guardado R$ 3.000; falta R$ 9.000; aporte R$ 1.500/mês => 6 meses
    const rules: RecurringRule[] = [
      {
        id: 'r1',
        type: 'expense',
        description: 'Aluguel',
        category: 'Moradia',
        amountCents: 150000,
        dayOfMonth: 5,
        sourceType: 'account',
        sourceId: 'acc_main',
        startMonth: '2026-01',
        active: true,
        exceptions: {},
        createdAt: '',
      },
    ];
    const plannedFund = {
      ...createDefaultEmergencyFund(),
      currentAmountCents: 300000,
      targetMonths: 6,
      essentialExpenseSource: 'fixed_and_extras' as const,
      extraEssentialItems: [{ id: 'e1', name: 'Mercado', amountCents: 50000 }],
      monthlyContributionCents: 150000,
    };
    const plannedSummary = computeEmergencyFundSummary(
      plannedFund,
      [],
      0,
      [],
      '2026-12-25',
      { transactions: salaryOnlyTx, recurringRules: rules },
    );
    expect(plannedSummary.needsExpensesSetup).toBe(false);
    expect(plannedSummary.targetBrlCents).toBe(1200000); // não muda com salário de 10k
    expect(plannedSummary.remainingBrlCents).toBe(900000);
    expect(plannedSummary.progressPercent).toBe(25);
    expect(plannedSummary.plannedMonthlyContributionBrlCents).toBe(150000);
    expect(plannedSummary.plannedMonthsToComplete).toBe(6);
    expect(plannedSummary.plannedCompletionMonth).toBe('2027-06');

    // Persistência no backup (e migração de backup antigo para 0)
    const roundTrip = validateBackupPayload({
      app: BACKUP_APP_ID,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      appVersion: '1.2.0',
      exportedAt: '2026-12-25T12:00:00Z',
      data: {
        settings: { ...DEFAULT_SETTINGS, emergencyFund: plannedFund },
        accounts: [],
        cards: [],
        cardStatements: [],
        transactions: [],
        recurringRules: [],
        debts: [],
        investmentStrategy: createEmptyStrategy(),
        investmentAssets: [],
        dividends: [],
        currencies: [],
        currencyPurchases: [],
        travelGoals: [],
      },
    });
    expect(roundTrip.ok).toBe(true);
    expect(roundTrip.file?.data.settings.emergencyFund?.monthlyContributionCents).toBe(150000);
  });
});

describe('padronização dos nomes de arquivos exportados', () => {
  it('gera nomes com data/hora locais, versão X.Y e slug de tema', () => {
    const fakeDate = new Date(2026, 11, 25, 17, 5); // 25/12/2026 17:05 local
    expect(buildBackupFilename('1.2.0', fakeDate)).toBe('financas-backup_2026-12-25_17h05_v1.2.json');
    expect(buildCsvFilename(fakeDate)).toBe('financas-dados_2026-12-25_17h05.csv');
    expect(buildThemeFilename('Noite Esmeralda')).toBe('financas-tema_noite-esmeralda.json');
  });
});

describe('regras do Painel de Gráficos (combinações válidas)', () => {
  it('oferece apenas agrupamentos e tipos de gráfico que fazem sentido', () => {
    expect(getValidGroupBys('cashflow')).toEqual(['month']);
    expect(getValidGroupBys('investments')).toEqual(['bucket', 'month']);
    expect(getValidChartTypes('expenses', 'category')).toEqual(['bar', 'donut', 'kpi']);
    expect(getValidChartTypes('expenses', 'month')).toEqual(['bar', 'line', 'area', 'kpi']);

    // Corrige combinação inválida automaticamente
    const coerced = coerceValidWidgetConfig({
      id: 'w1',
      metric: 'cashflow',
      groupBy: 'category', // inválido para cashflow
      period: 'all_future', // inválido para cashflow
      chartType: 'donut', // inválido para mês
      size: 'half',
    });
    expect(coerced.groupBy).toBe('month');
    expect(coerced.chartType).toBe('bar');
    expect(coerced.period).toBe('global');
  });

  it('calcula widget de cashflow mostrando diferença negativa quando gasto > ganho', () => {
    const ds = computeWidgetDataset(
      {
        id: 'w_cf',
        metric: 'cashflow',
        groupBy: 'month',
        period: 'global',
        chartType: 'bar',
        size: 'full',
      },
      {
        accounts: [{ id: 'acc_main', name: 'Conta', type: 'checking', balanceCents: 0, color: '#fff', archived: false, createdAt: '' }],
        cards: [],
        cardStatements: [],
        transactions: [],
        recurringRules: [
          {
            id: 'r1',
            type: 'expense',
            description: 'Passagem',
            category: 'Transporte',
            amountCents: 30000,
            dayOfMonth: 5,
            sourceType: 'account',
            sourceId: 'acc_main',
            startMonth: '2027-01',
            active: true,
            exceptions: {},
            createdAt: '',
          },
        ],
        assets: [],
        strategy: createEmptyStrategy(),
        dividends: [],
        selectedMonth: '2027-01',
        globalPreset: 'selected',
        todayIso: '2026-12-25',
      },
    );
    const jan = ds.cashflowRows.find((r) => r.month === '2027-01');
    expect(jan?.expenseCents).toBe(30000);
    expect(jan?.netCents).toBe(-30000);
  });
});
