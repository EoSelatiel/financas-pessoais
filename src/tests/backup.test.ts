import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearInvestorProfile, saveInvestorProfileResult } from '../db/actions';
import {
  decryptAndValidateBackup,
  exportAllDataAsBackup,
  exportAllDataAsEncryptedBackup,
  importBackup,
  inspectBackupJsonText,
  parseAndValidateBackupJson,
} from '../db/backupService';
import { FinancasDB } from '../db/database';
import { clearAllData, loadFictionalDemoData } from '../db/sampleData';
import {
  exportCurrencyPurchasesToCsv,
  exportDebtsToCsv,
  exportDividendsToCsv,
  exportInvestmentsToCsv,
  exportTransactionsToCsv,
  isBackupReminderDue,
} from '../domain/backup';
import {
  BACKUP_CRYPTO_FORMAT_VERSION,
  BACKUP_CRYPTO_ITERATIONS,
  BACKUP_CRYPTO_MAX_ITERATIONS,
  BACKUP_CRYPTO_MIN_ITERATIONS,
  BACKUP_CRYPTO_TAG_BITS,
  decryptBackupFile,
  encryptBackupFile,
  validateEncryptedBackupEnvelope,
} from '../domain/backupCrypto';
import {
  BACKUP_PASSWORD_MIN_LENGTH,
  evaluateBackupPassword,
  generatePassphraseSuggestions,
} from '../domain/passwordStrength';
import { buildBackupFilename } from '../domain/exportNames';
import { APP_VERSION } from '../domain/version';

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function base64ByteLen(b64: string): number {
  return atob(b64).length;
}
import { buildCsvFilename } from '../domain/exportNames';

describe('backup JSON/CSV sem cópia duplicada (Dexie)', () => {
  let testDb: FinancasDB;

  beforeEach(async () => {
    testDb = new FinancasDB(`test_db_${Math.random().toString(36).slice(2)}`);
    await testDb.open();
  });

  it('exporta tudo (incluindo painel de gráficos e emergência) e importa sem criar cópia duplicada', async () => {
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
    await testDb.settings.update('app', {
      chartsLayout: [
        {
          id: 'w_custom',
          title: 'Meu Gráfico',
          metric: 'expenses',
          groupBy: 'category',
          period: 'global',
          chartType: 'donut',
          size: 'full',
        },
      ],
      emergencyFund: {
        currentAmountCents: 1500000,
        targetAmountCents: 3000000,
        currencyCode: 'BRL',
        yieldMode: 'cdi',
        yieldRatePercent: 100,
        cdiReferenceAnnualPercent: 10.5,
        storageLocation: 'Tesouro Selic',
        updatedAt: '2026-12-25T00:00:00Z',
      },
    });

    const exported = await exportAllDataAsBackup(testDb);
    const json = JSON.stringify(exported);

    const validated = parseAndValidateBackupJson(json);
    expect(validated.ok).toBe(true);
    expect(validated.summary?.hasStrategy).toBe(true);
    expect(validated.summary?.currencyPurchases).toBe(2);
    expect(validated.summary?.travelGoals).toBe(1);

    // Limpa banco para simular importação
    await clearAllData(testDb);
    await testDb.accounts.update('acc_main', { balanceCents: 99999 });

    await importBackup(validated.file!, testDb);

    // Garante que NÃO criou snapshot/cópia duplicada
    expect(await testDb.backupSnapshots.count()).toBe(0);

    // Confirma restauração completa (estratégia, metas, painel BI e emergência)
    const restoredStrategy = await testDb.investmentStrategy.get('strategy');
    expect(restoredStrategy?.buckets[0].targetPercent).toBe(70);
    const restoredGoals = await testDb.travelGoals.toArray();
    expect(restoredGoals).toHaveLength(1);
    const restoredAcc = await testDb.accounts.get('acc_main');
    expect(restoredAcc?.balanceCents).toBe(425000);
    const restoredSettings = await testDb.settings.get('app');
    expect(restoredSettings?.chartsLayout?.[0].title).toBe('Meu Gráfico');
    expect(restoredSettings?.emergencyFund?.currentAmountCents).toBe(1500000);
  });

  it('migra automaticamente backup antigo v1 (sem tema, painel nem emergência) para v2', async () => {
    await loadFictionalDemoData(testDb);
    const v2Backup = await exportAllDataAsBackup(testDb);
    const legacyV1 = {
      ...v2Backup,
      schemaVersion: 1,
      data: {
        ...v2Backup.data,
        settings: {
          ...v2Backup.data.settings,
          schemaVersion: 1,
        },
      },
    };
    delete (legacyV1.data.settings as { theme?: unknown }).theme;
    delete (legacyV1.data.settings as { chartsLayout?: unknown }).chartsLayout;
    delete (legacyV1.data.settings as { emergencyFund?: unknown }).emergencyFund;

    const validated = parseAndValidateBackupJson(JSON.stringify(legacyV1));
    expect(validated.ok).toBe(true);
    expect(validated.file?.schemaVersion).toBe(2);
    expect(validated.file?.data.settings.theme?.name).toBe('Padrão (Escuro Minimalista)');
    expect(validated.file?.data.settings.chartsLayout?.length).toBeGreaterThan(0);
    expect(validated.file?.data.settings.emergencyFund?.currencyCode).toBe('BRL');
    expect(validated.file?.data.currencyPurchases).toHaveLength(2);
  });

  it('exporta, limpa e importa respostas e resultado do questionário de perfil', async () => {
    await loadFictionalDemoData(testDb);
    const savedAnswers = {
      horizon: 3,
      drop: 2,
      emergency: 3,
      goal: 2,
      experience: 2,
    };
    const savedResult = {
      score: 12,
      maxScore: 15,
      label: 'Tendência Arrojada',
      summary: 'Resumo teste.',
      answeredAt: '2026-12-25T18:30:00.000Z',
    };
    await saveInvestorProfileResult(savedResult, savedAnswers, testDb);

    // Exportar
    const exported = await exportAllDataAsBackup(testDb);
    const json = JSON.stringify(exported);

    // Limpar questionário e limpar tudo
    await clearInvestorProfile(testDb);
    const cleared = await testDb.settings.get('app');
    expect(cleared?.investorProfileResult).toBeNull();
    expect(cleared?.investorProfileAnswers).toEqual({});

    await clearAllData(testDb);

    // Importar de volta
    const validated = parseAndValidateBackupJson(json);
    expect(validated.ok).toBe(true);
    await importBackup(validated.file!, testDb);

    const restored = await testDb.settings.get('app');
    expect(restored?.investorProfileAnswers).toEqual(savedAnswers);
    expect(restored?.investorProfileResult?.label).toBe('Tendência Arrojada');
    expect(restored?.investorProfileResult?.score).toBe(12);
    expect(restored?.investorProfileResult?.answers).toEqual(savedAnswers);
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
    const dividends = await testDb.dividends.toArray();
    const fx = await testDb.currencyPurchases.toArray();

    const csvTx = exportTransactionsToCsv(txs, new Map([['acc_main', 'Conta']]), new Map());
    expect(csvTx.startsWith('\uFEFF')).toBe(true);
    expect(csvTx).toContain('Data;Competência;Tipo');
    expect(csvTx).toContain('\r\n');
    expect(csvTx).toMatch(/;\d+,\d{2};/);

    const csvDebts = exportDebtsToCsv(debts);
    expect(csvDebts.startsWith('\uFEFF')).toBe(true);
    expect(csvDebts).toContain('Devedor;Data;Previsão');

    const csvInv = exportInvestmentsToCsv(assets, new Map());
    expect(csvInv.startsWith('\uFEFF')).toBe(true);
    expect(csvInv).toContain('Faixa;Ativo;Tipo');

    const csvDiv = exportDividendsToCsv(dividends);
    expect(csvDiv.startsWith('\uFEFF')).toBe(true);
    expect(csvDiv).toContain('Data;Mês;Ativo;Valor (R$);Observações');

    const csvFx = exportCurrencyPurchasesToCsv(fx);
    expect(csvFx.startsWith('\uFEFF')).toBe(true);
    expect(csvFx).toContain('Moeda;Data;Quantidade');

    const fakeDate = new Date(2026, 11, 25, 19, 45);
    expect(buildCsvFilename(fakeDate, 'lancamentos')).toBe(
      'financas-dados_lancamentos_2026-12-25_19h45.csv',
    );
    expect(buildCsvFilename(fakeDate, 'dividendos')).toBe(
      'financas-dados_dividendos_2026-12-25_19h45.csv',
    );
  });

  it('criptografa e descriptografa backup com AES-256-GCM e PBKDF2-SHA-256 (600.000 iterações)', async () => {
    await loadFictionalDemoData(testDb);
    const password = 'SenhaSuperForte@2026';

    const encrypted1 = await exportAllDataAsEncryptedBackup(password, testDb);
    const json1 = JSON.stringify(encrypted1);

    expect(encrypted1.app).toBe('financas-pessoais');
    expect(encrypted1.encrypted).toBe(true);
    expect(encrypted1.formatVersion).toBe(BACKUP_CRYPTO_FORMAT_VERSION);
    expect(BACKUP_CRYPTO_FORMAT_VERSION).toBe(2);
    expect(encrypted1.kdf.name).toBe('PBKDF2');
    expect(encrypted1.kdf.hash).toBe('SHA-256');
    expect(encrypted1.kdf.iterations).toBe(BACKUP_CRYPTO_ITERATIONS);
    expect(BACKUP_CRYPTO_ITERATIONS).toBe(600_000);
    expect(encrypted1.cipher.name).toBe('AES-GCM');
    expect(encrypted1.cipher.keyLength).toBe(256);
    expect(encrypted1.cipher.tagLength).toBe(BACKUP_CRYPTO_TAG_BITS);
    expect(base64ByteLen(encrypted1.kdf.salt)).toBe(16);
    expect(base64ByteLen(encrypted1.cipher.iv)).toBe(12);
    expect(base64ByteLen(encrypted1.ciphertext)).toBeGreaterThan(16);
    expect(json1).not.toContain(password);

    // Salt e IV aleatórios geram envelopes diferentes a cada exportação
    const rawBackup = await exportAllDataAsBackup(testDb);
    const encrypted2 = await encryptBackupFile(rawBackup, password);
    expect(encrypted2.kdf.salt).not.toBe(encrypted1.kdf.salt);
    expect(encrypted2.cipher.iv).not.toBe(encrypted1.cipher.iv);
    expect(encrypted2.ciphertext).not.toBe(encrypted1.ciphertext);

    // Inspeção detecta automaticamente como protegido
    const inspected = inspectBackupJsonText(json1);
    expect(inspected.kind).toBe('encrypted');
    if (inspected.kind !== 'encrypted') return;

    // Senha incorreta falha
    const wrongResult = await decryptAndValidateBackup(inspected.envelope, 'senha-errada');
    expect(wrongResult.ok).toBe(false);
    expect(wrongResult.error).toContain('Senha incorreta');

    // Ciphertext adulterado falha
    const tampered = {
      ...inspected.envelope,
      ciphertext:
        inspected.envelope.ciphertext.slice(0, -4) +
        (inspected.envelope.ciphertext.endsWith('AAAA') ? 'BBBB' : 'AAAA'),
    };
    await expect(decryptBackupFile(tampered, password)).rejects.toThrow(/Senha incorreta|corrompido/);

    // Senha correta restaura tudo no banco limpo
    const unlocked = await decryptAndValidateBackup(inspected.envelope, password);
    expect(unlocked.ok).toBe(true);
    await clearAllData(testDb);
    await importBackup(unlocked.file!, testDb);
    const restoredAcc = await testDb.accounts.get('acc_main');
    expect(restoredAcc?.balanceCents).toBe(425000);
    expect(await testDb.currencyPurchases.count()).toBe(2);
  }, 30_000);

  it('inspeciona backup comum antigo (v1) sem senha mantendo compatibilidade', async () => {
    await loadFictionalDemoData(testDb);
    const plain = await exportAllDataAsBackup(testDb);
    const inspected = inspectBackupJsonText(JSON.stringify({ ...plain, schemaVersion: 1 }));
    expect(inspected.kind).toBe('plain');
    if (inspected.kind === 'plain') {
      expect(inspected.validation.ok).toBe(true);
      expect(inspected.validation.file?.schemaVersion).toBe(2);
    }
    expect(inspectBackupJsonText('{quebrado').kind).toBe('invalid');
  });

  it('remove brapiToken do backup sem senha e preserva no backup protegido com senha', async () => {
    await loadFictionalDemoData(testDb);
    const secretToken = 'brapi_token_super_secreto_12345';
    await testDb.settings.update('app', {
      brapiToken: secretToken,
      stockAssistant: {
        defaultMinYieldPercent: 6.5,
        weights: { margin: 40, yield: 30, levelCost: 15, concentration: 15 },
        items: [
          {
            id: 'stk_1',
            ticker: 'BBAS3',
            quantity: 100,
            currentPriceCents: 2500,
            priceUpdatedAt: '2026-12-25T20:00:00.000Z',
            priceSource: 'manual',
            annualDividends: [{ year: 2026, totalPerShareCents: 280 }],
            ttmDividendPerShareCents: 280,
            paymentsPerYear: 8,
            updatedAt: '2026-12-25T20:00:00.000Z',
          },
        ],
      },
    });

    // Backup SEM senha: token removido, ações preservadas
    const plain = await exportAllDataAsBackup(testDb);
    const plainJson = JSON.stringify(plain);
    expect(plainJson).not.toContain(secretToken);
    expect(plain.data.settings.brapiToken).toBeUndefined();
    expect(plain.data.settings.stockAssistant?.items[0].ticker).toBe('BBAS3');

    // Backup COM senha: token preservado dentro do ciphertext
    const enc = await exportAllDataAsEncryptedBackup('trilha-nuvem-farol-42', testDb);
    const encJson = JSON.stringify(enc);
    expect(encJson).not.toContain(secretToken);
    const inspected = inspectBackupJsonText(encJson);
    expect(inspected.kind).toBe('encrypted');
    if (inspected.kind === 'encrypted') {
      const unlocked = await decryptAndValidateBackup(inspected.envelope, 'trilha-nuvem-farol-42');
      expect(unlocked.ok).toBe(true);
      expect(unlocked.file?.data.settings.brapiToken).toBe(secretToken);
      expect(unlocked.file?.data.settings.stockAssistant?.defaultMinYieldPercent).toBe(6.5);
    }
  }, 30_000);

  it('valida força de senha do backup (mínimo 12 chars, bloqueia óbvias e sugere frases-senha fortes)', async () => {
    expect(BACKUP_PASSWORD_MIN_LENGTH).toBe(12);

    // Curta -> fraca e recusada
    const shortEval = evaluateBackupPassword('Abc123!@#');
    expect(shortEval.accepted).toBe(false);
    expect(shortEval.level).toBe('weak');
    expect(shortEval.meetsMinLength).toBe(false);

    // Óbvias com 12+ chars -> fracas e recusadas
    for (const bad of [
      '123456789012',
      'aaaaaaaaaaaa',
      'senha12345678',
      'qwertyuiopas',
      'financas2026',
      'abcabcabcabc',
    ]) {
      const ev = evaluateBackupPassword(bad);
      expect(ev.accepted).toBe(false);
      expect(ev.level).toBe('weak');
      expect(ev.isObvious).toBe(true);
    }

    // Média
    const med = evaluateBackupPassword('casaverde2026');
    expect(med.accepted).toBe(true);
    expect(med.level).toBe('medium');

    // Forte
    const strong = evaluateBackupPassword('trilha-nuvem-farol-42');
    expect(strong.accepted).toBe(true);
    expect(strong.level).toBe('strong');

    // Sugestões geradas são distintas e todas Fortes
    const suggestions = generatePassphraseSuggestions(3);
    expect(suggestions).toHaveLength(3);
    expect(new Set(suggestions).size).toBe(3);
    for (const phrase of suggestions) {
      const ev = evaluateBackupPassword(phrase);
      expect(ev.accepted).toBe(true);
      expect(ev.level).toBe('strong');
      expect(phrase.length).toBeGreaterThanOrEqual(12);
    }

    // encryptBackupFile recusa senha curta/óbvia
    await loadFictionalDemoData(testDb);
    const raw = await exportAllDataAsBackup(testDb);
    await expect(encryptBackupFile(raw, 'curta123')).rejects.toThrow(/12 caracteres/);
    await expect(encryptBackupFile(raw, 'senha12345678')).rejects.toThrow(/óbvia|previsível/);
  });

  it('auditoria criptográfica: AAD na v2, abertura de v1 legado e limites de algoritmo/iterações', async () => {
    await loadFictionalDemoData(testDb);
    const raw = await exportAllDataAsBackup(testDb);
    const pwd = 'trilha-nuvem-farol-42';

    const v2 = await encryptBackupFile(raw, pwd);
    expect(v2.formatVersion).toBe(2);

    // Qualquer adulteração no cabeçalho (AAD) deve falhar na tag GCM
    await expect(
      decryptBackupFile({ ...v2, exportedAt: '2099-01-01T00:00:00.000Z' }, pwd),
    ).rejects.toThrow(/Senha incorreta|corrompido/);
    await expect(
      decryptBackupFile({ ...v2, appVersion: '9.9.9' }, pwd),
    ).rejects.toThrow(/Senha incorreta|corrompido/);
    await expect(
      decryptBackupFile({ ...v2, formatVersion: 1 }, pwd),
    ).rejects.toThrow(/Senha incorreta|corrompido/);

    // Validação estrita de algoritmo, iterações (mín/máx) e tamanhos binários
    expect(
      validateEncryptedBackupEnvelope({ ...v2, kdf: { ...v2.kdf, iterations: BACKUP_CRYPTO_MIN_ITERATIONS - 1 } }).ok,
    ).toBe(false);
    expect(
      validateEncryptedBackupEnvelope({ ...v2, kdf: { ...v2.kdf, iterations: BACKUP_CRYPTO_MAX_ITERATIONS + 1 } }).ok,
    ).toBe(false);
    expect(
      validateEncryptedBackupEnvelope({ ...v2, kdf: { ...v2.kdf, iterations: 600000.5 } }).ok,
    ).toBe(false);
    expect(
      validateEncryptedBackupEnvelope({ ...v2, kdf: { ...v2.kdf, hash: 'SHA-1' } }).ok,
    ).toBe(false);
    expect(
      validateEncryptedBackupEnvelope({ ...v2, cipher: { ...v2.cipher, name: 'AES-CBC' } }).ok,
    ).toBe(false);
    expect(
      validateEncryptedBackupEnvelope({ ...v2, cipher: { ...v2.cipher, keyLength: 128 } }).ok,
    ).toBe(false);
    expect(
      validateEncryptedBackupEnvelope({ ...v2, cipher: { ...v2.cipher, tagLength: 96 } }).ok,
    ).toBe(false);
    expect(
      validateEncryptedBackupEnvelope({ ...v2, cipher: { ...v2.cipher, iv: toBase64(new Uint8Array(8)) } }).ok,
    ).toBe(false);
    expect(
      validateEncryptedBackupEnvelope({ ...v2, kdf: { ...v2.kdf, salt: toBase64(new Uint8Array(8)) } }).ok,
    ).toBe(false);
    expect(
      validateEncryptedBackupEnvelope({ ...v2, ciphertext: toBase64(new Uint8Array(16)) }).ok,
    ).toBe(false);
    expect(validateEncryptedBackupEnvelope({ ...v2, formatVersion: 99 }).ok).toBe(false);

    // Envelope legado inválido é reportado como 'invalid' com motivo claro
    const inspectedBad = inspectBackupJsonText(
      JSON.stringify({ ...v2, kdf: { ...v2.kdf, iterations: 50_000 } }),
    );
    expect(inspectedBad.kind).toBe('invalid');
    if (inspectedBad.kind === 'invalid') {
      expect(inspectedBad.error).toContain('iterações');
    }

    // Compatibilidade retroativa: abre envelope real formatVersion: 1 (sem AAD, senha antiga curta)
    const legacyPwd = 'Teste@2026!';
    const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const enc = new TextEncoder();
    const baseKey = await globalThis.crypto.subtle.importKey(
      'raw',
      enc.encode(legacyPwd),
      'PBKDF2',
      false,
      ['deriveKey'],
    );
    const key = await globalThis.crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: 600_000, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt'],
    );
    const legacyCipher = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      enc.encode(JSON.stringify(raw)),
    );
    const legacyEnvelope = {
      app: 'financas-pessoais' as const,
      encrypted: true as const,
      formatVersion: 1 as const,
      appVersion: '1.2.0',
      exportedAt: raw.exportedAt,
      kdf: {
        name: 'PBKDF2' as const,
        hash: 'SHA-256' as const,
        iterations: 600_000,
        salt: toBase64(salt),
      },
      cipher: {
        name: 'AES-GCM' as const,
        keyLength: 256 as const,
        iv: toBase64(iv),
      },
      ciphertext: toBase64(new Uint8Array(legacyCipher)),
    };
    const inspectedLegacy = inspectBackupJsonText(JSON.stringify(legacyEnvelope));
    expect(inspectedLegacy.kind).toBe('encrypted');
    if (inspectedLegacy.kind === 'encrypted') {
      const unlocked = await decryptAndValidateBackup(inspectedLegacy.envelope, legacyPwd);
      expect(unlocked.ok).toBe(true);
      expect(unlocked.summary?.accounts).toBeGreaterThan(0);
    }
  }, 30_000);

  it('calcula lembrete mensal de backup', () => {
    expect(isBackupReminderDue(null, 30, false)).toBe(false);
    expect(isBackupReminderDue(null, 30, true)).toBe(true);
    expect(isBackupReminderDue('2026-12-20T00:00:00Z', 30, true, '2026-12-25T00:00:00Z')).toBe(false);
    expect(isBackupReminderDue('2026-11-20T00:00:00Z', 30, true, '2026-12-25T00:00:00Z')).toBe(true);
  });

  it('pré-publicação v2.0.0: migra backup v1.0.0, exporta sem senha (sem token) e com senha (AAD) e restaura', async () => {
    expect(APP_VERSION).toBe('2.0.0');
    const filename = buildBackupFilename(APP_VERSION, new Date(2026, 11, 25, 22, 30));
    expect(filename).toBe('financas-backup_2026-12-25_22h30_v2.0.json');

    // 1) Importa backup antigo schemaVersion 1 (v1.0.0) sem campos novos
    const legacyV1 = {
      app: 'financas-pessoais',
      schemaVersion: 1,
      appVersion: '1.0.0',
      exportedAt: '2026-12-01T10:00:00.000Z',
      data: {
        settings: {
          id: 'app',
          schemaVersion: 1,
          lastBackupAt: null,
          backupReminderDays: 30,
          includeTravelInStrategy: false,
          travelStrategyBucket: 'conservative',
        },
        accounts: [
          {
            id: 'acc_old',
            name: 'Conta Antiga v1',
            type: 'checking',
            balanceCents: 123456,
            color: '#D5EBC8',
            archived: false,
            createdAt: '2026-12-01T10:00:00.000Z',
          },
        ],
        cards: [],
        cardStatements: [],
        transactions: [],
        recurringRules: [],
        debts: [],
        investmentStrategy: {
          id: 'strategy',
          buckets: [
            { key: 'conservative', name: 'Conservador', description: '', targetPercent: 70 },
            { key: 'moderate', name: 'Médio', description: '', targetPercent: 20 },
            { key: 'risk', name: 'Risco', description: '', targetPercent: 10 },
          ],
          updatedAt: '2026-12-01T10:00:00.000Z',
        },
        investmentAssets: [],
        dividends: [],
        currencies: [],
        currencyPurchases: [],
        travelGoals: [],
      },
    };
    const inspectedV1 = inspectBackupJsonText(JSON.stringify(legacyV1));
    expect(inspectedV1.kind).toBe('plain');
    if (inspectedV1.kind === 'plain') {
      expect(inspectedV1.validation.ok).toBe(true);
      await importBackup(inspectedV1.validation.file!, testDb);
    }
    expect((await testDb.accounts.get('acc_old'))?.balanceCents).toBe(123456);
    expect((await testDb.settings.get('app'))?.helpTooltips).toEqual({
      enabled: true,
      lockDelayMs: 1500,
    });

    // Salva token local fictício + preferência de ajuda
    const demoToken = 'token-local-ficticio-teste';
    await testDb.settings.update('app', {
      brapiToken: demoToken,
      helpTooltips: { enabled: true, lockDelayMs: 2500 },
    });

    // 2) Exporta SEM senha -> v2.0.0 e SEM token
    const plainExport = await exportAllDataAsBackup(testDb);
    expect(plainExport.appVersion).toBe('2.0.0');
    expect(plainExport.data.settings.brapiToken).toBeUndefined();
    expect(plainExport.data.settings.helpTooltips?.lockDelayMs).toBe(2500);

    // 3) Exporta COM senha -> formatVersion 2 (AAD), v2.0.0 e COM token cifrado
    const encExport = await exportAllDataAsEncryptedBackup('trilha-nuvem-farol-42', testDb);
    expect(encExport.formatVersion).toBe(2);
    expect(encExport.appVersion).toBe('2.0.0');
    expect(JSON.stringify(encExport)).not.toContain(demoToken);

    // 4) Limpa banco, descriptografa e reimporta
    await clearAllData(testDb);
    const unlocked = await decryptAndValidateBackup(encExport, 'trilha-nuvem-farol-42');
    expect(unlocked.ok).toBe(true);
    await importBackup(unlocked.file!, testDb);
    expect((await testDb.accounts.get('acc_old'))?.balanceCents).toBe(123456);
    expect((await testDb.settings.get('app'))?.brapiToken).toBe(demoToken);
    expect((await testDb.settings.get('app'))?.helpTooltips?.lockDelayMs).toBe(2500);
  }, 30_000);

  it('sinaliza hasBrapiToken, preserva token local em backup sem senha e restaura/substitui em backup criptografado', async () => {
    await loadFictionalDemoData(testDb);
    const initialToken = 'token-local-inicial-111';
    const encryptedToken = 'token-restaurado-enc-999';
    const password = 'trilha-nuvem-farol-42';

    await testDb.settings.update('app', { brapiToken: initialToken });

    // Backup sem senha não inclui token e marca hasBrapiToken = false
    const plainExport = await exportAllDataAsBackup(testDb);
    const plainValidation = parseAndValidateBackupJson(JSON.stringify(plainExport));
    expect(plainValidation.ok).toBe(true);
    expect(plainValidation.summary?.hasBrapiToken).toBe(false);

    // Importar backup sem senha preserva o token local já salvo no aparelho
    await importBackup(plainValidation.file!, testDb);
    expect((await testDb.settings.get('app'))?.brapiToken).toBe(initialToken);

    // Backup criptografado com outro token
    await testDb.settings.update('app', { brapiToken: encryptedToken });
    const encExport = await exportAllDataAsEncryptedBackup(password, testDb);

    // Volta o aparelho para o token inicial e importa o backup criptografado
    await testDb.settings.update('app', { brapiToken: initialToken });
    const unlocked = await decryptAndValidateBackup(encExport, password);
    expect(unlocked.ok).toBe(true);
    expect(unlocked.summary?.hasBrapiToken).toBe(true);

    await importBackup(unlocked.file!, testDb);
    expect((await testDb.settings.get('app'))?.brapiToken).toBe(encryptedToken);

    // Em banco limpo, o backup criptografado também restaura o token
    await clearAllData(testDb);
    expect((await testDb.settings.get('app'))?.brapiToken).toBeUndefined();
    await importBackup(unlocked.file!, testDb);
    expect((await testDb.settings.get('app'))?.brapiToken).toBe(encryptedToken);

    // Backup sem senha com opt-in explícito inclui e restaura o token em banco limpo
    const plainWithToken = await exportAllDataAsBackup(testDb, { includeBrapiToken: true });
    const plainWithTokenVal = parseAndValidateBackupJson(JSON.stringify(plainWithToken));
    expect(plainWithTokenVal.ok).toBe(true);
    expect(plainWithTokenVal.summary?.hasBrapiToken).toBe(true);
    await clearAllData(testDb);
    await importBackup(plainWithTokenVal.file!, testDb);
    expect((await testDb.settings.get('app'))?.brapiToken).toBe(encryptedToken);
  }, 30_000);
});
