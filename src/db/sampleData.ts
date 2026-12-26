import { addMonths, getTodayIso, getYearMonth } from '../domain/money';
import { db, DEFAULT_SETTINGS, ensureInitialData, type FinancasDB } from './database';

/**
 * Carrega dados 100% fictícios apenas quando o usuário solicitar explicitamente para testar o app.
 * Nunca são incluídos como padrão no primeiro uso.
 */
export async function loadFictionalDemoData(targetDb: FinancasDB = db): Promise<void> {
  const today = getTodayIso();
  const thisMonth = getYearMonth(today);
  const nextMonth = addMonths(thisMonth, 1);
  const prevMonth = addMonths(thisMonth, -1);
  const now = new Date().toISOString();

  await targetDb.transaction(
    'rw',
    [
      targetDb.settings,
      targetDb.accounts,
      targetDb.cards,
      targetDb.cardStatements,
      targetDb.transactions,
      targetDb.recurringRules,
      targetDb.debts,
      targetDb.investmentStrategy,
      targetDb.investmentAssets,
      targetDb.dividends,
      targetDb.currencies,
      targetDb.currencyPurchases,
      targetDb.travelGoals,
    ],
    async () => {
      await Promise.all([
        targetDb.accounts.clear(),
        targetDb.cards.clear(),
        targetDb.cardStatements.clear(),
        targetDb.transactions.clear(),
        targetDb.recurringRules.clear(),
        targetDb.debts.clear(),
        targetDb.investmentAssets.clear(),
        targetDb.dividends.clear(),
        targetDb.currencies.clear(),
        targetDb.currencyPurchases.clear(),
        targetDb.travelGoals.clear(),
      ]);

      await targetDb.settings.put({
        ...DEFAULT_SETTINGS,
        lastBackupAt: now,
        onboardingCompleted: true,
      });

      await targetDb.accounts.bulkPut([
        {
          id: 'acc_main',
          name: 'Conta Principal',
          type: 'checking',
          balanceCents: 425000,
          color: '#D5EBC8',
          archived: false,
          createdAt: now,
        },
        {
          id: 'acc_box_emergencia',
          name: 'Reserva de Emergência',
          type: 'box',
          balanceCents: 1850000,
          goalCents: 3000000,
          color: '#F3F0B5',
          archived: false,
          createdAt: now,
        },
        {
          id: 'acc_box_lazer',
          name: 'Caixinha Fim de Ano',
          type: 'box',
          balanceCents: 240000,
          goalCents: 400000,
          color: '#D9CEF5',
          archived: false,
          createdAt: now,
        },
      ]);

      await targetDb.cards.put({
        id: 'card_demo_1',
        name: 'Cartão Exemplo',
        closingDay: 22,
        dueDay: 5,
        payRule: 'first_business_day',
        limitCents: 800000,
        defaultAccountId: 'acc_main',
        archived: false,
        createdAt: now,
      });

      await targetDb.recurringRules.bulkPut([
        {
          id: 'rec_salario',
          type: 'income',
          description: 'Salário (Exemplo)',
          category: 'Salário',
          amountCents: 720000,
          dayOfMonth: 5,
          sourceType: 'account',
          sourceId: 'acc_main',
          startMonth: prevMonth,
          active: true,
          exceptions: {},
          createdAt: now,
        },
        {
          id: 'rec_aluguel',
          type: 'expense',
          description: 'Aluguel + Condomínio',
          category: 'Moradia',
          amountCents: 195000,
          dayOfMonth: 10,
          sourceType: 'account',
          sourceId: 'acc_main',
          startMonth: prevMonth,
          active: true,
          exceptions: {},
          createdAt: now,
        },
        {
          id: 'rec_internet',
          type: 'expense',
          description: 'Internet Fibra',
          category: 'Assinaturas',
          amountCents: 12990,
          dayOfMonth: 15,
          sourceType: 'account',
          sourceId: 'acc_main',
          startMonth: prevMonth,
          active: true,
          exceptions: {},
          createdAt: now,
        },
      ]);

      await targetDb.transactions.bulkPut([
        {
          id: 'tx_demo_card_1',
          type: 'expense',
          description: 'Supermercado do mês',
          category: 'Alimentação',
          amountCents: 84500,
          date: `${thisMonth}-18`,
          competenceMonth: nextMonth,
          sourceType: 'card',
          sourceId: 'card_demo_1',
          paid: false,
          createdAt: now,
        },
        {
          id: 'tx_demo_card_2',
          type: 'expense',
          description: 'Fone Bluetooth',
          category: 'Compras',
          amountCents: 20000,
          date: `${thisMonth}-12`,
          competenceMonth: nextMonth,
          sourceType: 'card',
          sourceId: 'card_demo_1',
          paid: false,
          installmentGroupId: 'inst_demo',
          installmentNumber: 1,
          installmentTotal: 3,
          createdAt: now,
        },
        {
          id: 'tx_demo_card_3',
          type: 'expense',
          description: 'Fone Bluetooth',
          category: 'Compras',
          amountCents: 20000,
          date: `${thisMonth}-12`,
          competenceMonth: addMonths(nextMonth, 1),
          sourceType: 'card',
          sourceId: 'card_demo_1',
          paid: false,
          installmentGroupId: 'inst_demo',
          installmentNumber: 2,
          installmentTotal: 3,
          createdAt: now,
        },
        {
          id: 'tx_demo_card_4',
          type: 'expense',
          description: 'Fone Bluetooth',
          category: 'Compras',
          amountCents: 20000,
          date: `${thisMonth}-12`,
          competenceMonth: addMonths(nextMonth, 2),
          sourceType: 'card',
          sourceId: 'card_demo_1',
          paid: false,
          installmentGroupId: 'inst_demo',
          installmentNumber: 3,
          installmentTotal: 3,
          createdAt: now,
        },
        {
          id: 'tx_demo_card_5',
          type: 'expense',
          description: 'Combustível / Uber',
          category: 'Transporte',
          amountCents: 42000,
          date: `${thisMonth}-19`,
          competenceMonth: nextMonth,
          sourceType: 'card',
          sourceId: 'card_demo_1',
          paid: false,
          createdAt: now,
        },
        {
          id: 'tx_demo_card_6',
          type: 'expense',
          description: 'Cinema e jantar',
          category: 'Lazer',
          amountCents: 26000,
          date: `${thisMonth}-20`,
          competenceMonth: nextMonth,
          sourceType: 'card',
          sourceId: 'card_demo_1',
          paid: false,
          createdAt: now,
        },
      ]);

      await targetDb.debts.bulkPut([
        {
          id: 'debt_demo_1',
          debtorName: 'Carlos (Exemplo)',
          originalAmountCents: 60000,
          date: `${prevMonth}-14`,
          paymentMethod: 'Pix',
          expectedDate: `${nextMonth}-10`,
          status: 'partial',
          notes: 'Viagem em grupo',
          payments: [
            {
              id: 'dp_demo_1',
              date: `${thisMonth}-05`,
              amountCents: 25000,
              method: 'Pix',
              accountId: 'acc_main',
            },
          ],
          createdAt: now,
        },
        {
          id: 'debt_demo_2',
          debtorName: 'Ana (Exemplo)',
          originalAmountCents: 18000,
          date: `${prevMonth}-03`,
          paymentMethod: 'Pix',
          expectedDate: `${prevMonth}-28`,
          status: 'open',
          notes: 'Ingresso show',
          payments: [],
          createdAt: now,
        },
      ]);

      // Mantém a estratégia em branco para que o usuário defina suas próprias porcentagens
      await targetDb.investmentStrategy.put({
        id: 'strategy',
        buckets: [
          { key: 'conservative', name: 'Conservador', description: '', targetPercent: null },
          { key: 'moderate', name: 'Médio', description: '', targetPercent: null },
          { key: 'risk', name: 'Risco', description: '', targetPercent: null },
        ],
        updatedAt: now,
      });

      await targetDb.investmentAssets.bulkPut([
        {
          id: 'ast_demo_1',
          bucketKey: 'conservative',
          name: 'Tesouro Selic',
          assetType: 'Tesouro Direto',
          valueCents: 1500000,
          updatedAt: now,
        },
        {
          id: 'ast_demo_2',
          bucketKey: 'moderate',
          name: 'FII Índice (Exemplo)',
          assetType: 'FII',
          valueCents: 450000,
          updatedAt: now,
        },
        {
          id: 'ast_demo_3',
          bucketKey: 'risk',
          name: 'ETF Global / Cripto',
          assetType: 'ETF',
          valueCents: 350000,
          updatedAt: now,
        },
      ]);

      await targetDb.dividends.bulkPut([
        {
          id: 'div_demo_1',
          assetId: 'ast_demo_2',
          assetName: 'FII Índice (Exemplo)',
          date: `${addMonths(thisMonth, -2)}-15`,
          month: addMonths(thisMonth, -2),
          amountCents: 4200,
        },
        {
          id: 'div_demo_2',
          assetId: 'ast_demo_2',
          assetName: 'FII Índice (Exemplo)',
          date: `${prevMonth}-15`,
          month: prevMonth,
          amountCents: 4650,
        },
        {
          id: 'div_demo_3',
          assetId: 'ast_demo_2',
          assetName: 'FII Índice (Exemplo)',
          date: `${thisMonth}-15`,
          month: thisMonth,
          amountCents: 4900,
        },
      ]);

      await targetDb.currencies.put({
        code: 'EUR',
        name: 'Euro',
        symbol: '€',
        currentRateMicros: 61500,
        rateDate: today,
        rateSource: 'manual',
        updatedAt: now,
      });

      await targetDb.currencyPurchases.bulkPut([
        {
          id: 'fxp_demo_1',
          currencyCode: 'EUR',
          date: `${addMonths(thisMonth, -2)}-10`,
          foreignCents: 50000,
          rateMicros: 59800,
          iofCents: 3289,
          spreadCents: 4500,
          totalCostBrlCents: 306789,
          storageLocation: 'Conta Global (Exemplo)',
        },
        {
          id: 'fxp_demo_2',
          currencyCode: 'EUR',
          date: `${thisMonth}-04`,
          foreignCents: 40000,
          rateMicros: 61200,
          iofCents: 2693,
          spreadCents: 3200,
          totalCostBrlCents: 250693,
          storageLocation: 'Espécie',
        },
      ]);

      await targetDb.travelGoals.put({
        id: 'goal_demo_eur',
        currencyCode: 'EUR',
        name: 'Viagem Europa (Exemplo)',
        targetForeignCents: 250000,
        targetDate: `${addMonths(thisMonth, 10)}-15`,
        notes: 'Meta fictícia para visualização',
      });
    },
  );
}

export async function clearAllData(targetDb: FinancasDB = db): Promise<void> {
  await targetDb.transaction(
    'rw',
    [
      targetDb.settings,
      targetDb.accounts,
      targetDb.cards,
      targetDb.cardStatements,
      targetDb.transactions,
      targetDb.recurringRules,
      targetDb.debts,
      targetDb.investmentStrategy,
      targetDb.investmentAssets,
      targetDb.dividends,
      targetDb.currencies,
      targetDb.currencyPurchases,
      targetDb.travelGoals,
      targetDb.backupSnapshots,
    ],
    async () => {
      await Promise.all([
        targetDb.settings.clear(),
        targetDb.accounts.clear(),
        targetDb.cards.clear(),
        targetDb.cardStatements.clear(),
        targetDb.transactions.clear(),
        targetDb.recurringRules.clear(),
        targetDb.debts.clear(),
        targetDb.investmentStrategy.clear(),
        targetDb.investmentAssets.clear(),
        targetDb.dividends.clear(),
        targetDb.currencies.clear(),
        targetDb.currencyPurchases.clear(),
        targetDb.travelGoals.clear(),
        targetDb.backupSnapshots.clear(),
      ]);
    },
  );
  await ensureInitialData(targetDb);
  await targetDb.settings.update('app', { onboardingCompleted: false });
}
