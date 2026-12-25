import {
  CreditCard as CreditCardIcon,
  Database,
  Download,
  PiggyBank,
  Plus,
  RotateCcw,
  Smartphone,
  Trash2,
  Upload,
  Wallet,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Modal } from '../components/Modal';
import {
  archiveAccount,
  archiveCard,
  saveAccount,
  saveCard,
  updateSettings,
} from '../db/actions';
import {
  exportAllDataAsBackup,
  importBackupWithSafety,
  parseAndValidateBackupJson,
  restoreSafetySnapshot,
  triggerFileDownload,
} from '../db/backupService';
import { clearAllData, loadFictionalDemoData } from '../db/sampleData';
import {
  exportCurrencyPurchasesToCsv,
  exportDebtsToCsv,
  exportInvestmentsToCsv,
  exportTransactionsToCsv,
  type BackupValidationResult,
} from '../domain/backup';
import {
  formatBRL,
  formatCentsForInput,
  formatDateBR,
  getTodayIso,
  parseMoneyInputToCents,
} from '../domain/money';
import type {
  Account,
  AppSettings,
  BackupSnapshot,
  CreditCard,
  CurrencyPurchase,
  Debt,
  InvestmentAsset,
  InvestmentStrategy,
  Transaction,
} from '../domain/types';

interface MorePageProps {
  settings: AppSettings;
  accounts: Account[];
  cards: CreditCard[];
  transactions: Transaction[];
  debts: Debt[];
  strategy: InvestmentStrategy;
  assets: InvestmentAsset[];
  currencyPurchases: CurrencyPurchase[];
  snapshots: BackupSnapshot[];
  onNotify: (msg: string) => void;
}

export function MorePage({
  settings,
  accounts,
  cards,
  transactions,
  debts,
  strategy,
  assets,
  currencyPurchases,
  snapshots,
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

  // Importação JSON
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingImport, setPendingImport] = useState<BackupValidationResult | null>(null);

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

  async function handleExportJson() {
    const backup = await exportAllDataAsBackup();
    const filename = `financas-pessoais-${getTodayIso()}.json`;
    triggerFileDownload(JSON.stringify(backup, null, 2), filename, 'application/json;charset=utf-8');
    onNotify('Backup JSON exportado com sucesso.');
  }

  function handleExportCsv(kind: 'transactions' | 'debts' | 'investments' | 'currencies') {
    const today = getTodayIso();
    if (kind === 'transactions') {
      const accNames = new Map(accounts.map((a) => [a.id, a.name]));
      const cardNames = new Map(cards.map((c) => [c.id, c.name]));
      triggerFileDownload(
        exportTransactionsToCsv(transactions, accNames, cardNames),
        `lancamentos-${today}.csv`,
        'text/csv;charset=utf-8',
      );
    } else if (kind === 'debts') {
      triggerFileDownload(exportDebtsToCsv(debts), `dividas-${today}.csv`, 'text/csv;charset=utf-8');
    } else if (kind === 'investments') {
      const bNames = new Map(strategy.buckets.map((b) => [b.key, b.name]));
      triggerFileDownload(
        exportInvestmentsToCsv(assets, bNames),
        `investimentos-${today}.csv`,
        'text/csv;charset=utf-8',
      );
    } else {
      triggerFileDownload(
        exportCurrencyPurchasesToCsv(currencyPurchases),
        `moedas-${today}.csv`,
        'text/csv;charset=utf-8',
      );
    }
    onNotify('Arquivo CSV exportado.');
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const result = parseAndValidateBackupJson(text);
    setPendingImport(result);
    e.target.value = '';
  }

  async function handleConfirmImport() {
    if (!pendingImport?.ok || !pendingImport.file) return;
    const { safetyJson } = await importBackupWithSafety(pendingImport.file);
    triggerFileDownload(
      safetyJson,
      `copia-seguranca-antes-import-${getTodayIso()}.json`,
      'application/json;charset=utf-8',
    );
    setPendingImport(null);
    onNotify('Backup importado! Cópia de segurança gerada automaticamente.');
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <header className="page-header">
        <div>
          <span className="card-label">Contas, cartões, backup e ajustes</span>
          <h1>Mais</h1>
        </div>
      </header>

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
          </div>
        </div>

        <div className="row-wrap">
          <button type="button" className="btn btn-primary" onClick={handleExportJson}>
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
          <span className="card-label mb-2">Exportar planilhas CSV (formato PT-BR)</span>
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
            <button type="button" className="btn btn-sm" onClick={() => handleExportCsv('currencies')}>
              CSV Moedas
            </button>
          </div>
        </div>

        {snapshots.length > 0 && (
          <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
            <span className="card-label mb-2">Cópias de segurança automáticas (antes de importações)</span>
            <div className="list-stack">
              {snapshots.slice(0, 3).map((snap) => (
                <div key={snap.id} className="list-item" style={{ padding: '8px 12px' }}>
                  <span className="text-xs">Salva em {formatDateBR(snap.createdAt)}</span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={async () => {
                      if (window.confirm('Restaurar esta cópia de segurança?')) {
                        await restoreSafetySnapshot(snap.id);
                        onNotify('Cópia de segurança restaurada.');
                      }
                    }}
                  >
                    <RotateCcw size={13} /> Restaurar
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Dados fictícios para teste + Guia PWA */}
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
                  onNotify('Todos os dados locais foram limpos.');
                }
              }}
            >
              Limpar tudo
            </button>
          </div>
        </section>

        <section className="card">
          <h2 className="card-title mb-2" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Smartphone size={17} style={{ color: 'var(--accent-blue)' }} />
            Instalar no celular e no PC
          </h2>
          <div className="text-xs text-muted" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div>
              <strong>Android (Chrome):</strong> toque no menu (⋮) → <em>Adicionar à tela inicial</em> / <em>Instalar app</em>.
            </div>
            <div>
              <strong>PC (Chrome / Edge):</strong> clique no ícone de instalação na barra de endereços → <em>Instalar</em>.
            </div>
            <div>
              Depois de instalado, o app funciona normalmente mesmo sem internet.
            </div>
          </div>
        </section>
      </div>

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

      {/* Modal Confirmação Importação */}
      <Modal
        open={Boolean(pendingImport)}
        title="Confirmar importação de backup"
        onClose={() => setPendingImport(null)}
      >
        {pendingImport && !pendingImport.ok ? (
          <div className="form-stack">
            <div className="alert alert-danger">{pendingImport.error}</div>
            <button type="button" className="btn" onClick={() => setPendingImport(null)}>
              Fechar
            </button>
          </div>
        ) : pendingImport?.summary ? (
          <div className="form-stack">
            <div className="alert alert-warning">
              <span>
                Antes de substituir os dados atuais, o app salvará automaticamente uma <strong>cópia de segurança</strong> interna e fará o download dela.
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
              </div>
            </div>
            <div className="row-wrap">
              <button type="button" className="btn btn-primary" onClick={handleConfirmImport}>
                Criar cópia e importar
              </button>
              <button type="button" className="btn" onClick={() => setPendingImport(null)}>
                Cancelar
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
