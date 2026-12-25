import {
  BACKUP_APP_ID,
  BACKUP_SCHEMA_VERSION,
  validateBackupPayload,
  type BackupValidationResult,
} from '../domain/backup';
import { createEmptyStrategy } from '../domain/investments';
import { generateId } from '../domain/money';
import type { BackupFile, BackupPayloadData, BackupSnapshot } from '../domain/types';
import { db, DEFAULT_SETTINGS, ensureInitialData, INITIAL_EUR_CURRENCY, type FinancasDB } from './database';

export async function buildBackupFile(targetDb: FinancasDB = db): Promise<BackupFile> {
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

  const data: BackupPayloadData = {
    settings: settings ?? { ...DEFAULT_SETTINGS },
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
    exportedAt: new Date().toISOString(),
    data,
  };
}

export async function exportAllDataAsBackup(targetDb: FinancasDB = db): Promise<BackupFile> {
  const backup = await buildBackupFile(targetDb);
  const now = backup.exportedAt;
  backup.data.settings = { ...backup.data.settings, lastBackupAt: now };
  await targetDb.settings.update('app', { lastBackupAt: now });
  return backup;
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

      await targetDb.settings.put({ ...data.settings, id: 'app' });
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
 * Importa um backup JSON criando obrigatoriamente uma cópia de segurança antes de substituir os dados.
 */
export async function importBackupWithSafety(
  backupFile: BackupFile,
  targetDb: FinancasDB = db,
): Promise<{ safetySnapshot: BackupSnapshot; safetyJson: string }> {
  const validation = validateBackupPayload(backupFile);
  if (!validation.ok || !validation.file) {
    throw new Error(validation.error ?? 'Backup inválido.');
  }

  const currentBackup = await buildBackupFile(targetDb);
  const safetyJson = JSON.stringify(currentBackup, null, 2);
  const safetySnapshot: BackupSnapshot = {
    id: generateId('snap'),
    createdAt: new Date().toISOString(),
    reason: 'pre_import',
    payloadJson: safetyJson,
  };

  await targetDb.backupSnapshots.put(safetySnapshot);

  // Mantém apenas as últimas 5 cópias internas para não inflar o armazenamento local
  const allSnaps = await targetDb.backupSnapshots.orderBy('createdAt').reverse().toArray();
  if (allSnaps.length > 5) {
    await targetDb.backupSnapshots.bulkDelete(allSnaps.slice(5).map((s) => s.id));
  }

  await replaceAllTables(targetDb, validation.file.data);
  return { safetySnapshot, safetyJson };
}

export async function restoreSafetySnapshot(
  snapshotId: string,
  targetDb: FinancasDB = db,
): Promise<void> {
  const snap = await targetDb.backupSnapshots.get(snapshotId);
  if (!snap) throw new Error('Cópia de segurança não encontrada.');
  const validation = parseAndValidateBackupJson(snap.payloadJson);
  if (!validation.ok || !validation.file) {
    throw new Error('Cópia de segurança corrompida.');
  }
  await replaceAllTables(targetDb, validation.file.data);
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
