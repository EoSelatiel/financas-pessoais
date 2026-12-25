import { formatDateBR, RATE_SCALE } from './money';
import type {
  BackupFile,
  BackupPayloadData,
  CurrencyPurchase,
  Debt,
  InvestmentAsset,
  Transaction,
} from './types';

export const BACKUP_APP_ID = 'financas-pessoais';
export const BACKUP_SCHEMA_VERSION = 1;

export interface BackupSummary {
  accounts: number;
  cards: number;
  cardStatements: number;
  transactions: number;
  recurringRules: number;
  debts: number;
  investmentAssets: number;
  dividends: number;
  currencies: number;
  currencyPurchases: number;
  travelGoals: number;
  hasStrategy: boolean;
  exportedAt: string;
}

export interface BackupValidationResult {
  ok: boolean;
  error?: string;
  file?: BackupFile;
  summary?: BackupSummary;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const REQUIRED_ARRAY_KEYS: (keyof BackupPayloadData)[] = [
  'accounts',
  'cards',
  'cardStatements',
  'transactions',
  'recurringRules',
  'debts',
  'investmentAssets',
  'dividends',
  'currencies',
  'currencyPurchases',
  'travelGoals',
];

export function validateBackupPayload(raw: unknown): BackupValidationResult {
  if (!isObject(raw)) {
    return { ok: false, error: 'O arquivo não contém um objeto JSON válido.' };
  }

  if (raw.app !== BACKUP_APP_ID) {
    return { ok: false, error: 'Este backup não pertence ao app Finanças Pessoais.' };
  }

  if (typeof raw.schemaVersion !== 'number' || raw.schemaVersion < 1) {
    return { ok: false, error: 'Versão de backup inválida ou ausente.' };
  }

  if (raw.schemaVersion > BACKUP_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Este backup é de uma versão mais nova (v${raw.schemaVersion}). Atualize o app antes de importar.`,
    };
  }

  if (!isObject(raw.data)) {
    return { ok: false, error: 'Estrutura interna do backup ausente ("data").' };
  }

  const data = raw.data;

  if (!isObject(data.settings)) {
    return { ok: false, error: 'Configurações ausentes no arquivo de backup.' };
  }

  if (!isObject(data.investmentStrategy) || !Array.isArray(data.investmentStrategy.buckets)) {
    return { ok: false, error: 'Estratégia de investimentos ausente ou inválida no backup.' };
  }

  if (data.investmentStrategy.buckets.length !== 3) {
    return { ok: false, error: 'A estratégia de investimentos deve conter exatamente 3 faixas.' };
  }

  for (const key of REQUIRED_ARRAY_KEYS) {
    if (!Array.isArray(data[key])) {
      return { ok: false, error: `Lista inválida no backup: "${key}".` };
    }
  }

  const typed = raw as unknown as BackupFile;
  const summary: BackupSummary = {
    accounts: typed.data.accounts.length,
    cards: typed.data.cards.length,
    cardStatements: typed.data.cardStatements.length,
    transactions: typed.data.transactions.length,
    recurringRules: typed.data.recurringRules.length,
    debts: typed.data.debts.length,
    investmentAssets: typed.data.investmentAssets.length,
    dividends: typed.data.dividends.length,
    currencies: typed.data.currencies.length,
    currencyPurchases: typed.data.currencyPurchases.length,
    travelGoals: typed.data.travelGoals.length,
    hasStrategy: typed.data.investmentStrategy.buckets.every((b) => b.targetPercent !== null),
    exportedAt: typed.exportedAt || new Date().toISOString(),
  };

  return { ok: true, file: typed, summary };
}

export function isBackupReminderDue(
  lastBackupAt: string | null,
  reminderDays: number,
  hasUserData: boolean,
  nowIso: string = new Date().toISOString(),
): boolean {
  if (!hasUserData || reminderDays <= 0) return false;
  if (!lastBackupAt) return true;
  const lastMs = Date.parse(lastBackupAt);
  const nowMs = Date.parse(nowIso);
  if (Number.isNaN(lastMs) || Number.isNaN(nowMs)) return true;
  const daysElapsed = (nowMs - lastMs) / (1000 * 60 * 60 * 24);
  return daysElapsed >= reminderDays;
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = String(value ?? '');
  if (str.includes(';') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function centsToCsvNumber(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}

function buildCsv(headers: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(';'),
    ...rows.map((r) => r.map(escapeCsvCell).join(';')),
  ];
  return '\uFEFF' + lines.join('\r\n');
}

export function exportTransactionsToCsv(
  transactions: Transaction[],
  accountNames: Map<string, string>,
  cardNames: Map<string, string>,
): string {
  const headers = [
    'Data',
    'Competência',
    'Tipo',
    'Descrição',
    'Categoria',
    'Valor (R$)',
    'Origem',
    'Status',
    'Parcela',
    'Observações',
  ];
  const rows = transactions.map((tx) => [
    formatDateBR(tx.date),
    tx.competenceMonth,
    tx.type === 'income' ? 'Receita' : tx.type === 'expense' ? 'Despesa' : 'Transferência',
    tx.description,
    tx.category,
    centsToCsvNumber(tx.amountCents),
    tx.sourceType === 'card'
      ? `Cartão: ${cardNames.get(tx.sourceId) ?? tx.sourceId}`
      : accountNames.get(tx.sourceId) ?? tx.sourceId,
    tx.paid ? 'Pago/Recebido' : 'Pendente',
    tx.installmentTotal ? `${tx.installmentNumber}/${tx.installmentTotal}` : '',
    tx.notes ?? '',
  ]);
  return buildCsv(headers, rows);
}

export function exportDebtsToCsv(debts: Debt[]): string {
  const headers = [
    'Devedor',
    'Data',
    'Previsão',
    'Forma',
    'Status',
    'Valor Original (R$)',
    'Total Recebido (R$)',
    'Restante (R$)',
    'Observações',
  ];
  const statusMap: Record<Debt['status'], string> = {
    open: 'Em aberto',
    partial: 'Parcial',
    paid: 'Quitada',
    uncollectible: 'Não vou receber',
  };
  const rows = debts.map((d) => {
    const paid = d.payments.reduce((acc, p) => acc + p.amountCents, 0);
    return [
      d.debtorName,
      formatDateBR(d.date),
      formatDateBR(d.expectedDate),
      d.paymentMethod,
      statusMap[d.status],
      centsToCsvNumber(d.originalAmountCents),
      centsToCsvNumber(paid),
      centsToCsvNumber(Math.max(0, d.originalAmountCents - paid)),
      d.notes ?? '',
    ];
  });
  return buildCsv(headers, rows);
}

export function exportInvestmentsToCsv(
  assets: InvestmentAsset[],
  bucketNames: Map<string, string>,
): string {
  const headers = ['Faixa', 'Ativo', 'Tipo', 'Valor Atual (R$)', 'Atualizado em', 'Observações'];
  const rows = assets.map((a) => [
    bucketNames.get(a.bucketKey) ?? a.bucketKey,
    a.name,
    a.assetType,
    centsToCsvNumber(a.valueCents),
    formatDateBR(a.updatedAt),
    a.notes ?? '',
  ]);
  return buildCsv(headers, rows);
}

export function exportCurrencyPurchasesToCsv(purchases: CurrencyPurchase[]): string {
  const headers = [
    'Moeda',
    'Data',
    'Quantidade',
    'Cotação Paga (R$)',
    'IOF (R$)',
    'Spread (R$)',
    'Custo Total (R$)',
    'Guardado em',
    'Observações',
  ];
  const rows = purchases.map((p) => [
    p.currencyCode,
    formatDateBR(p.date),
    centsToCsvNumber(p.foreignCents),
    (p.rateMicros / RATE_SCALE).toFixed(4).replace('.', ','),
    centsToCsvNumber(p.iofCents),
    centsToCsvNumber(p.spreadCents),
    centsToCsvNumber(p.totalCostBrlCents),
    p.storageLocation,
    p.notes ?? '',
  ]);
  return buildCsv(headers, rows);
}
