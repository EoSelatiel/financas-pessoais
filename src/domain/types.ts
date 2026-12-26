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
  answers?: Record<string, number>;
}

export type ThemeFontId = 'system' | 'inter' | 'plus-jakarta' | 'dm-sans' | 'ibm-plex-mono';
export type HomeCardId = 'hero' | 'metrics' | 'shortcuts' | 'categories';

export interface HomeCardConfig {
  id: HomeCardId;
  visible: boolean;
}

export interface ThemeGradient {
  angle: number; // 0 a 360
  stops: string[]; // 2 ou 3 cores HEX (#RRGGBB)
}

export interface ThemeAmbientGlow {
  enabled: boolean;
  topLeftColor: string;
  topRightColor: string;
  opacity: number; // 0 a 0.3
}

export interface ThemeColors {
  bg: string;
  bgElevated: string;
  surface: string;
  surface2: string;
  surfaceHover: string;
  border: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  textOnGradient: string;
  positive: string;
  warning: string;
  danger: string;
  accentYellow: string;
  accentGreen: string;
  accentLilac: string;
  accentPink: string;
  accentBlue: string;
}

export interface ThemeChartColors {
  categories: string[]; // 5 cores HEX
  buckets: {
    conservative: string;
    moderate: string;
    risk: string;
  };
  dividends: string;
}

export interface ThemeRadius {
  sm: number;
  md: number;
  lg: number;
  xl: number;
}

export interface ThemeSpacing {
  pageGap: number;
  cardPadding: number;
  gridGap: number;
  itemGap: number;
}

export interface AppTheme {
  type: 'financas-pessoais-theme';
  schemaVersion: 1;
  name: string;
  description?: string;
  author?: string;
  colors: ThemeColors;
  chartColors: ThemeChartColors;
  gradients: {
    signature: ThemeGradient;
    progress: ThemeGradient;
    ambientGlow: ThemeAmbientGlow;
  };
  radius: ThemeRadius;
  spacing: ThemeSpacing;
  font: ThemeFontId;
  homeCards: HomeCardConfig[];
}

export type ChartMetric = 'expenses' | 'incomes' | 'cashflow' | 'installments' | 'investments';
export type ChartGroupBy = 'category' | 'month' | 'card' | 'account' | 'bucket' | 'expenseType';
export type ChartPeriod =
  | 'global'
  | 'this_month'
  | 'next_month'
  | 'last_3m'
  | 'last_6m'
  | 'next_6m'
  | 'all_future'
  | 'current';
export type ChartVisualType = 'bar' | 'line' | 'donut' | 'area' | 'kpi';
export type ChartCardSize = 'half' | 'full';

export interface ChartWidgetConfig {
  id: string;
  title?: string;
  metric: ChartMetric;
  groupBy: ChartGroupBy;
  period: ChartPeriod;
  chartType: ChartVisualType;
  size: ChartCardSize;
}

export type EmergencyFundYieldMode = 'cdi' | 'annual';
export type EmergencyEssentialSource = 'fixed_and_extras' | 'categories' | 'manual';
export type SalaryTag = 'regular' | 'thirteenth' | 'vacation';

export type SimulatorStrategyMode = 'automatic' | 'manual' | 'hybrid';
export type HybridLimitType = 'percent' | 'amount';

export interface SimulatorConfig {
  mode: SimulatorStrategyMode;
  monthlyContributionCents: number;
  manualTargetsCents: Record<BucketKey, number>;
  manualPriorityOrder: BucketKey[];
  hybridFocusBucket: BucketKey;
  hybridMonths: number;
  hybridLimitType: HybridLimitType;
  hybridLimitPercent: number;
  hybridLimitCents: number;
}

export type AssetFieldOrigin = 'auto' | 'manual';

export type AssetOriginFieldKey =
  | 'name'
  | 'price'
  | 'annualDividends'
  | 'ttm'
  | 'paymentsPerYear'
  | 'lpa'
  | 'vpa'
  | 'pvp'
  | 'roe'
  | 'debt';

export interface StockAnnualDividend {
  year: number;
  totalPerShareCents: number; // dividendos + JCP por ação no ano (ajustado por desdobramentos)
}

export interface InvestmentAssetStockData {
  priceUpdatedAt: string | null;
  priceSource: 'brapi' | 'manual';
  annualDividends: StockAnnualDividend[];
  ttmDividendPerShareCents: number;
  paymentsPerYear: number;
  minYieldPercent?: number;
  manualCeilingCents?: number;
  targetLevelOverride?: number;
  lpaCents?: number;
  vpaCents?: number;
  pvp?: number;
  roePercent?: number;
  debtIndicator?: string;
  fieldOrigins?: Partial<Record<AssetOriginFieldKey, AssetFieldOrigin>>;
}

export interface StockAssistantItem {
  id: string;
  ticker: string;
  name?: string;
  bucketKey?: BucketKey;
  assetType?: string;
  quantity: number;
  currentPriceCents: number;
  priceUpdatedAt: string | null;
  priceSource: 'brapi' | 'manual';
  annualDividends: StockAnnualDividend[];
  ttmDividendPerShareCents: number;
  paymentsPerYear: number;
  minYieldPercent?: number;
  manualCeilingCents?: number;
  targetLevelOverride?: number;
  lpaCents?: number;
  vpaCents?: number;
  pvp?: number;
  roePercent?: number;
  debtIndicator?: string;
  fieldOrigins?: Partial<Record<AssetOriginFieldKey, AssetFieldOrigin>>;
  notes?: string;
  updatedAt: string;
}

export interface StockRankingWeights {
  margin: number;
  yield: number;
  levelCost: number;
  concentration: number;
}

export interface StockAssistantConfig {
  defaultMinYieldPercent: number;
  weights: StockRankingWeights;
  items: StockAssistantItem[];
}

export interface EmergencyExtraExpenseItem {
  id: string;
  name: string;
  amountCents: number;
}

export interface EmergencyFundConfig {
  currentAmountCents: number;
  targetAmountCents: number;
  currencyCode: string; // 'BRL' ou código cadastrado em currencies (ex.: 'EUR')
  yieldMode: EmergencyFundYieldMode;
  yieldRatePercent: number; // ex.: 100 (para 100% do CDI) ou 10.5 (para 10,5% a.a.)
  cdiReferenceAnnualPercent: number; // taxa de referência do CDI ao ano para estimativa
  storageLocation: string;
  targetDate?: string; // YYYY-MM-DD opcional
  targetMonths?: number; // padrão: 3 meses
  essentialExpenseSource?: EmergencyEssentialSource; // padrão: 'fixed_and_extras'
  essentialCategories?: string[]; // categorias consideradas essenciais no modo 'categories'
  manualMonthlyEssentialCents?: number; // valor mensal digitado no modo 'manual' (em BRL)
  salaryAdjustmentCents?: number; // ajuste em R$ (+ ou -) sobre a média dos salários
  excludedSalaryTxIds?: string[]; // lançamentos de salário desmarcados da média
  excludedFixedRuleIds?: string[]; // despesas fixas ativas desmarcadas dos essenciais
  extraEssentialItems?: EmergencyExtraExpenseItem[]; // outros gastos essenciais somados às fixas
  suggestedSurplusPercent?: number; // % da sobra mensal sugerido para aporte (padrão 50)
  monthlyContributionCents?: number; // quanto o usuário planeja guardar por mês (em BRL)
  updatedAt: string;
}

export interface HelpTooltipSettings {
  enabled: boolean;
  lockDelayMs: number; // padrão 1500 ms (0,5 s a 5,0 s)
}

export interface AppSettings {
  id: 'app';
  schemaVersion: number;
  lastBackupAt: string | null;
  backupReminderDays: number;
  includeTravelInStrategy: boolean;
  travelStrategyBucket: BucketKey;
  investorProfileResult?: InvestorProfileResult | null;
  investorProfileAnswers?: Record<string, number>;
  theme?: AppTheme | null;
  chartsLayout?: ChartWidgetConfig[] | null;
  emergencyFund?: EmergencyFundConfig | null;
  simulatorConfig?: SimulatorConfig | null;
  stockAssistant?: StockAssistantConfig | null;
  brapiToken?: string | null; // salvo só localmente; removido de backups sem senha
  helpTooltips?: HelpTooltipSettings;
  onboardingCompleted?: boolean;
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
  salaryTag?: SalaryTag;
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
  paymentMethod?: string;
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

export type DebtInterestMode = 'none' | 'final_amount' | 'percent';
export type DebtInterestScope = 'total' | 'monthly';
export type DebtInterestRegime = 'simple' | 'compound';

export interface DebtInstallmentItem {
  number: number;
  dueDate: string; // YYYY-MM-DD
  amountCents: number;
}

export interface Debt {
  id: string;
  debtorName: string;
  originalAmountCents: number; // Total a receber
  principalAmountCents?: number; // Valor emprestado (retrocompatível: se ausente, = originalAmountCents)
  interestMode?: DebtInterestMode;
  interestPercent?: number;
  interestScope?: DebtInterestScope;
  interestRegime?: DebtInterestRegime;
  interestMonths?: number;
  installmentCount?: number;
  installmentSchedule?: DebtInstallmentItem[];
  date: string;
  paymentMethod: string;
  lentMethod?: string; // Como emprestei (retrocompatível: se ausente, usa paymentMethod)
  expectedReceiveMethod?: string; // Como pretende receber (opcional)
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
  ticker?: string;
  quantity?: number; // 0 = Observando, > 0 = Carteira
  unitPriceCents?: number; // preço unitário em centavos
  stockData?: InvestmentAssetStockData;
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
  appVersion?: string;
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

export const DEBT_TRANSFER_METHODS = [
  'Dinheiro',
  'Pix',
  'Transferência',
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
