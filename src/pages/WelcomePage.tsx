import { AlertCircle, ArrowRight, Lock, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  decryptAndValidateBackup,
  importBackup,
  inspectBackupJsonText,
} from '../db/backupService';
import { startFromScratch } from '../db/database';
import { BACKUP_SCHEMA_VERSION, type BackupValidationResult } from '../domain/backup';
import type { EncryptedBackupFile } from '../domain/backupCrypto';
import { formatDateBR } from '../domain/money';
import { APP_VERSION } from '../domain/version';

interface WelcomePageProps {
  onEnterApp: (message?: string) => void;
}

export function WelcomePage({ onEnterApp }: WelcomePageProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [starting, setStarting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [decrypting, setDecrypting] = useState(false);
  const [validation, setValidation] = useState<BackupValidationResult | null>(null);
  const [pendingEncrypted, setPendingEncrypted] = useState<{
    envelope: EncryptedBackupFile;
    exportedAt: string;
    appVersion?: string;
  } | null>(null);
  const [decryptPassword, setDecryptPassword] = useState('');
  const [decryptError, setDecryptError] = useState<string | null>(null);

  function resetImportState() {
    setValidation(null);
    setPendingEncrypted(null);
    setDecryptPassword('');
    setDecryptError(null);
  }

  async function handleStartFresh() {
    setStarting(true);
    try {
      await startFromScratch();
      onEnterApp('Bem-vindo! Seu app está pronto para começar do zero.');
    } finally {
      setStarting(false);
    }
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    resetImportState();
    try {
      const text = await file.text();
      const inspected = inspectBackupJsonText(text);
      if (inspected.kind === 'encrypted') {
        setPendingEncrypted({
          envelope: inspected.envelope,
          exportedAt: inspected.exportedAt,
          appVersion: inspected.appVersion,
        });
      } else if (inspected.kind === 'plain') {
        setValidation(inspected.validation);
      } else {
        setValidation({ ok: false, error: inspected.error });
      }
    } catch {
      setValidation({
        ok: false,
        error: 'Não foi possível ler o arquivo selecionado. Tente escolher outro arquivo .json.',
      });
    }
    e.target.value = '';
  }

  async function handleUnlockEncrypted(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingEncrypted) return;
    if (!decryptPassword) {
      setDecryptError('Digite a senha para desbloquear o backup.');
      return;
    }
    setDecrypting(true);
    setDecryptError(null);
    try {
      const result = await decryptAndValidateBackup(pendingEncrypted.envelope, decryptPassword);
      if (!result.ok) {
        setDecryptError(result.error ?? 'Senha incorreta ou arquivo de backup corrompido.');
      } else {
        setPendingEncrypted(null);
        setDecryptPassword('');
        setDecryptError(null);
        setValidation(result);
      }
    } finally {
      setDecrypting(false);
    }
  }

  async function handleConfirmImport() {
    if (!validation?.ok || !validation.file) return;
    setImporting(true);
    try {
      await importBackup(validation.file);
      resetImportState();
      onEnterApp('Backup importado com sucesso! Seus dados foram restaurados.');
    } catch (err) {
      setValidation({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao importar o backup.',
      });
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="welcome-shell">
      <div className="welcome-card">
        <div className="welcome-hero">
          <div className="welcome-badge-row">
            <div className="brand-icon" style={{ width: 46, height: 46, borderRadius: 15, fontSize: 18 }}>
              R$
            </div>
            <span className="welcome-version">v{APP_VERSION}</span>
          </div>
          <h1>Finanças Pessoais</h1>
          <p>
            Seu controle financeiro simples, privado e 100% no seu aparelho.
          </p>
        </div>

        <div className="welcome-body">
          {pendingEncrypted ? (
            <form className="form-stack" onSubmit={(e) => void handleUnlockEncrypted(e)}>
              <div className="alert alert-lilac">
                <Lock size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>Este backup está protegido por senha</strong>
                  <div className="text-xs mt-1">
                    Exportado em {formatDateBR(pendingEncrypted.exportedAt)}
                    {pendingEncrypted.appVersion ? ` • v${pendingEncrypted.appVersion}` : ''} • AES-256-GCM
                  </div>
                </div>
              </div>

              <div className="field">
                <label htmlFor="welcome-backup-password">Senha do backup</label>
                <input
                  id="welcome-backup-password"
                  type="password"
                  className="input"
                  autoComplete="current-password"
                  placeholder="Digite a senha usada na exportação"
                  value={decryptPassword}
                  onChange={(e) => {
                    setDecryptPassword(e.target.value);
                    if (decryptError) setDecryptError(null);
                  }}
                />
              </div>

              {decryptError && (
                <div className="alert alert-danger" role="alert">
                  <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{decryptError}</span>
                </div>
              )}

              <button
                type="submit"
                className="btn btn-primary welcome-btn"
                disabled={decrypting}
              >
                {decrypting ? 'Desbloqueando...' : 'Desbloquear backup'}
              </button>
              <button
                type="button"
                className="btn"
                disabled={decrypting}
                onClick={resetImportState}
              >
                Voltar à tela de entrada
              </button>
            </form>
          ) : !validation ? (
            <>
              <button
                type="button"
                className="btn btn-primary welcome-btn"
                disabled={starting}
                onClick={() => void handleStartFresh()}
              >
                <span>{starting ? 'Preparando...' : 'Começar do zero'}</span>
                <ArrowRight size={18} />
              </button>

              <button
                type="button"
                className="btn welcome-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={18} />
                <span>Importar backup (JSON)</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                style={{ display: 'none' }}
                onChange={handleFileSelected}
              />

              <p className="text-xs text-muted" style={{ textAlign: 'center', margin: '4px 0 0' }}>
                Nenhum dado é enviado para a internet. Você pode começar vazio ou restaurar um backup anterior (com ou sem senha).
              </p>
            </>
          ) : !validation.ok ? (
            <div className="form-stack">
              <div className="alert alert-danger" role="alert">
                <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>Arquivo inválido</strong>
                  <div className="text-xs mt-1">{validation.error}</div>
                </div>
              </div>
              <button
                type="button"
                className="btn welcome-btn"
                onClick={resetImportState}
              >
                Voltar à tela de entrada
              </button>
            </div>
          ) : validation.summary ? (
            <div className="form-stack">
              <div className="alert alert-success">
                <span>
                  Backup válido! Confira o resumo antes de abrir o app.
                </span>
              </div>

              <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                <div className="row-between text-xs mb-2">
                  <span>
                    Data: <strong>{formatDateBR(validation.summary.exportedAt)}</strong>
                  </span>
                  <span>
                    Versão:{' '}
                    <strong>
                      {validation.summary.appVersion
                        ? `v${validation.summary.appVersion}`
                        : `esquema v${validation.summary.sourceSchemaVersion}`}
                    </strong>
                  </span>
                </div>
                {validation.summary.sourceSchemaVersion < BACKUP_SCHEMA_VERSION && (
                  <div className="text-xs text-warning mb-2">
                    Backup de versão anterior (esquema v{validation.summary.sourceSchemaVersion}) — será migrado automaticamente para v{BACKUP_SCHEMA_VERSION}.
                  </div>
                )}
                <div className="grid-2 text-xs">
                  <span>Contas/caixinhas: <strong>{validation.summary.accounts}</strong></span>
                  <span>Cartões: <strong>{validation.summary.cards}</strong></span>
                  <span>Lançamentos: <strong>{validation.summary.transactions}</strong></span>
                  <span>Despesas/rec. fixas: <strong>{validation.summary.recurringRules}</strong></span>
                  <span>Dívidas: <strong>{validation.summary.debts}</strong></span>
                  <span>Ativos: <strong>{validation.summary.investmentAssets}</strong></span>
                  <span>Dividendos: <strong>{validation.summary.dividends}</strong></span>
                  <span>Compras moeda: <strong>{validation.summary.currencyPurchases}</strong></span>
                  <span>Metas viagem: <strong>{validation.summary.travelGoals}</strong></span>
                  <span>Estratégia: <strong>{validation.summary.hasStrategy ? 'Definida' : 'Em branco'}</strong></span>
                  <span>
                    Token brapi.dev: <strong>{validation.summary.hasBrapiToken ? 'Incluído' : 'Não incluído'}</strong>
                  </span>
                </div>
              </div>

              <button
                type="button"
                className="btn btn-primary welcome-btn"
                disabled={importing}
                onClick={() => void handleConfirmImport()}
              >
                {importing ? 'Importando...' : 'Confirmar e abrir app'}
              </button>
              <button
                type="button"
                className="btn"
                disabled={importing}
                onClick={resetImportState}
              >
                Voltar
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
