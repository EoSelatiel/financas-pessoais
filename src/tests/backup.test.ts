import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  exportAllDataAsBackup,
  importBackupWithSafety,
  parseAndValidateBackupJson,
  restoreSafetySnapshot,
} from '../db/backupService';
import { FinancasDB } from '../db/database';
import { clearAllData, loadFictionalDemoData } from '../db/sampleData';
import {
  exportCurrencyPurchasesToCsv,
  exportDebtsToCsv,
  exportInvestmentsToCsv,
  exportTransactionsToCsv,
  isBackupReminderDue,
} from '../domain/backup';

describe('backup JSON/CSV e segurança antes de substituir (Dexie)', () => {
  let testDb: FinancasDB;

  beforeEach(async () => {
    testDb = new FinancasDB(`test_db_${Math.random().toString(36).slice(2)}`);
    await testDb.open();
  });

  it('exporta tudo, valida JSON, cria cópia de segurança antes de importar e restaura', async () => {
    await loadFictionalDemoData(testDb);
    await testDb.investmentStrategy.put({
      id: 'strategy',
      buckets: [
        { key: 'conservative', name: 'Segurança', description: 'Liquidez', targetPercent: 70 },
        { key: 'moderate', name: 'Médio', description: 'Renda', targetPercent: 20 },
        { key: 'risk', name: 'Risco', description: 'Crescimento', targetPercent: 10 },
      ],
      updatedAt: '2026-12-25T00:00:00Z',
    });

    const exported = await exportAllDataAsBackup(testDb);
    const json = JSON.stringify(exported);

    const validated = parseAndValidateBackupJson(json);
    expect(validated.ok).toBe(true);
    expect(validated.summary?.hasStrategy).toBe(true);
    expect(validated.summary?.currencyPurchases).toBe(2);
    expect(validated.summary?.travelGoals).toBe(1);

    // Limpa banco para simular substituição com dados diferentes
    await clearAllData(testDb);
    await testDb.accounts.update('acc_main', { balanceCents: 99999 });

    const { safetySnapshot } = await importBackupWithSafety(validated.file!, testDb);
    expect(safetySnapshot.reason).toBe('pre_import');

    // Confirma que os dados do backup foram restaurados
    const restoredStrategy = await testDb.investmentStrategy.get('strategy');
    expect(restoredStrategy?.buckets[0].targetPercent).toBe(70);
    const restoredGoals = await testDb.travelGoals.toArray();
    expect(restoredGoals).toHaveLength(1);
    const restoredAcc = await testDb.accounts.get('acc_main');
    expect(restoredAcc?.balanceCents).toBe(425000);

    // Restaura a cópia de segurança anterior à importação
    await restoreSafetySnapshot(safetySnapshot.id, testDb);
    const prevAcc = await testDb.accounts.get('acc_main');
    expect(prevAcc?.balanceCents).toBe(99999);
  });

  it('rejeita JSON inválido ou de outro app', () => {
    expect(parseAndValidateBackupJson('{quebrado').ok).toBe(false);
    expect(parseAndValidateBackupJson(JSON.stringify({ app: 'outro', schemaVersion: 1 })).ok).toBe(false);
  });

  it('gera CSVs em formato PT-BR com BOM e separador ";"', async () => {
    await loadFictionalDemoData(testDb);
    const txs = await testDb.transactions.toArray();
    const debts = await testDb.debts.toArray();
    const assets = await testDb.investmentAssets.toArray();
    const fx = await testDb.currencyPurchases.toArray();

    const csvTx = exportTransactionsToCsv(txs, new Map([['acc_main', 'Conta']]), new Map());
    expect(csvTx.startsWith('\uFEFF')).toBe(true);
    expect(csvTx).toContain('Data;Competência;Tipo');

    expect(exportDebtsToCsv(debts)).toContain('Devedor;Data;Previsão');
    expect(exportInvestmentsToCsv(assets, new Map())).toContain('Faixa;Ativo;Tipo');
    expect(exportCurrencyPurchasesToCsv(fx)).toContain('Moeda;Data;Quantidade');
  });

  it('calcula lembrete mensal de backup', () => {
    expect(isBackupReminderDue(null, 30, false)).toBe(false);
    expect(isBackupReminderDue(null, 30, true)).toBe(true);
    expect(isBackupReminderDue('2026-12-20T00:00:00Z', 30, true, '2026-12-25T00:00:00Z')).toBe(false);
    expect(isBackupReminderDue('2026-11-20T00:00:00Z', 30, true, '2026-12-25T00:00:00Z')).toBe(true);
  });
});
