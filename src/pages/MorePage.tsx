import {
  AlertTriangle,
  CheckCircle2,
  CreditCard as CreditCardIcon,
  Database,
  Download,
  Eye,
  EyeOff,
  HelpCircle,
  Lock,
  Palette,
  PiggyBank,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Smartphone,
  Trash2,
  Unlock,
  Upload,
  Wallet,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { HelpCardButton } from '../components/HelpTooltip';
import { Modal } from '../components/Modal';
import { SwitchRow } from '../components/Toast';
import {
  applyTheme,
  archiveAccount,
  archiveCard,
  resetThemeToDefault,
  saveAccount,
  saveCard,
  updateSettings,
} from '../db/actions';
import {
  decryptAndValidateBackup,
  exportAllDataAsBackup,
  exportAllDataAsEncryptedBackup,
  importBackup,
  inspectBackupJsonText,
  triggerFileDownload,
} from '../db/backupService';
import type { EncryptedBackupFile } from '../domain/backupCrypto';
import {
  buildBackupFilename,
  buildCsvFilename,
  buildThemeFilename,
} from '../domain/exportNames';
import { clearAllData, loadFictionalDemoData } from '../db/sampleData';
import {
  exportCurrencyPurchasesToCsv,
  exportDebtsToCsv,
  exportDividendsToCsv,
  exportInvestmentsToCsv,
  exportTransactionsToCsv,
  type BackupValidationResult,
} from '../domain/backup';
import {
  formatBRL,
  formatCentsForInput,
  formatDateBR,
  parseMoneyInputToCents,
} from '../domain/money';
import {
  HOME_CARD_OPTIONS,
  THEME_FONT_OPTIONS,
  themeToCssVariables,
  validateThemeInput,
  type ThemeValidationResult,
} from '../domain/theme';
import { APP_VERSION } from '../domain/version';
import {
  BACKUP_PASSWORD_MIN_LENGTH,
  evaluateBackupPassword,
  generatePassphraseSuggestions,
} from '../domain/passwordStrength';
import type {
  Account,
  AppSettings,
  AppTheme,
  CreditCard,
  CurrencyPurchase,
  Debt,
  DividendRecord,
  InvestmentAsset,
  InvestmentStrategy,
  Transaction,
} from '../domain/types';

interface MorePageProps {
  settings: AppSettings;
  activeTheme: AppTheme;
  accounts: Account[];
  cards: CreditCard[];
  transactions: Transaction[];
  debts: Debt[];
  strategy: InvestmentStrategy;
  assets: InvestmentAsset[];
  dividends?: DividendRecord[];
  currencyPurchases: CurrencyPurchase[];
  checkingUpdate: boolean;
  onCheckUpdate: () => Promise<void>;
  onAfterClearAll?: () => void;
  onNotify: (msg: string) => void;
}

export function MorePage({
  settings,
  activeTheme,
  accounts,
  cards,
  transactions,
  debts,
  strategy,
  assets,
  dividends = [],
  currencyPurchases,
  checkingUpdate,
  onCheckUpdate,
  onAfterClearAll,
  onNotify,
}: MorePageProps) {
  const activeAccounts = useMemo(() => accounts.filter((a) => !a.archived), [accounts]);
  const activeCards = useMemo(() => cards.filter((c) => !c.archived), [cards]);

  // Modal Conta/Caixinha
  const [accModalOpen, setAccModalOpen] = useState(false);
  const [editingAcc, setEditingAcc] = useState<Account | null>(null);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<'checking' | 'box'>('box');
  const [accBalance, setAccBalance] = useState('');
  const [accGoal, setAccGoal] = useState('');

  // Modal Cartão
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<CreditCard | null>(null);
  const [cardName, setCardName] = useState('');
  const [cardClosing, setCardClosing] = useState('22');
  const [cardDue, setCardDue] = useState('5');
  const [cardPayRule, setCardPayRule] = useState<'due_date' | 'first_business_day'>('first_business_day');
  const [cardDefaultAcc, setCardDefaultAcc] = useState(activeAccounts[0]?.id ?? '');

  // Exportação e Importação JSON de Backup (com ou sem senha)
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportProtected, setExportProtected] = useState(false);
  const [exportPassword, setExportPassword] = useState('');
  const [exportPasswordConfirm, setExportPasswordConfirm] = useState('');
  const [showExportPassword, setShowExportPassword] = useState(false);
  const [passphraseIdeas, setPassphraseIdeas] = useState<string[]>([]);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [includeTokenInPlainBackup, setIncludeTokenInPlainBackup] = useState(false);
  const [plainTokenConfirmOpen, setPlainTokenConfirmOpen] = useState(false);

  const exportPwdEval = useMemo(
    () => evaluateBackupPassword(exportPassword),
    [exportPassword],
  );

  const [pendingImport, setPendingImport] = useState<BackupValidationResult | null>(null);
  const [pendingEncrypted, setPendingEncrypted] = useState<{
    envelope: EncryptedBackupFile;
    exportedAt: string;
    appVersion?: string;
  } | null>(null);
  const [importPassword, setImportPassword] = useState('');
  const [importDecryptError, setImportDecryptError] = useState<string | null>(null);
  const [decryptingImport, setDecryptingImport] = useState(false);

  // Importação JSON de Tema
  const themeInputRef = useRef<HTMLInputElement>(null);
  const [pendingTheme, setPendingTheme] = useState<ThemeValidationResult | null>(null);

  // Integração opcional brapi.dev (token salvo somente localmente)
  const [brapiTokenInput, setBrapiTokenInput] = useState(settings.brapiToken ?? '');
  const [showBrapiToken, setShowBrapiToken] = useState(false);

  useEffect(() => {
    setBrapiTokenInput(settings.brapiToken ?? '');
  }, [settings.brapiToken]);

  function openNewAccount(type: 'checking' | 'box') {
    setEditingAcc(null);
    setAccName('');
    setAccType(type);
    setAccBalance('');
    setAccGoal('');
    setAccModalOpen(true);
  }

  function openEditAccount(acc: Account) {
    setEditingAcc(acc);
    setAccName(acc.name);
    setAccType(acc.type);
    setAccBalance(formatCentsForInput(acc.balanceCents));
    setAccGoal(acc.goalCents ? formatCentsForInput(acc.goalCents) : '');
    setAccModalOpen(true);
  }

  async function handleSaveAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!accName.trim()) return;
    await saveAccount({
      id: editingAcc?.id,
      name: accName,
      type: accType,
      balanceCents: parseMoneyInputToCents(accBalance),
      goalCents: accGoal ? parseMoneyInputToCents(accGoal) : undefined,
      color: accType === 'box' ? '#F3F0B5' : '#D5EBC8',
    });
    setAccModalOpen(false);
    onNotify(editingAcc ? 'Conta/caixinha atualizada.' : 'Conta/caixinha criada.');
  }

  function openNewCard() {
    setEditingCard(null);
    setCardName('');
    setCardClosing('22');
    setCardDue('5');
    setCardPayRule('first_business_day');
    setCardDefaultAcc(activeAccounts[0]?.id ?? '');
    setCardModalOpen(true);
  }

  function openEditCard(card: CreditCard) {
    setEditingCard(card);
    setCardName(card.name);
    setCardClosing(String(card.closingDay));
    setCardDue(String(card.dueDay));
    setCardPayRule(card.payRule);
    setCardDefaultAcc(card.defaultAccountId ?? activeAccounts[0]?.id ?? '');
    setCardModalOpen(true);
  }

  async function handleSaveCard(e: React.FormEvent) {
    e.preventDefault();
    if (!cardName.trim()) return;
    await saveCard({
      id: editingCard?.id,
      name: cardName,
      closingDay: Number(cardClosing) || 22,
      dueDay: Number(cardDue) || 5,
      payRule: cardPayRule,
      defaultAccountId: cardDefaultAcc,
    });
    setCardModalOpen(false);
    onNotify(editingCard ? 'Cartão atualizado.' : 'Cartão cadastrado.');
  }

  function openExportModal() {
    setExportProtected(false);
    setExportPassword('');
    setExportPasswordConfirm('');
    setShowExportPassword(false);
    setPassphraseIdeas(generatePassphraseSuggestions(3));
    setExportError(null);
    setIncludeTokenInPlainBackup(false);
    setPlainTokenConfirmOpen(false);
    setExportModalOpen(true);
  }

  function closeExportModal() {
    setExportModalOpen(false);
    setExportPassword('');
    setExportPasswordConfirm('');
    setShowExportPassword(false);
    setPassphraseIdeas([]);
    setExportError(null);
    setIncludeTokenInPlainBackup(false);
    setPlainTokenConfirmOpen(false);
  }

  function closeImportModal() {
    setPendingImport(null);
    setPendingEncrypted(null);
    setImportPassword('');
    setImportDecryptError(null);
  }

  async function runPlainExport(includeBrapiToken: boolean) {
    setExportError(null);
    setExporting(true);
    try {
      const filename = buildBackupFilename(APP_VERSION);
      const backup = await exportAllDataAsBackup(undefined, { includeBrapiToken });
      triggerFileDownload(
        JSON.stringify(backup, null, 2),
        filename,
        'application/json;charset=utf-8',
      );
      closeExportModal();
      onNotify(
        includeBrapiToken
          ? `Backup sem senha exportado (com token brapi.dev): ${filename}`
          : `Backup exportado: ${filename}`,
      );
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Erro ao exportar backup.');
    } finally {
      setExporting(false);
    }
  }

  async function handleConfirmExportJson(e: React.FormEvent) {
    e.preventDefault();
    setExportError(null);

    if (!exportProtected) {
      if (settings.brapiToken && includeTokenInPlainBackup && !plainTokenConfirmOpen) {
        setPlainTokenConfirmOpen(true);
        return;
      }
      await runPlainExport(false);
      return;
    }

    if (!exportPwdEval.accepted) {
      setExportError(
        exportPwdEval.rejectionReason ?? 'Escolha uma senha mais forte para proteger o backup.',
      );
      return;
    }
    if (exportPassword !== exportPasswordConfirm) {
      setExportError('As senhas não coincidem.');
      return;
    }

    setExporting(true);
    try {
      const filename = buildBackupFilename(APP_VERSION);
      const pwd = exportPassword;
      const encrypted = await exportAllDataAsEncryptedBackup(pwd);
      setExportPassword('');
      setExportPasswordConfirm('');
      triggerFileDownload(
        JSON.stringify(encrypted, null, 2),
        filename,
        'application/json;charset=utf-8',
      );
      closeExportModal();
      onNotify(`Backup protegido exportado (AES-256-GCM): ${filename}`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Erro ao exportar backup.');
    } finally {
      setExporting(false);
    }
  }

  function handleExportCsv(kind: 'transactions' | 'debts' | 'investments' | 'dividends' | 'currencies') {
    const sectionMap: Record<typeof kind, string> = {
      transactions: 'lancamentos',
      debts: 'dividas',
      investments: 'investimentos',
      dividends: 'dividendos',
      currencies: 'moedas',
    };
    const filename = buildCsvFilename(new Date(), sectionMap[kind]);
    if (kind === 'transactions') {
      const accNames = new Map(accounts.map((a) => [a.id, a.name]));
      const cardNames = new Map(cards.map((c) => [c.id, c.name]));
      triggerFileDownload(
        exportTransactionsToCsv(transactions, accNames, cardNames),
        filename,
        'text/csv;charset=utf-8',
      );
    } else if (kind === 'debts') {
      triggerFileDownload(exportDebtsToCsv(debts), filename, 'text/csv;charset=utf-8');
    } else if (kind === 'investments') {
      const bNames = new Map(strategy.buckets.map((b) => [b.key, b.name]));
      triggerFileDownload(
        exportInvestmentsToCsv(assets, bNames),
        filename,
        'text/csv;charset=utf-8',
      );
    } else if (kind === 'dividends') {
      triggerFileDownload(
        exportDividendsToCsv(dividends),
        filename,
        'text/csv;charset=utf-8',
      );
    } else {
      triggerFileDownload(
        exportCurrencyPurchasesToCsv(currencyPurchases),
        filename,
        'text/csv;charset=utf-8',
      );
    }
    onNotify(`CSV exportado: ${filename}`);
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    closeImportModal();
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
        setPendingImport(inspected.validation);
      } else {
        setPendingImport({ ok: false, error: inspected.error });
      }
    } catch {
      setPendingImport({ ok: false, error: 'Não foi possível ler o arquivo selecionado.' });
    }
    e.target.value = '';
  }

  async function handleUnlockEncryptedImport(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingEncrypted) return;
    if (!importPassword) {
      setImportDecryptError('Digite a senha para desbloquear o backup.');
      return;
    }
    setDecryptingImport(true);
    setImportDecryptError(null);
    try {
      const result = await decryptAndValidateBackup(pendingEncrypted.envelope, importPassword);
      if (!result.ok) {
        setImportDecryptError(result.error ?? 'Senha incorreta ou arquivo de backup corrompido.');
      } else {
        setPendingEncrypted(null);
        setImportPassword('');
        setImportDecryptError(null);
        setPendingImport(result);
      }
    } finally {
      setDecryptingImport(false);
    }
  }

  async function handleConfirmImport() {
    if (!pendingImport?.ok || !pendingImport.file) return;
    await importBackup(pendingImport.file);
    closeImportModal();
    onNotify('Backup importado com sucesso.');
  }

  async function handleThemeFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const result = validateThemeInput(text);
    setPendingTheme(result);
    e.target.value = '';
  }

  function handleExportCurrentTheme() {
    const filename = buildThemeFilename(activeTheme.name);
    triggerFileDownload(
      JSON.stringify(activeTheme, null, 2),
      filename,
      'application/json;charset=utf-8',
    );
    onNotify(`Tema exportado: ${filename}`);
  }

  async function handleApplyPendingTheme() {
    if (!pendingTheme?.ok || !pendingTheme.theme) return;
    try {
      await applyTheme(pendingTheme.theme);
      setPendingTheme(null);
      onNotify(`Tema "${pendingTheme.theme.name}" aplicado. Seus dados financeiros não foram alterados.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Não foi possível aplicar o tema.');
    }
  }

  const fontLabel =
    THEME_FONT_OPTIONS.find((f) => f.id === activeTheme.font)?.label ?? activeTheme.font;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-page)' }}>
      <header className="page-header">
        <div>
          <span className="card-label">Aparência, contas, cartões e backup</span>
          <h1>Mais</h1>
        </div>
        <span className="badge badge-green">v{APP_VERSION}</span>
      </header>

      {/* Aparência / Temas Importáveis */}
      <section className="card" aria-label="Aparência e temas">
        <div className="card-header" style={{ flexWrap: 'wrap' }}>
          <div>
            <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Palette size={17} style={{ color: 'var(--accent-lilac)' }} />
              Aparência (Temas JSON)
            </h2>
            <span className="card-label">
              Tema ativo: <strong>{activeTheme.name}</strong> • Fonte offline: {fontLabel}
            </span>
          </div>
        </div>

        <p className="text-xs text-muted" style={{ marginTop: 0 }}>
          Importe um arquivo JSON para personalizar cores, gráficos, degradês, arredondamento, espaçamento, fonte offline e ordem/visibilidade dos cards do Início. Temas <strong>nunca alteram nem apagam seus dados financeiros</strong>.
        </p>

        <div className="row-wrap">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => themeInputRef.current?.click()}
          >
            <Upload size={15} />
            <span>Importar tema</span>
          </button>
          <button type="button" className="btn" onClick={handleExportCurrentTheme}>
            <Download size={15} />
            <span>Exportar tema atual</span>
          </button>
          <button
            type="button"
            className="btn"
            onClick={async () => {
              await resetThemeToDefault();
              onNotify('Tema padrão restaurado.');
            }}
          >
            <RotateCcw size={15} />
            <span>Restaurar padrão</span>
          </button>
          <input
            ref={themeInputRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={handleThemeFileSelected}
          />
        </div>
      </section>

      {/* Caixas de ajuda (estilo Victoria 3) */}
      <section className="card" aria-label="Caixas de ajuda">
        <div className="card-header">
          <div>
            <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <HelpCircle size={17} style={{ color: 'var(--accent-lilac)' }} />
              Caixas de ajuda
            </h2>
            <span className="card-label">
              No PC: passe o mouse sobre termos sublinhados para abrir e travar • No celular: toque no botão ?
            </span>
          </div>
        </div>

        {(() => {
          const helpEnabled = settings.helpTooltips?.enabled !== false;
          const helpLockMs = Math.max(
            300,
            Math.min(5000, Math.round(settings.helpTooltips?.lockDelayMs ?? 1500)),
          );
          const helpLockSec = (helpLockMs / 1000).toFixed(1).replace('.', ',');
          return (
            <SwitchRow
              label="Ativar caixas de ajuda"
              description="Mostra explicações, fórmulas e exemplos com seus números (em expansão — iniciado na Reserva de Emergência)."
              checked={helpEnabled}
              onChange={(next) => {
                void updateSettings({
                  helpTooltips: { enabled: next, lockDelayMs: helpLockMs },
                });
                onNotify(next ? 'Caixas de ajuda ativadas.' : 'Caixas de ajuda desativadas.');
              }}
              extra={
                <div className="form-stack mt-2" style={{ gap: 8 }}>
                  <span className="text-xs text-muted">
                    Tempo para travar a caixa no PC: <strong>{helpLockSec} s</strong>
                  </span>
                  <div className="row-wrap" style={{ gap: 6 }}>
                    {[800, 1500, 2500, 4000].map((ms) => (
                      <button
                        key={ms}
                        type="button"
                        aria-pressed={helpLockMs === ms}
                        className={`btn btn-sm ${helpLockMs === ms ? 'btn-primary' : ''}`}
                        onClick={() => {
                          void updateSettings({
                            helpTooltips: { enabled: true, lockDelayMs: ms },
                          });
                          onNotify(
                            `Tempo de travamento definido para ${(ms / 1000).toFixed(1).replace('.', ',')} s.`,
                          );
                        }}
                      >
                        {(ms / 1000).toFixed(1).replace('.', ',')} s
                        {ms === 1500 ? ' (padrão)' : ''}
                      </button>
                    ))}
                  </div>
                  <div className="field" style={{ maxWidth: 180 }}>
                    <label htmlFor="help-lock-seconds">Outro tempo (0,5 a 5,0 s)</label>
                    <input
                      id="help-lock-seconds"
                      className="input input-money"
                      type="number"
                      min={0.5}
                      max={5}
                      step={0.1}
                      value={(helpLockMs / 1000).toFixed(1)}
                      onChange={(e) => {
                        const sec = Number(e.target.value.replace(',', '.'));
                        if (!Number.isFinite(sec)) return;
                        const ms = Math.max(500, Math.min(5000, Math.round(sec * 1000)));
                        void updateSettings({
                          helpTooltips: { enabled: true, lockDelayMs: ms },
                        });
                      }}
                    />
                  </div>
                </div>
              }
            />
          );
        })()}
      </section>

      <div className="grid-split">
        {/* Contas e Caixinhas */}
        <section className="card">
          <div className="card-header">
            <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Wallet size={17} style={{ color: 'var(--accent-green)' }} />
              Conta e Caixinhas
            </h2>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => openNewAccount('box')}
            >
              <Plus size={15} /> Caixinha
            </button>
          </div>
          <div className="list-stack">
            {activeAccounts.map((acc) => (
              <div key={acc.id} className="list-item">
                <div className="list-item-main">
                  <div className="list-item-title">
                    {acc.type === 'box' ? <PiggyBank size={14} /> : <Wallet size={14} />}
                    <span>{acc.name}</span>
                    <span className="badge">{acc.type === 'box' ? 'Caixinha' : 'Conta'}</span>
                  </div>
                  {acc.goalCents ? (
                    <div className="list-item-meta">Meta: {formatBRL(acc.goalCents)}</div>
                  ) : null}
                </div>
                <div className="list-item-end">
                  <strong className="font-mono-num">{formatBRL(acc.balanceCents)}</strong>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => openEditAccount(acc)}
                  >
                    Editar
                  </button>
                  {acc.type === 'box' && (
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 30, height: 30 }}
                      onClick={async () => {
                        if (window.confirm(`Arquivar caixinha "${acc.name}"?`)) {
                          await archiveAccount(acc.id);
                          onNotify('Caixinha arquivada.');
                        }
                      }}
                    >
                      <Trash2 size={13} className="text-danger" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Cartões */}
        <section className="card">
          <div className="card-header">
            <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <CreditCardIcon size={17} style={{ color: 'var(--accent-lilac)' }} />
              Cartões de crédito
            </h2>
            <button type="button" className="btn btn-primary btn-sm" onClick={openNewCard}>
              <Plus size={15} /> Cartão
            </button>
          </div>
          {activeCards.length === 0 ? (
            <div className="empty-state">Nenhum cartão cadastrado ainda.</div>
          ) : (
            <div className="list-stack">
              {activeCards.map((card) => (
                <div key={card.id} className="list-item">
                  <div className="list-item-main">
                    <div className="list-item-title">{card.name}</div>
                    <div className="list-item-meta">
                      Fecha dia {card.closingDay} • Vence dia {card.dueDay} •{' '}
                      {card.payRule === 'first_business_day'
                        ? '1º dia útil (feriados BR)'
                        : 'No vencimento'}
                    </div>
                  </div>
                  <div className="list-item-end">
                    <button type="button" className="btn btn-sm" onClick={() => openEditCard(card)}>
                      Editar
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 30, height: 30 }}
                      onClick={async () => {
                        if (window.confirm(`Arquivar cartão "${card.name}"?`)) {
                          await archiveCard(card.id);
                          onNotify('Cartão arquivado.');
                        }
                      }}
                    >
                      <Trash2 size={13} className="text-danger" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Central de Backup e Dados */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Database size={17} style={{ color: 'var(--accent-yellow)' }} />
              Dados e Backup (IndexedDB local)
            </h2>
            <span className="card-label">
              Último backup:{' '}
              {settings.lastBackupAt ? formatDateBR(settings.lastBackupAt) : 'nunca realizado'}
            </span>
          </div>
          <div className="row-wrap">
            <label className="text-xs text-muted" htmlFor="reminder-days">
              Lembrete a cada:
            </label>
            <select
              id="reminder-days"
              className="select"
              style={{ width: 120 }}
              value={settings.backupReminderDays}
              onChange={async (e) => {
                await updateSettings({ backupReminderDays: Number(e.target.value) });
                onNotify('Preferência de lembrete atualizada.');
              }}
            >
              <option value={15}>15 dias</option>
              <option value={30}>30 dias</option>
              <option value={60}>60 dias</option>
              <option value={0}>Desativado</option>
            </select>
            <HelpCardButton topicId="backup_criptografia" label="Ajuda sobre backup e criptografia" />
          </div>
        </div>

        <div className="row-wrap">
          <button type="button" className="btn btn-primary" onClick={openExportModal}>
            <Download size={16} />
            <span>Exportar backup JSON completo</span>
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={16} />
            <span>Importar JSON</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={handleFileSelected}
          />
        </div>

        <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
          <span className="card-label mb-2" style={{ display: 'block' }}>
            Exportar planilhas CSV (Excel e Power BI — UTF-8 com BOM, &quot;;&quot; e vírgula decimal)
          </span>
          <div className="row-wrap">
            <button type="button" className="btn btn-sm" onClick={() => handleExportCsv('transactions')}>
              CSV Lançamentos
            </button>
            <button type="button" className="btn btn-sm" onClick={() => handleExportCsv('debts')}>
              CSV Dívidas
            </button>
            <button type="button" className="btn btn-sm" onClick={() => handleExportCsv('investments')}>
              CSV Investimentos
            </button>
            <button type="button" className="btn btn-sm" onClick={() => handleExportCsv('dividends')}>
              CSV Dividendos
            </button>
            <button type="button" className="btn btn-sm" onClick={() => handleExportCsv('currencies')}>
              CSV Moedas
            </button>
          </div>
        </div>
      </section>

      {/* Integrações locais (brapi.dev) */}
      <section className="card">
        <div className="card-header" style={{ flexWrap: 'wrap' }}>
          <div>
            <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Lock size={17} style={{ color: 'var(--accent-lilac)' }} />
              Integrações locais (brapi.dev)
            </h2>
            <span className="card-label">
              Opcional: usado apenas pelo Assistente de Ações para buscar cotações.
            </span>
          </div>
          <div className="row-wrap" style={{ gap: 6, alignItems: 'center' }}>
            {settings.brapiToken && (
              <span className="badge badge-green">Token salvo neste aparelho</span>
            )}
            <HelpCardButton topicId="brapi_busca" label="Ajuda sobre integração brapi.dev" />
          </div>
        </div>

        <div className="form-stack" style={{ gap: 8 }}>
          <div className="field">
            <label htmlFor="brapi-token-input">Token da API brapi.dev</label>
            <div className="row-wrap" style={{ gap: 6 }}>
              <input
                id="brapi-token-input"
                type={showBrapiToken ? 'text' : 'password'}
                className="input"
                style={{ flex: '1 1 240px' }}
                autoComplete="off"
                placeholder="Cole seu token aqui (opcional)"
                value={brapiTokenInput}
                onChange={(e) => setBrapiTokenInput(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-sm"
                aria-label={showBrapiToken ? 'Ocultar token' : 'Mostrar token'}
                onClick={() => setShowBrapiToken((v) => !v)}
              >
                {showBrapiToken ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={async () => {
                  const trimmed = brapiTokenInput.trim();
                  await updateSettings({ brapiToken: trimmed || null });
                  onNotify(
                    trimmed
                      ? 'Token da brapi.dev salvo somente neste aparelho.'
                      : 'Token da brapi.dev removido.',
                  );
                }}
              >
                Salvar token
              </button>
              {settings.brapiToken && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={async () => {
                    setBrapiTokenInput('');
                    await updateSettings({ brapiToken: null });
                    onNotify('Token da brapi.dev removido deste aparelho.');
                  }}
                >
                  Remover
                </button>
              )}
            </div>
          </div>
          <p className="text-xs text-muted" style={{ margin: 0 }}>
            <strong>Privacidade:</strong> seu token fica salvo apenas no IndexedDB deste aparelho. Ele <strong>nunca</strong> vai para o código nem para o GitHub. Em backups sem senha ele fica de fora por padrão (só entra se você marcar a opção e confirmar o risco); o recomendado é usar backups protegidos com senha.
          </p>
        </div>
      </section>

      {/* Dados fictícios para teste + Atualização & Instalação PWA */}
      <div className="grid-split">
        <section className="card">
          <h2 className="card-title mb-2">Dados fictícios para teste</h2>
          <p className="text-xs text-muted" style={{ marginTop: 0 }}>
            Opcional: carrega valores 100% inventados apenas neste aparelho para testar gráficos e telas. Nunca envia dados ao GitHub.
          </p>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-sm"
              onClick={async () => {
                if (window.confirm('Substituir os dados atuais por dados fictícios de exemplo?')) {
                  await loadFictionalDemoData();
                  onNotify('Dados fictícios carregados.');
                }
              }}
            >
              Carregar exemplo fictício
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={async () => {
                if (window.confirm('Apagar TODOS os dados deste aparelho e começar do zero?')) {
                  await clearAllData();
                  onAfterClearAll?.();
                  onNotify('Todos os dados locais foram limpos.');
                }
              }}
            >
              Limpar tudo
            </button>
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Smartphone size={17} style={{ color: 'var(--accent-blue)' }} />
              App e Atualizações (v{APP_VERSION})
            </h2>
            <button
              type="button"
              className="btn btn-sm"
              disabled={checkingUpdate}
              onClick={onCheckUpdate}
            >
              <RefreshCw size={13} />
              <span>{checkingUpdate ? 'Verificando...' : 'Verificar'}</span>
            </button>
          </div>
          <div className="text-xs text-muted" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div>
              <strong>Android (Chrome):</strong> toque no menu (⋮) → <em>Adicionar à tela inicial</em> / <em>Instalar app</em>.
            </div>
            <div>
              <strong>PC (Chrome / Edge):</strong> clique no ícone de instalação na barra de endereços → <em>Instalar</em>.
            </div>
            <div>
              Quando uma nova versão for publicada, o app exibirá um aviso no topo para você atualizar.
            </div>
          </div>
        </section>
      </div>

      {/* Modal Prévia e Validação de Tema */}
      <Modal
        open={Boolean(pendingTheme)}
        title={pendingTheme?.ok ? `Prévia do tema: ${pendingTheme.theme?.name}` : 'Tema recusado'}
        onClose={() => setPendingTheme(null)}
      >
        {pendingTheme && !pendingTheme.ok ? (
          <div className="form-stack">
            <div className="alert alert-danger" style={{ flexDirection: 'column', gap: 6 }}>
              <strong>O arquivo foi bloqueado pela validação de segurança:</strong>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12 }}>
                {pendingTheme.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
            <button type="button" className="btn" onClick={() => setPendingTheme(null)}>
              Fechar
            </button>
          </div>
        ) : pendingTheme?.theme ? (
          <div className="form-stack">
            {pendingTheme.theme.description && (
              <p className="text-xs text-muted" style={{ margin: 0 }}>
                {pendingTheme.theme.description}
                {pendingTheme.theme.author ? ` — por ${pendingTheme.theme.author}` : ''}
              </p>
            )}

            {pendingTheme.warnings.length > 0 ? (
              <div className="alert alert-warning" style={{ flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <AlertTriangle size={15} />
                  <strong>Aviso de contraste ({pendingTheme.warnings.length}):</strong>
                </div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12 }}>
                  {pendingTheme.warnings.map((w, i) => (
                    <li key={i}>
                      {w.label}: contraste {w.ratio}:1 (recomendado mín. {w.minRatio}:1)
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="alert alert-success">
                <CheckCircle2 size={15} />
                <span>Contraste verificado — boa legibilidade em todos os pares principais.</span>
              </div>
            )}

            {/* Miniatura isolada aplicando exatamente as variáveis CSS do tema */}
            <div
              className="theme-preview-box"
              style={themeToCssVariables(pendingTheme.theme) as React.CSSProperties}
            >
              <div className="theme-preview-hero">
                <div style={{ fontSize: 11, opacity: 0.8 }}>Previsão do próximo mês</div>
                <div style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>R$ 3.395,10</div>
              </div>
              <div className="grid-2" style={{ gap: 'var(--space-grid)' }}>
                <div className="theme-preview-card">
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Receitas</div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--positive)' }}>R$ 7.200,00</div>
                </div>
                <div className="theme-preview-card">
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Faturas</div>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>R$ 1.725,00</div>
                </div>
              </div>
              <div className="theme-preview-card">
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  Gráfico & barra de progresso
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 34 }}>
                  {pendingTheme.theme.chartColors.categories.map((c, idx) => (
                    <div
                      key={idx}
                      style={{
                        flex: 1,
                        height: `${35 + idx * 14}%`,
                        backgroundColor: c,
                        borderRadius: 'var(--radius-sm)',
                      }}
                    />
                  ))}
                </div>
                <div className="gprogress-track" style={{ height: 10, marginTop: 8 }}>
                  <div className="gprogress-fill" style={{ width: '64%' }} />
                </div>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Fonte:{' '}
                <strong>
                  {THEME_FONT_OPTIONS.find((f) => f.id === pendingTheme.theme!.font)?.label}
                </strong>{' '}
                • Cards visíveis:{' '}
                {pendingTheme.theme.homeCards
                  .filter((c) => c.visible)
                  .map((c) => HOME_CARD_OPTIONS.find((o) => o.id === c.id)?.label ?? c.id)
                  .join(' → ')}
              </div>
            </div>

            <div className="text-xs text-muted">
              Aplicar este tema altera apenas o visual — nenhum dado financeiro será modificado.
            </div>
            <div className="row-wrap">
              <button type="button" className="btn btn-primary" onClick={handleApplyPendingTheme}>
                Aplicar tema
              </button>
              <button type="button" className="btn" onClick={() => setPendingTheme(null)}>
                Cancelar
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Modal Conta/Caixinha */}
      <Modal
        open={accModalOpen}
        title={editingAcc ? 'Editar conta/caixinha' : 'Nova caixinha'}
        onClose={() => setAccModalOpen(false)}
      >
        <form className="form-stack" onSubmit={handleSaveAccount}>
          <div className="field">
            <label>Nome</label>
            <input
              className="input"
              value={accName}
              onChange={(e) => setAccName(e.target.value)}
              placeholder={accType === 'box' ? 'Ex.: Reserva de Emergência' : 'Conta Principal'}
              required
            />
          </div>
          <div className="field-row">
            <div className="field">
              <label>Saldo atual (R$)</label>
              <input
                className="input input-money"
                inputMode="decimal"
                value={accBalance}
                onChange={(e) => setAccBalance(e.target.value)}
              />
            </div>
            {accType === 'box' && (
              <div className="field">
                <label>Meta (opcional)</label>
                <input
                  className="input input-money"
                  inputMode="decimal"
                  value={accGoal}
                  onChange={(e) => setAccGoal(e.target.value)}
                />
              </div>
            )}
          </div>
          <button type="submit" className="btn btn-primary mt-1">
            Salvar
          </button>
        </form>
      </Modal>

      {/* Modal Cartão */}
      <Modal
        open={cardModalOpen}
        title={editingCard ? 'Editar cartão' : 'Novo cartão'}
        onClose={() => setCardModalOpen(false)}
      >
        <form className="form-stack" onSubmit={handleSaveCard}>
          <div className="field">
            <label>Nome do cartão</label>
            <input
              className="input"
              value={cardName}
              onChange={(e) => setCardName(e.target.value)}
              placeholder="Ex.: Cartão Principal"
              required
            />
          </div>
          <div className="field-row">
            <div className="field">
              <label>Dia de fechamento</label>
              <input
                className="input"
                type="number"
                min={1}
                max={31}
                value={cardClosing}
                onChange={(e) => setCardClosing(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Dia de vencimento</label>
              <input
                className="input"
                type="number"
                min={1}
                max={31}
                value={cardDue}
                onChange={(e) => setCardDue(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="field">
            <label>Regra de pagamento da fatura</label>
            <select
              className="select"
              value={cardPayRule}
              onChange={(e) =>
                setCardPayRule(e.target.value as 'due_date' | 'first_business_day')
              }
            >
              <option value="due_date">No vencimento (próximo dia útil se feriado/FDS)</option>
              <option value="first_business_day">No 1º dia útil do mês (considera feriados nacionais)</option>
            </select>
          </div>
          <div className="field">
            <label>Conta padrão para pagamento</label>
            <select
              className="select"
              value={cardDefaultAcc}
              onChange={(e) => setCardDefaultAcc(e.target.value)}
            >
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="btn btn-primary mt-1">
            Salvar cartão
          </button>
        </form>
      </Modal>

      {/* Modal Exportação JSON (com ou sem senha) */}
      <Modal
        open={exportModalOpen}
        title={
          plainTokenConfirmOpen
            ? 'Confirmar exportação sem senha'
            : 'Exportar backup JSON completo'
        }
        onClose={closeExportModal}
      >
        {plainTokenConfirmOpen ? (
          <div className="form-stack">
            <div className="alert alert-danger" role="alert">
              <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div className="text-xs">
                <strong>Atenção: exportar o token sem senha não é seguro.</strong>
                <div className="mt-1">
                  Seu token da <strong>brapi.dev</strong> será gravado em <strong>texto aberto</strong> dentro do arquivo JSON. Qualquer pessoa com acesso ao arquivo (e-mail, nuvem pública, pendrive ou computador compartilhado) poderá ler e usar o token.
                </div>
              </div>
            </div>

            {exportError && (
              <div className="alert alert-danger" role="alert">
                {exportError}
              </div>
            )}

            <div className="form-stack" style={{ gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={exporting}
                onClick={() => {
                  setPlainTokenConfirmOpen(false);
                  setExportProtected(true);
                  setExportError(null);
                }}
              >
                <Lock size={15} />
                <span>Proteger com senha (recomendado)</span>
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={exporting}
                onClick={() => void runPlainExport(true)}
              >
                <Download size={15} />
                <span>
                  {exporting ? 'Exportando...' : 'Entendo o risco — exportar mesmo assim'}
                </span>
              </button>
              <button
                type="button"
                className="btn"
                disabled={exporting}
                onClick={() => {
                  setPlainTokenConfirmOpen(false);
                  setExportError(null);
                }}
              >
                Voltar
              </button>
            </div>
          </div>
        ) : (
        <form className="form-stack" onSubmit={(e) => void handleConfirmExportJson(e)}>
          <div className="field">
            <label>Deseja proteger este backup com senha?</label>
            <div className="subtabs" role="tablist" aria-label="Tipo de proteção do backup">
              <button
                type="button"
                role="tab"
                aria-selected={!exportProtected}
                className={`subtab-btn ${!exportProtected ? 'active' : ''}`}
                onClick={() => {
                  setExportProtected(false);
                  setPlainTokenConfirmOpen(false);
                  setExportError(null);
                }}
              >
                <Unlock size={14} style={{ marginRight: 6, verticalAlign: '-2px' }} />
                Sem senha
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={exportProtected}
                className={`subtab-btn ${exportProtected ? 'active' : ''}`}
                onClick={() => {
                  setExportProtected(true);
                  setPlainTokenConfirmOpen(false);
                  setExportError(null);
                }}
              >
                <Lock size={14} style={{ marginRight: 6, verticalAlign: '-2px' }} />
                Proteger com senha
              </button>
            </div>
          </div>

          {!exportProtected ? (
            <div className="form-stack">
              <div className="text-xs text-muted">
                O arquivo JSON será salvo em texto legível para facilitar restauração ou consulta. Guarde-o em local seguro.
                {!settings.brapiToken && ' Tokens de API locais só entram em backups protegidos com senha.'}
              </div>
              {settings.brapiToken && (
                <div className="alert alert-warning" style={{ flexDirection: 'column', gap: 8 }}>
                  <label
                    htmlFor="export-plain-include-brapi"
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 8,
                      cursor: 'pointer',
                      fontWeight: 600,
                      fontSize: '0.82rem',
                      margin: 0,
                    }}
                  >
                    <input
                      id="export-plain-include-brapi"
                      type="checkbox"
                      checked={includeTokenInPlainBackup}
                      onChange={(e) => setIncludeTokenInPlainBackup(e.target.checked)}
                      style={{ marginTop: 2 }}
                    />
                    <span>Incluir meu token da brapi.dev neste backup sem senha</span>
                  </label>
                  <span className="text-xs">
                    Não recomendado: o token ficará gravado em texto aberto no arquivo JSON. Para proteger seu token, use a aba <strong>Proteger com senha</strong>. Se marcar esta opção, pediremos uma confirmação extra antes de baixar.
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="form-stack">
              {settings.brapiToken && (
                <div className="alert alert-success">
                  <Lock size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span className="text-xs">
                    Seu token da <strong>brapi.dev</strong> será salvo com segurança dentro deste backup criptografado.
                  </span>
                </div>
              )}
              <div className="alert alert-warning">
                <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                <span className="text-xs">
                  <strong>Atenção:</strong> a senha nunca é salva no app nem no arquivo. Se você esquecê-la, <strong>não há recuperação</strong> deste backup.
                </span>
              </div>

              <div className="field">
                <label htmlFor="export-backup-pwd">
                  Senha do backup (mínimo {BACKUP_PASSWORD_MIN_LENGTH} caracteres)
                </label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    id="export-backup-pwd"
                    type={showExportPassword ? 'text' : 'password'}
                    className="input"
                    autoComplete="new-password"
                    placeholder="Ex.: trilha-nuvem-farol-42"
                    value={exportPassword}
                    onChange={(e) => {
                      setExportPassword(e.target.value);
                      if (exportError) setExportError(null);
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-label={showExportPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    onClick={() => setShowExportPassword((v) => !v)}
                  >
                    {showExportPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </div>

              {/* Medidor de força e dicas */}
              <div className="pwd-meter-wrap" aria-live="polite">
                <div className="row-between text-xs">
                  <span>
                    Força:{' '}
                    <strong
                      className={
                        exportPassword.length === 0
                          ? 'text-muted'
                          : exportPwdEval.level === 'strong'
                            ? 'text-positive'
                            : exportPwdEval.level === 'medium'
                              ? 'text-warning'
                              : 'text-danger'
                      }
                    >
                      {exportPassword.length === 0 ? '—' : exportPwdEval.label}
                    </strong>
                  </span>
                  <span className="font-mono-num text-muted">
                    {exportPwdEval.length}/{BACKUP_PASSWORD_MIN_LENGTH} caracteres mín.
                  </span>
                </div>
                <div
                  className="pwd-meter-track"
                  role="progressbar"
                  aria-label="Força da senha"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={exportPwdEval.scorePercent}
                >
                  <div
                    className={`pwd-meter-fill is-${exportPwdEval.level}`}
                    style={{ width: `${exportPwdEval.scorePercent}%` }}
                  />
                </div>
                {exportPassword.length > 0 && !exportPwdEval.accepted && exportPwdEval.rejectionReason && (
                  <div className="text-xs text-danger" role="alert">
                    {exportPwdEval.rejectionReason}
                  </div>
                )}
                <ul className="pwd-tips">
                  {exportPwdEval.tips.map((tip) => (
                    <li key={tip}>{tip}</li>
                  ))}
                </ul>
              </div>

              <div className="field">
                <label htmlFor="export-backup-pwd-confirm">Confirmar senha</label>
                <input
                  id="export-backup-pwd-confirm"
                  type={showExportPassword ? 'text' : 'password'}
                  className="input"
                  autoComplete="new-password"
                  placeholder="Repita a senha"
                  value={exportPasswordConfirm}
                  onChange={(e) => {
                    setExportPasswordConfirm(e.target.value);
                    if (exportError) setExportError(null);
                  }}
                />
              </div>

              {/* Sugestões de frases-senha */}
              <div className="pwd-suggestions-box">
                <div className="row-between" style={{ gap: 8 }}>
                  <span className="text-xs" style={{ fontWeight: 600 }}>
                    Sugestões de frase-senha (fáceis de lembrar e fortes)
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setPassphraseIdeas(generatePassphraseSuggestions(3))}
                  >
                    <RefreshCw size={12} />
                    <span>Gerar novas</span>
                  </button>
                </div>
                {passphraseIdeas.map((phrase) => (
                  <div key={phrase} className="pwd-suggestion-row">
                    <span className="pwd-suggestion-code">{phrase}</span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setExportPassword(phrase);
                        setExportPasswordConfirm(phrase);
                        setShowExportPassword(true);
                        setExportError(null);
                        onNotify('Frase-senha preenchida. Anote em local seguro antes de exportar.');
                      }}
                    >
                      Usar
                    </button>
                  </div>
                ))}
              </div>

              <div className="text-xs text-muted">
                Criptografia <strong>AES-256-GCM</strong> com chave derivada via <strong>PBKDF2-SHA-256 (600.000 iterações)</strong>, salt e IV aleatórios.
              </div>
            </div>
          )}

          {exportError && (
            <div className="alert alert-danger" role="alert">
              {exportError}
            </div>
          )}

          <div className="row-wrap">
            <button type="submit" className="btn btn-primary" disabled={exporting}>
              <Download size={16} />
              <span>
                {exporting
                  ? exportProtected
                    ? 'Criptografando backup...'
                    : 'Exportando...'
                  : exportProtected
                    ? 'Exportar backup protegido'
                    : 'Exportar JSON sem senha'}
              </span>
            </button>
            <button
              type="button"
              className="btn"
              disabled={exporting}
              onClick={closeExportModal}
            >
              Cancelar
            </button>
          </div>
        </form>
        )}
      </Modal>

      {/* Modal Desbloqueio e Confirmação de Importação */}
      <Modal
        open={Boolean(pendingImport || pendingEncrypted)}
        title={pendingEncrypted ? 'Backup protegido por senha' : 'Confirmar importação de backup'}
        onClose={closeImportModal}
      >
        {pendingEncrypted ? (
          <form className="form-stack" onSubmit={(e) => void handleUnlockEncryptedImport(e)}>
            <div className="alert alert-lilac">
              <Lock size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <div className="text-xs">
                <strong>Protegido por senha (AES-256-GCM)</strong>
                <div className="mt-1">
                  Exportado em {formatDateBR(pendingEncrypted.exportedAt)}
                  {pendingEncrypted.appVersion ? ` • v${pendingEncrypted.appVersion}` : ''}
                </div>
              </div>
            </div>

            <div className="field">
              <label htmlFor="import-backup-pwd">Senha do backup</label>
              <input
                id="import-backup-pwd"
                type="password"
                className="input"
                autoComplete="current-password"
                placeholder="Digite a senha usada na exportação"
                value={importPassword}
                onChange={(e) => {
                  setImportPassword(e.target.value);
                  if (importDecryptError) setImportDecryptError(null);
                }}
              />
            </div>

            {importDecryptError && (
              <div className="alert alert-danger" role="alert">
                {importDecryptError}
              </div>
            )}

            <div className="row-wrap">
              <button type="submit" className="btn btn-primary" disabled={decryptingImport}>
                <Unlock size={16} />
                <span>{decryptingImport ? 'Desbloqueando...' : 'Desbloquear backup'}</span>
              </button>
              <button
                type="button"
                className="btn"
                disabled={decryptingImport}
                onClick={closeImportModal}
              >
                Cancelar
              </button>
            </div>
          </form>
        ) : pendingImport && !pendingImport.ok ? (
          <div className="form-stack">
            <div className="alert alert-danger">{pendingImport.error}</div>
            <button type="button" className="btn" onClick={closeImportModal}>
              Fechar
            </button>
          </div>
        ) : pendingImport?.summary ? (
          <div className="form-stack">
            <div className="alert alert-warning">
              <span>
                Os dados atuais deste aparelho serão substituídos pelo arquivo selecionado.
              </span>
            </div>
            <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
              <div className="text-xs text-muted mb-2">
                Exportado em {formatDateBR(pendingImport.summary.exportedAt)}
              </div>
              <div className="grid-2 text-xs">
                <span>Contas/caixinhas: <strong>{pendingImport.summary.accounts}</strong></span>
                <span>Cartões: <strong>{pendingImport.summary.cards}</strong></span>
                <span>Lançamentos: <strong>{pendingImport.summary.transactions}</strong></span>
                <span>Fixos: <strong>{pendingImport.summary.recurringRules}</strong></span>
                <span>Dívidas: <strong>{pendingImport.summary.debts}</strong></span>
                <span>Ativos: <strong>{pendingImport.summary.investmentAssets}</strong></span>
                <span>Dividendos: <strong>{pendingImport.summary.dividends}</strong></span>
                <span>Compras moeda: <strong>{pendingImport.summary.currencyPurchases}</strong></span>
                <span>Metas viagem: <strong>{pendingImport.summary.travelGoals}</strong></span>
                <span>Estratégia: <strong>{pendingImport.summary.hasStrategy ? 'Definida' : 'Em branco'}</strong></span>
                <span>
                  Token brapi.dev:{' '}
                  <strong>
                    {pendingImport.summary.hasBrapiToken
                      ? 'Incluído'
                      : settings.brapiToken
                        ? 'Não incluído (mantém o local)'
                        : 'Não incluído'}
                  </strong>
                </span>
              </div>
            </div>
            <div className="row-wrap">
              <button type="button" className="btn btn-primary" onClick={handleConfirmImport}>
                Confirmar e importar
              </button>
              <button type="button" className="btn" onClick={closeImportModal}>
                Cancelar
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
