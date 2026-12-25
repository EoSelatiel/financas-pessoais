import Dexie, { type Table } from 'dexie';
import { createEmptyStrategy } from '../domain/investments';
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
  InvestmentAsset,
  InvestmentStrategy,
  RecurringRule,
  Transaction,
  TravelGoal,
} from '../domain/types';

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'app',
  schemaVersion: 1,
  lastBackupAt: null,
  backupReminderDays: 30,
  includeTravelInStrategy: false,
  travelStrategyBucket: 'conservative',
  investorProfileResult: null,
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
    this.version(1).stores({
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
    });
  }
}

export const db = new FinancasDB();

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
