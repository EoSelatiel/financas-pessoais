import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  exportAllDataAsBackup,
  importBackup,
  parseAndValidateBackupJson,
} from '../db/backupService';
import { checkNeedsWelcome, FinancasDB, startFromScratch } from '../db/database';
import { clearAllData, loadFictionalDemoData } from '../db/sampleData';
import { APP_VERSION } from '../domain/version';

describe('tela de boas-vindas (primeiro acesso)', () => {
  let testDb: FinancasDB;

  beforeEach(async () => {
    testDb = new FinancasDB(`welcome_db_${Math.random().toString(36).slice(2)}`);
    await testDb.open();
  });

  it('mostra boas-vindas em banco vazio e abre vazio ao começar do zero', async () => {
    expect(await checkNeedsWelcome(testDb)).toBe(true);

    await startFromScratch(testDb);
    expect(await checkNeedsWelcome(testDb)).toBe(false);
    expect(await testDb.transactions.count()).toBe(0);
    expect(await testDb.cards.count()).toBe(0);
    expect(await testDb.debts.count()).toBe(0);
    expect(await testDb.investmentAssets.count()).toBe(0);
  });

  it('não mostra boas-vindas para usuários que já têm dados salvos (sem onboardingCompleted)', async () => {
    await testDb.settings.put({
      id: 'app',
      schemaVersion: 2,
      lastBackupAt: null,
      backupReminderDays: 30,
      includeTravelInStrategy: false,
      travelStrategyBucket: 'conservative',
      investorProfileResult: null,
    });
    expect(await checkNeedsWelcome(testDb)).toBe(false);
  });

  it('volta para boas-vindas após limpar tudo e sai ao importar backup válido', async () => {
    await loadFictionalDemoData(testDb);
    const exported = await exportAllDataAsBackup(testDb);
    const json = JSON.stringify(exported);

    await clearAllData(testDb);
    expect(await checkNeedsWelcome(testDb)).toBe(true);

    // Arquivo inválido continua bloqueado
    const invalid = parseAndValidateBackupJson('{nao-e-json');
    expect(invalid.ok).toBe(false);

    // Arquivo válido inclui data, versão e resumo
    const valid = parseAndValidateBackupJson(json);
    expect(valid.ok).toBe(true);
    expect(valid.summary?.sourceSchemaVersion).toBe(2);
    expect(valid.summary?.appVersion).toBe(APP_VERSION);
    expect(valid.summary?.accounts).toBeGreaterThan(0);

    await importBackup(valid.file!, testDb);
    expect(await checkNeedsWelcome(testDb)).toBe(false);
    expect(await testDb.accounts.count()).toBeGreaterThan(0);
  });
});
