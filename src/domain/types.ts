export type BucketKey = 'conservative' | 'moderate' | 'risk';

export type AccountType = 'checking' | 'box';
export type PayRule = 'due_date' | 'first_business_day';
export type StatementMode = 'itemized' | 'manual_total';
export type TransactionType = 'income' | 'expense' | 'transfer';
export type TransactionSourceType = 'account' | 'card';
export type DebtStatus = 'open' | 'partial' | 'paid' | 'uncollectible';
export type RateSource = 'api' | 'manual';

export interface InvestorProfileResult {
  score: number;
  maxScore: number;
  label: string;
  summary: string;
  answeredAt: string;
}

export interface AppSettings {
  id: 'app';
  schemaVersion: number;
  lastBackupAt: string | null;
  backupReminderDays: number;
  includeTravelInStrategy: boolean;
  travelStrategyBucket: BucketKey;
  investorProfileResult?: InvestorProfileResult | null;
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  balanceCents: number;
  goalCents?: number;
  color: string;
  archived: boolean;
  createdAt: string;
}

export interface CreditCard {
  id: string;
  name: string;
  closingDay: number;
  dueDay: number;
  payRule: PayRule;
  limitCents?: number;
  defaultAccountId?: string;
  archived: boolean;
  createdAt: string;
}

export interface CardStatement {
  id: string; // "${cardId}:${month}"
  cardId: string;
  month: string; // YYYY-MM (mês de vencimento/competência)
  mode: StatementMode;
  manualTotalCents: number;
  paid: boolean;
  paidAt?: string;
  paidAccountId?: string;
  paidAmountCents?: number;
}

export interface Transaction {
  id: string;
  type: TransactionType;
  description: string;
  category: string;
  amountCents: number;
  date: string; // YYYY-MM-DD
  competenceMonth: string; // YYYY-MM
  sourceType: TransactionSourceType;
  sourceId: string;
  targetAccountId?: string;
  paid: boolean;
  paidAt?: string;
  installmentGroupId?: string;
  installmentNumber?: number;
  installmentTotal?: number;
  recurringRuleId?: string;
  debtId?: string;
  notes?: string;
  createdAt: string;
}

export interface RecurringException {
  skipped?: boolean;
  overrideAmountCents?: number;
  overrideDescription?: string;
}

export interface RecurringRule {
  id: string;
  type: 'income' | 'expense';
  description: string;
  category: string;
  amountCents: number;
  dayOfMonth: number;
  sourceType: TransactionSourceType;
  sourceId: string;
  startMonth: string; // YYYY-MM
  endMonth?: string; // YYYY-MM
  active: boolean;
  exceptions: Record<string, RecurringException>;
  createdAt: string;
}

export interface DebtPayment {
  id: string;
  date: string;
  amountCents: number;
  method: string;
  accountId: string;
  transactionId?: string;
}

export interface Debt {
  id: string;
  debtorName: string;
  originalAmountCents: number;
  date: string;
  paymentMethod: string;
  expectedDate: string;
  status: DebtStatus;
  notes?: string;
  payments: DebtPayment[];
  createdAt: string;
}

export interface StrategyBucket {
  key: BucketKey;
  name: string;
  description: string;
  targetPercent: number | null; // Começa vazio (null); aceita 0 a 100
}

export interface InvestmentStrategy {
  id: 'strategy';
  buckets: StrategyBucket[];
  updatedAt: string;
}

export interface InvestmentAsset {
  id: string;
  bucketKey: BucketKey;
  name: string;
  assetType: string;
  valueCents: number;
  notes?: string;
  updatedAt: string;
}

export interface DividendRecord {
  id: string;
  assetId?: string;
  assetName: string;
  date: string; // YYYY-MM-DD
  month: string; // YYYY-MM
  amountCents: number;
  notes?: string;
}

export interface CurrencyConfig {
  code: string; // EUR, USD, etc.
  name: string;
  symbol: string;
  currentRateMicros: number; // 1 unidade = rateMicros / 10000 BRL (ou escala 10000)
  rateDate: string | null; // YYYY-MM-DD
  rateSource: RateSource;
  updatedAt: string;
}

export interface CurrencyPurchase {
  id: string;
  currencyCode: string;
  date: string;
  foreignCents: number;
  rateMicros: number;
  iofCents: number;
  spreadCents: number;
  totalCostBrlCents: number;
  storageLocation: string;
  notes?: string;
}

export interface TravelGoal {
  id: string;
  currencyCode: string;
  name: string;
  targetForeignCents: number;
  targetDate: string; // YYYY-MM-DD
  notes?: string;
}

export interface BackupSnapshot {
  id: string;
  createdAt: string;
  reason: string;
  payloadJson: string;
}

export interface BackupPayloadData {
  settings: AppSettings;
  accounts: Account[];
  cards: CreditCard[];
  cardStatements: CardStatement[];
  transactions: Transaction[];
  recurringRules: RecurringRule[];
  debts: Debt[];
  investmentStrategy: InvestmentStrategy;
  investmentAssets: InvestmentAsset[];
  dividends: DividendRecord[];
  currencies: CurrencyConfig[];
  currencyPurchases: CurrencyPurchase[];
  travelGoals: TravelGoal[];
}

export interface BackupFile {
  app: 'financas-pessoais';
  schemaVersion: number;
  exportedAt: string;
  data: BackupPayloadData;
}

export const DEFAULT_EXPENSE_CATEGORIES = [
  'Alimentação',
  'Moradia',
  'Transporte',
  'Saúde',
  'Lazer',
  'Assinaturas',
  'Educação',
  'Compras',
  'Viagem',
  'Outros',
] as const;

export const DEFAULT_INCOME_CATEGORIES = [
  'Salário',
  'Freelance',
  'Rendimentos',
  'Reembolso',
  'Presente',
  'Recebimento',
  'Outros',
] as const;

export const DEFAULT_ASSET_TYPES = [
  'CDB',
  'Tesouro Direto',
  'LCI / LCA',
  'Fundo DI',
  'FII',
  'Ação',
  'ETF',
  'Renda Fixa Global',
  'Cripto / Bitcoin',
  'Outro',
] as const;

export const PAYMENT_METHODS = [
  'Pix',
  'Transferência',
  'Dinheiro',
  'Cartão',
  'Boleto',
  'Outro',
] as const;
