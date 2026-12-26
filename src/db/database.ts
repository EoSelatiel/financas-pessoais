import Dexie, { type Table } from 'dexie';
import { DEFAULT_CHARTS_LAYOUT } from '../domain/chartWidgets';
import { createDefaultEmergencyFund } from '../domain/emergencyFund';
import { createEmptyStrategy } from '../domain/investments';
import { DEFAULT_THEME } from '../domain/theme';
import type {
  Account,
  AppSettings,
  BackupSnapshot,
  CardStatement,
  CreditCard,
  CurrencyConfig,
  CurrencyPurchase,
  Debt,
  DividendRecord,
  HelpTooltipSettings,
  InvestmentAsset,
  InvestmentStrategy,
  RecurringRule,
  Transaction,
  TravelGoal,
} from '../domain/types';

export const DEFAULT_HELP_TOOLTIP_SETTINGS: HelpTooltipSettings = {
  enabled: true,
  lockDelayMs: 1500,
};

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'app',
  schemaVersion: 2,
  lastBackupAt: null,
  backupReminderDays: 30,
  includeTravelInStrategy: false,
  travelStrategyBucket: 'conservative',
  investorProfileResult: null,
  investorProfileAnswers: {},
  theme: DEFAULT_THEME,
  chartsLayout: DEFAULT_CHARTS_LAYOUT,
  emergencyFund: createDefaultEmergencyFund(),
  helpTooltips: DEFAULT_HELP_TOOLTIP_SETTINGS,
};

export const INITIAL_EUR_CURRENCY: CurrencyConfig = {
  code: 'EUR',
  name: 'Euro',
  symbol: '€',
  currentRateMicros: 0,
  rateDate: null,
  rateSource: 'manual',
  updatedAt: new Date().toISOString(),
};

export class FinancasDB extends Dexie {
  settings!: Table<AppSettings, string>;
  accounts!: Table<Account, string>;
  cards!: Table<CreditCard, string>;
  cardStatements!: Table<CardStatement, string>;
  transactions!: Table<Transaction, string>;
  recurringRules!: Table<RecurringRule, string>;
  debts!: Table<Debt, string>;
  investmentStrategy!: Table<InvestmentStrategy, string>;
  investmentAssets!: Table<InvestmentAsset, string>;
  dividends!: Table<DividendRecord, string>;
  currencies!: Table<CurrencyConfig, string>;
  currencyPurchases!: Table<CurrencyPurchase, string>;
  travelGoals!: Table<TravelGoal, string>;
  backupSnapshots!: Table<BackupSnapshot, string>;

  constructor(name = 'financas_pessoais_db') {
    super(name);
    const storesDef = {
      settings: 'id',
      accounts: 'id, type, archived',
      cards: 'id, archived',
      cardStatements: 'id, cardId, month',
      transactions: 'id, competenceMonth, sourceType, sourceId, type, installmentGroupId, recurringRuleId, debtId, date',
      recurringRules: 'id, active, type, sourceType, sourceId',
      debts: 'id, status, expectedDate',
      investmentStrategy: 'id',
      investmentAssets: 'id, bucketKey',
      dividends: 'id, month, assetId',
      currencies: 'code',
      currencyPurchases: 'id, currencyCode, date',
      travelGoals: 'id, currencyCode',
      backupSnapshots: 'id, createdAt',
    };
    this.version(1).stores(storesDef);
    // Migração automática v1 -> v2 (preserva 100% dos dados financeiros e adiciona tema padrão)
    this.version(2)
      .stores(storesDef)
      .upgrade(async (tx) => {
        const settingsTable = tx.table<AppSettings, string>('settings');
        const current = await settingsTable.get('app');
        if (current) {
          await settingsTable.put({
            ...current,
            schemaVersion: 2,
            theme: current.theme ?? DEFAULT_THEME,
          });
        }
      });
  }
}

export const db = new FinancasDB();

/**
 * Verifica se o app deve exibir a tela de boas-vindas (primeiro acesso ou após "Limpar tudo").
 * Bancos já existentes com dados salvos abrem direto no app, sem perder nada.
 */
export async function checkNeedsWelcome(targetDb: FinancasDB = db): Promise<boolean> {
  const existingSettings = await targetDb.settings.get('app');
  if (existingSettings) {
    if (existingSettings.onboardingCompleted === false) return true;
    // Se já existia settings (usuário antigo ou já iniciou), abre direto no app
    return false;
  }

  const [txCount, cardCount, recCount, debtCount, assetCount, fxCount, accCount] = await Promise.all([
    targetDb.transactions.count(),
    targetDb.cards.count(),
    targetDb.recurringRules.count(),
    targetDb.debts.count(),
    targetDb.investmentAssets.count(),
    targetDb.currencyPurchases.count(),
    targetDb.accounts.count(),
  ]);

  const hasAnySavedData =
    txCount > 0 ||
    cardCount > 0 ||
    recCount > 0 ||
    debtCount > 0 ||
    assetCount > 0 ||
    fxCount > 0 ||
    accCount > 0;

  return !hasAnySavedData;
}

/**
 * Garante apenas a estrutura mínima inicial (sem dados pessoais nem porcentagens pré-definidas).
 */
export async function ensureInitialData(targetDb: FinancasDB = db): Promise<void> {
  await targetDb.transaction(
    'rw',
    [targetDb.settings, targetDb.accounts, targetDb.investmentStrategy, targetDb.currencies],
    async () => {
      const existingSettings = await targetDb.settings.get('app');
      if (!existingSettings) {
        await targetDb.settings.put({ ...DEFAULT_SETTINGS });
      }

      const accountCount = await targetDb.accounts.count();
      if (accountCount === 0) {
        await targetDb.accounts.put({
          id: 'acc_main',
          name: 'Conta Principal',
          type: 'checking',
          balanceCents: 0,
          color: '#D5EBC8',
          archived: false,
          createdAt: new Date().toISOString(),
        });
      }

      const existingStrategy = await targetDb.investmentStrategy.get('strategy');
      if (!existingStrategy) {
        await targetDb.investmentStrategy.put(createEmptyStrategy());
      }

      const eur = await targetDb.currencies.get('EUR');
      if (!eur) {
        await targetDb.currencies.put({
          ...INITIAL_EUR_CURRENCY,
          updatedAt: new Date().toISOString(),
        });
      }
    },
  );
}

/**
 * Inicia o app vazio (sem dados fictícios) marcando que o usuário concluiu a tela de boas-vindas.
 */
export async function startFromScratch(targetDb: FinancasDB = db): Promise<void> {
  await ensureInitialData(targetDb);
  await targetDb.settings.update('app', { onboardingCompleted: true });
}
