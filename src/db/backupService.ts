import {
  BACKUP_APP_ID,
  BACKUP_SCHEMA_VERSION,
  validateBackupPayload,
  type BackupValidationResult,
} from '../domain/backup';
import {
  decryptBackupFile,
  encryptBackupFile,
  validateEncryptedBackupEnvelope,
  type EncryptedBackupFile,
} from '../domain/backupCrypto';
import { createEmptyStrategy } from '../domain/investments';
import { APP_VERSION } from '../domain/version';
import type { BackupFile, BackupPayloadData } from '../domain/types';
import { runAssetUnificationMigration } from './actions';
import { db, DEFAULT_SETTINGS, ensureInitialData, INITIAL_EUR_CURRENCY, type FinancasDB } from './database';

export async function buildBackupFile(
  targetDb: FinancasDB = db,
  options?: { includeSecrets?: boolean },
): Promise<BackupFile> {
  await ensureInitialData(targetDb);

  const [
    settings,
    accounts,
    cards,
    cardStatements,
    transactions,
    recurringRules,
    debts,
    investmentStrategy,
    investmentAssets,
    dividends,
    currencies,
    currencyPurchases,
    travelGoals,
  ] = await Promise.all([
    targetDb.settings.get('app'),
    targetDb.accounts.toArray(),
    targetDb.cards.toArray(),
    targetDb.cardStatements.toArray(),
    targetDb.transactions.toArray(),
    targetDb.recurringRules.toArray(),
    targetDb.debts.toArray(),
    targetDb.investmentStrategy.get('strategy'),
    targetDb.investmentAssets.toArray(),
    targetDb.dividends.toArray(),
    targetDb.currencies.toArray(),
    targetDb.currencyPurchases.toArray(),
    targetDb.travelGoals.toArray(),
  ]);

  const rawSettings = settings ?? { ...DEFAULT_SETTINGS };
  // Token da brapi.dev NUNCA entra em backups JSON sem senha
  const safeSettings = options?.includeSecrets
    ? { ...rawSettings }
    : { ...rawSettings, brapiToken: undefined };

  const data: BackupPayloadData = {
    settings: safeSettings,
    accounts,
    cards,
    cardStatements,
    transactions,
    recurringRules,
    debts,
    investmentStrategy: investmentStrategy ?? createEmptyStrategy(),
    investmentAssets,
    dividends,
    currencies: currencies.length > 0 ? currencies : [{ ...INITIAL_EUR_CURRENCY }],
    currencyPurchases,
    travelGoals,
  };

  return {
    app: BACKUP_APP_ID,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    data,
  };
}

export async function exportAllDataAsBackup(
  targetDb: FinancasDB = db,
  options?: { includeBrapiToken?: boolean },
): Promise<BackupFile> {
  const includeSecrets = Boolean(options?.includeBrapiToken);
  const backup = await buildBackupFile(targetDb, { includeSecrets });
  const now = backup.exportedAt;
  backup.data.settings = {
    ...backup.data.settings,
    lastBackupAt: now,
    ...(includeSecrets ? {} : { brapiToken: undefined }),
  };
  await targetDb.settings.update('app', { lastBackupAt: now });
  return backup;
}

export async function exportAllDataAsEncryptedBackup(
  password: string,
  targetDb: FinancasDB = db,
): Promise<EncryptedBackupFile> {
  const backup = await buildBackupFile(targetDb, { includeSecrets: true });
  const now = backup.exportedAt;
  backup.data.settings = { ...backup.data.settings, lastBackupAt: now };
  await targetDb.settings.update('app', { lastBackupAt: now });
  return encryptBackupFile(backup, password);
}

export type BackupInspectResult =
  | { kind: 'plain'; validation: BackupValidationResult }
  | {
      kind: 'encrypted';
      envelope: EncryptedBackupFile;
      exportedAt: string;
      appVersion?: string;
    }
  | { kind: 'invalid'; error: string };

export function inspectBackupJsonText(jsonText: string): BackupInspectResult {
  try {
    const parsed: unknown = JSON.parse(jsonText);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed) &&
      (parsed as Record<string, unknown>).app === BACKUP_APP_ID &&
      (parsed as Record<string, unknown>).encrypted === true
    ) {
      const checked = validateEncryptedBackupEnvelope(parsed);
      if (!checked.ok) {
        return { kind: 'invalid', error: checked.error };
      }
      return {
        kind: 'encrypted',
        envelope: checked.envelope,
        exportedAt: checked.envelope.exportedAt,
        appVersion: checked.envelope.appVersion,
      };
    }
    return {
      kind: 'plain',
      validation: validateBackupPayload(parsed),
    };
  } catch {
    return { kind: 'invalid', error: 'O arquivo não é um JSON válido.' };
  }
}

export async function decryptAndValidateBackup(
  envelope: EncryptedBackupFile,
  password: string,
): Promise<BackupValidationResult> {
  try {
    const decrypted = await decryptBackupFile(envelope, password);
    return validateBackupPayload(decrypted);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Senha incorreta ou arquivo de backup corrompido.',
    };
  }
}

export function parseAndValidateBackupJson(jsonText: string): BackupValidationResult {
  try {
    const parsed: unknown = JSON.parse(jsonText);
    return validateBackupPayload(parsed);
  } catch {
    return { ok: false, error: 'O arquivo não é um JSON válido.' };
  }
}

async function replaceAllTables(targetDb: FinancasDB, data: BackupPayloadData): Promise<void> {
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
      const existingSettings = await targetDb.settings.get('app');
      const incomingToken = data.settings.brapiToken?.trim();
      const preservedToken = existingSettings?.brapiToken?.trim();
      const resolvedBrapiToken = incomingToken || preservedToken || undefined;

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
      ]);

      await targetDb.settings.put({
        ...data.settings,
        id: 'app',
        onboardingCompleted: true,
        brapiToken: resolvedBrapiToken,
      });
      if (data.accounts.length) await targetDb.accounts.bulkPut(data.accounts);
      if (data.cards.length) await targetDb.cards.bulkPut(data.cards);
      if (data.cardStatements.length) await targetDb.cardStatements.bulkPut(data.cardStatements);
      if (data.transactions.length) await targetDb.transactions.bulkPut(data.transactions);
      if (data.recurringRules.length) await targetDb.recurringRules.bulkPut(data.recurringRules);
      if (data.debts.length) await targetDb.debts.bulkPut(data.debts);
      await targetDb.investmentStrategy.put({ ...data.investmentStrategy, id: 'strategy' });
      if (data.investmentAssets.length) await targetDb.investmentAssets.bulkPut(data.investmentAssets);
      if (data.dividends.length) await targetDb.dividends.bulkPut(data.dividends);
      if (data.currencies.length) await targetDb.currencies.bulkPut(data.currencies);
      if (data.currencyPurchases.length) {
        await targetDb.currencyPurchases.bulkPut(data.currencyPurchases);
      }
      if (data.travelGoals.length) await targetDb.travelGoals.bulkPut(data.travelGoals);
    },
  );
}

/**
 * Importa um backup JSON validado substituindo os dados diretamente,
 * sem criar nem baixar cópia de segurança duplicada.
 */
export async function importBackup(
  backupFile: BackupFile,
  targetDb: FinancasDB = db,
): Promise<void> {
  const validation = validateBackupPayload(backupFile);
  if (!validation.ok || !validation.file) {
    throw new Error(validation.error ?? 'Backup inválido.');
  }
  await replaceAllTables(targetDb, validation.file.data);
  await runAssetUnificationMigration(targetDb);
}

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
