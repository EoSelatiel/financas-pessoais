import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  CreditCard as CreditCardIcon,
  Pencil,
  Plus,
  Repeat,
  SkipForward,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { HelpCardButton } from '../components/HelpTooltip';
import { Modal } from '../components/Modal';
import {
  createAccountOrTransferTransaction,
  createCardPurchase,
  deleteRecurringRule,
  deleteTransaction,
  materializeRecurringOccurrence,
  saveRecurringRule,
  setCardStatementMode,
  setRecurringMonthOverride,
  skipRecurringMonth,
  toggleCardStatementPaid,
  toggleTransactionPaid,
  unskipRecurringMonth,
  updateTransaction,
} from '../db/actions';
import { computeCardStatementSummary } from '../domain/cards';
import {
  addMonths,
  formatBRL,
  formatCentsForInput,
  formatDateBR,
  formatMonthLabel,
  getNextMonth,
  getTodayIso,
  getYearMonth,
  parseMoneyInputToCents,
} from '../domain/money';
import { expandRecurringForMonth, type ProjectedRecurringOccurrence } from '../domain/recurring';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  PAYMENT_METHODS,
  type Account,
  type CardStatement,
  type CreditCard,
  type RecurringRule,
  type SalaryTag,
  type Transaction,
} from '../domain/types';

export type TransactionsSubTab = 'history' | 'cards' | 'installments' | 'recurring';

interface TransactionsPageProps {
  accounts: Account[];
  cards: CreditCard[];
  cardStatements: CardStatement[];
  transactions: Transaction[];
  recurringRules: RecurringRule[];
  initialSubTab?: TransactionsSubTab;
  openNewModalSignal?: number;
  onConsumeNewModalSignal?: () => void;
  onNotify: (msg: string) => void;
  onGoToCardsSetup: () => void;
}

export function TransactionsPage({
  accounts,
  cards,
  cardStatements,
  transactions,
  recurringRules,
  initialSubTab = 'history',
  openNewModalSignal = 0,
  onConsumeNewModalSignal,
  onNotify,
  onGoToCardsSetup,
}: TransactionsPageProps) {
  const [subTab, setSubTab] = useState<TransactionsSubTab>(initialSubTab);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getNextMonth(getTodayIso()));
  const [filterType, setFilterType] = useState<'all' | 'income' | 'expense' | 'transfer'>('all');
  const [filterSource, setFilterSource] = useState<string>('all');

  // Modal de lançamento
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txMode, setTxMode] = useState<'expense' | 'income' | 'transfer'>('expense');
  const [txSourceType, setTxSourceType] = useState<'account' | 'card'>('account');
  const [txSourceId, setTxSourceId] = useState('');
  const [txTargetId, setTxTargetId] = useState('');
  const [txDesc, setTxDesc] = useState('');
  const [txCategory, setTxCategory] = useState<string>(DEFAULT_EXPENSE_CATEGORIES[0]);
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState(getTodayIso());
  const [txInstallments, setTxInstallments] = useState('1');
  const [txPaid, setTxPaid] = useState(true);
  const [txNotes, setTxNotes] = useState('');
  const [txSalaryTag, setTxSalaryTag] = useState<SalaryTag>('regular');
  const [txIsFixed, setTxIsFixed] = useState(false);
  const [txFixedDay, setTxFixedDay] = useState('10');
  const [txFixedMethod, setTxFixedMethod] = useState<string>(PAYMENT_METHODS[0]);
  const [txFixedStartMonth, setTxFixedStartMonth] = useState(getYearMonth(getTodayIso()));

  // Modal de regra fixa
  const [recModalOpen, setRecModalOpen] = useState(false);
  const [editingRec, setEditingRec] = useState<RecurringRule | null>(null);
  const [recType, setRecType] = useState<'income' | 'expense'>('expense');
  const [recDesc, setRecDesc] = useState('');
  const [recCategory, setRecCategory] = useState<string>(DEFAULT_EXPENSE_CATEGORIES[1]);
  const [recAmount, setRecAmount] = useState('');
  const [recDay, setRecDay] = useState('10');
  const [recSourceType, setRecSourceType] = useState<'account' | 'card'>('account');
  const [recSourceId, setRecSourceId] = useState('');
  const [recPaymentMethod, setRecPaymentMethod] = useState<string>(PAYMENT_METHODS[0]);
  const [recStartMonth, setRecStartMonth] = useState(getYearMonth(getTodayIso()));
  const [recEndMonth, setRecEndMonth] = useState('');

  // Modal de alterar valor apenas de um mês da despesa fixa
  const [overrideRule, setOverrideRule] = useState<RecurringRule | null>(null);
  const [overrideAmountInput, setOverrideAmountInput] = useState('');

  // Estado local para inputs manuais de fatura
  const [manualInputs, setManualInputs] = useState<Record<string, string>>({});
  const [payCardAccount, setPayCardAccount] = useState<Record<string, string>>({});

  const activeAccounts = useMemo(() => accounts.filter((a) => !a.archived), [accounts]);
  const activeCards = useMemo(() => cards.filter((c) => !c.archived), [cards]);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (openNewModalSignal > 0) {
      openCreateTx();
      onConsumeNewModalSignal?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openNewModalSignal]);

  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a.name])), [accounts]);
  const cardMap = useMemo(() => new Map(cards.map((c) => [c.id, c.name])), [cards]);

  const monthTxs = useMemo(
    () => transactions.filter((t) => t.competenceMonth === selectedMonth),
    [transactions, selectedMonth],
  );

  const virtualRecurring = useMemo(
    () => expandRecurringForMonth(recurringRules, monthTxs, selectedMonth),
    [recurringRules, monthTxs, selectedMonth],
  );

  const cardSummaries = useMemo(() => {
    const stmtMap = new Map(
      cardStatements.filter((s) => s.month === selectedMonth).map((s) => [s.cardId, s]),
    );
    return activeCards.map((card) => {
      const cardRec = virtualRecurring
        .filter((occ) => occ.rule.sourceType === 'card' && occ.rule.sourceId === card.id)
        .map((occ) => ({
          amountCents: occ.amountCents,
          category: occ.category,
          description: occ.description,
        }));
      return computeCardStatementSummary(
        card,
        selectedMonth,
        stmtMap.get(card.id),
        monthTxs,
        cardRec,
      );
    });
  }, [activeCards, cardStatements, selectedMonth, virtualRecurring, monthTxs]);

  const filteredHistory = useMemo(() => {
    return monthTxs
      .filter((tx) => (filterType === 'all' ? true : tx.type === filterType))
      .filter((tx) => {
        if (filterSource === 'all') return true;
        return `${tx.sourceType}:${tx.sourceId}` === filterSource;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [monthTxs, filterType, filterSource]);

  const filteredVirtual = useMemo(() => {
    return virtualRecurring
      .filter((occ) => (filterType === 'all' ? true : occ.rule.type === filterType))
      .filter((occ) => {
        if (filterSource === 'all') return true;
        return `${occ.rule.sourceType}:${occ.rule.sourceId}` === filterSource;
      });
  }, [virtualRecurring, filterType, filterSource]);

  function openCreateTx() {
    setEditingTx(null);
    setTxMode('expense');
    setTxSourceType('account');
    setTxSourceId(activeAccounts[0]?.id ?? '');
    setTxTargetId(activeAccounts[1]?.id ?? activeAccounts[0]?.id ?? '');
    setTxDesc('');
    setTxCategory(DEFAULT_EXPENSE_CATEGORIES[0]);
    setTxAmount('');
    setTxDate(getTodayIso());
    setTxInstallments('1');
    setTxPaid(true);
    setTxNotes('');
    setTxSalaryTag('regular');
    setTxIsFixed(false);
    setTxFixedDay(String(Number(getTodayIso().slice(8, 10)) || 10));
    setTxFixedMethod(PAYMENT_METHODS[0]);
    setTxFixedStartMonth(getYearMonth(getTodayIso()));
    setTxModalOpen(true);
  }

  function openEditTx(tx: Transaction) {
    setEditingTx(tx);
    setTxIsFixed(false);
    setTxMode(tx.type);
    setTxSourceType(tx.sourceType);
    setTxSourceId(tx.sourceId);
    setTxTargetId(tx.targetAccountId ?? '');
    setTxDesc(tx.description);
    setTxCategory(tx.category);
    setTxAmount(formatCentsForInput(tx.amountCents));
    setTxDate(tx.date);
    setTxInstallments(String(tx.installmentTotal ?? 1));
    setTxPaid(tx.paid);
    setTxNotes(tx.notes ?? '');
    setTxSalaryTag(tx.salaryTag ?? 'regular');
    setTxModalOpen(true);
  }

  async function handleSaveTx(e: React.FormEvent) {
    e.preventDefault();
    const amountCents = parseMoneyInputToCents(txAmount);
    if (!txDesc.trim() || amountCents <= 0) {
      onNotify('Informe descrição e valor maior que zero.');
      return;
    }

    if (editingTx) {
      await updateTransaction(editingTx.id, {
        description: txDesc,
        category: txCategory,
        amountCents,
        date: txDate,
        competenceMonth: editingTx.sourceType === 'card' ? editingTx.competenceMonth : getYearMonth(txDate),
        sourceId: txSourceId,
        targetAccountId: txMode === 'transfer' ? txTargetId : undefined,
        paid: editingTx.sourceType === 'card' ? false : txPaid,
        salaryTag: txMode === 'income' && txCategory === 'Salário' ? txSalaryTag : undefined,
        notes: txNotes,
      });
      onNotify('Lançamento atualizado.');
    } else if (txIsFixed && txMode !== 'transfer') {
      if (txSourceType === 'card' && !txSourceId) {
        onNotify('Cadastre um cartão primeiro na aba Mais.');
        return;
      }
      const effectiveSourceId =
        txSourceType === 'card' ? txSourceId : txSourceId || activeAccounts[0]?.id;
      await saveRecurringRule({
        type: txMode,
        description: txDesc,
        category: txCategory,
        amountCents,
        dayOfMonth: Number(txFixedDay) || Number(txDate.slice(8, 10)) || 10,
        paymentMethod: txSourceType === 'card' ? 'Cartão' : txFixedMethod,
        sourceType: txMode === 'income' ? 'account' : txSourceType,
        sourceId: effectiveSourceId,
        startMonth: txFixedStartMonth || getYearMonth(txDate),
        active: true,
      });
      onNotify(
        txMode === 'income'
          ? 'Receita fixa criada! Ela aparece em Lançamentos → Fixas.'
          : 'Despesa fixa criada! Ela se repete todo mês em Lançamentos → Fixas.',
      );
    } else if (txMode === 'expense' && txSourceType === 'card') {
      if (!txSourceId) {
        onNotify('Cadastre um cartão primeiro na aba Mais.');
        return;
      }
      const installments = Math.max(1, Math.min(48, Number(txInstallments) || 1));
      const txs = await createCardPurchase({
        cardId: txSourceId,
        description: txDesc,
        category: txCategory,
        totalAmountCents: amountCents,
        purchaseDate: txDate,
        installments,
        notes: txNotes,
      });
      setSelectedMonth(txs[0].competenceMonth);
      onNotify(
        installments > 1
          ? `Compra parcelada em ${installments}x lançada nas próximas faturas.`
          : `Compra adicionada na fatura de ${formatMonthLabel(txs[0].competenceMonth)}.`,
      );
    } else {
      if (txMode === 'transfer' && (!txTargetId || txTargetId === txSourceId)) {
        onNotify('Escolha duas contas/caixinhas diferentes para transferir.');
        return;
      }
      await createAccountOrTransferTransaction({
        type: txMode,
        description: txDesc,
        category: txMode === 'transfer' ? 'Transferência' : txCategory,
        amountCents,
        date: txDate,
        sourceId: txSourceId || activeAccounts[0]?.id,
        targetAccountId: txMode === 'transfer' ? txTargetId : undefined,
        paid: txPaid,
        salaryTag: txMode === 'income' && txCategory === 'Salário' ? txSalaryTag : undefined,
        notes: txNotes,
      });
      onNotify(
        txPaid ? 'Lançamento salvo e saldo atualizado na hora.' : 'Lançamento previsto salvo.',
      );
    }
    setTxModalOpen(false);
  }

  async function handleDeleteTx(tx: Transaction) {
    if (tx.installmentGroupId && tx.installmentTotal && tx.installmentTotal > 1) {
      const all = window.confirm(
        `Esta é a parcela ${tx.installmentNumber}/${tx.installmentTotal}. Clique em OK para excluir TODAS as parcelas ou Cancelar para excluir somente esta.`,
      );
      await deleteTransaction(tx.id, all);
      onNotify(all ? 'Todas as parcelas removidas.' : 'Parcela removida.');
      return;
    }
    if (window.confirm(`Excluir "${tx.description}"?`)) {
      await deleteTransaction(tx.id, false);
      onNotify('Lançamento excluído.');
    }
  }

  async function handleMaterializeRecurring(occ: ProjectedRecurringOccurrence, paid: boolean) {
    await materializeRecurringOccurrence(
      occ.rule,
      occ.month,
      occ.date,
      occ.amountCents,
      paid,
    );
    onNotify(paid ? 'Recorrência marcada como paga e saldo atualizado.' : 'Ocorrência registrada no mês.');
  }

  function openCreateRec(type: 'expense' | 'income' = 'expense') {
    setEditingRec(null);
    setRecType(type);
    setRecDesc('');
    setRecCategory(type === 'income' ? DEFAULT_INCOME_CATEGORIES[0] : DEFAULT_EXPENSE_CATEGORIES[1]);
    setRecAmount('');
    setRecDay('10');
    setRecSourceType('account');
    setRecSourceId(activeAccounts[0]?.id ?? '');
    setRecPaymentMethod(PAYMENT_METHODS[0]);
    setRecStartMonth(getYearMonth(getTodayIso()));
    setRecEndMonth('');
    setRecModalOpen(true);
  }

  function openEditRec(rule: RecurringRule) {
    setEditingRec(rule);
    setRecType(rule.type);
    setRecDesc(rule.description);
    setRecCategory(rule.category);
    setRecAmount(formatCentsForInput(rule.amountCents));
    setRecDay(String(rule.dayOfMonth));
    setRecSourceType(rule.sourceType);
    setRecSourceId(rule.sourceId);
    setRecPaymentMethod(rule.paymentMethod ?? (rule.sourceType === 'card' ? 'Cartão' : PAYMENT_METHODS[0]));
    setRecStartMonth(rule.startMonth);
    setRecEndMonth(rule.endMonth ?? '');
    setRecModalOpen(true);
  }

  async function handleSaveRec(e: React.FormEvent) {
    e.preventDefault();
    const amountCents = parseMoneyInputToCents(recAmount);
    if (!recDesc.trim() || amountCents <= 0) {
      onNotify('Informe nome e valor sugerido para a recorrência.');
      return;
    }
    const isCardMethod = recType === 'expense' && recPaymentMethod === 'Cartão' && activeCards.length > 0;
    const effectiveSourceType: 'account' | 'card' =
      recType === 'income' ? 'account' : isCardMethod ? 'card' : recSourceType;
    const effectiveSourceId =
      effectiveSourceType === 'card'
        ? activeCards.some((c) => c.id === recSourceId)
          ? recSourceId
          : activeCards[0]?.id ?? ''
        : activeAccounts.some((a) => a.id === recSourceId)
          ? recSourceId
          : activeAccounts[0]?.id ?? '';

    await saveRecurringRule({
      id: editingRec?.id,
      type: recType,
      description: recDesc,
      category: recCategory,
      amountCents,
      dayOfMonth: Number(recDay) || 10,
      paymentMethod: recPaymentMethod,
      sourceType: effectiveSourceType,
      sourceId: effectiveSourceId,
      startMonth: recStartMonth,
      endMonth: recEndMonth || undefined,
      active: true,
    });
    setRecModalOpen(false);
    onNotify(editingRec ? 'Despesa/receita fixa atualizada.' : 'Despesa/receita fixa adicionada.');
  }

  const installmentPlans = useMemo(() => {
    const groups = new Map<string, Transaction[]>();
    for (const tx of transactions) {
      if (tx.type !== 'expense' || !tx.installmentGroupId || (tx.installmentTotal ?? 1) <= 1) continue;
      if (tx.competenceMonth < selectedMonth) continue;
      const list = groups.get(tx.installmentGroupId) ?? [];
      list.push(tx);
      groups.set(tx.installmentGroupId, list);
    }
    return Array.from(groups.entries())
      .map(([groupId, items]) => {
        const sorted = [...items].sort((a, b) => a.competenceMonth.localeCompare(b.competenceMonth));
        const current = sorted[0];
        return {
          groupId,
          description: current.description,
          category: current.category,
          sourceLabel:
            current.sourceType === 'card'
              ? cardMap.get(current.sourceId) ?? 'Cartão'
              : accountMap.get(current.sourceId) ?? 'Conta',
          installmentTotal: current.installmentTotal ?? sorted.length,
          remainingCount: sorted.length,
          nextMonth: current.competenceMonth,
          nextInstallmentNumber: current.installmentNumber ?? 1,
          nextAmountCents: current.amountCents,
          remainingTotalCents: sorted.reduce((s, item) => s + item.amountCents, 0),
          sampleTx: current,
        };
      })
      .sort((a, b) => a.nextMonth.localeCompare(b.nextMonth));
  }, [transactions, selectedMonth, cardMap, accountMap]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <header className="page-header">
        <div>
          <span className="card-label">Histórico, faturas e recorrências</span>
          <h1>Lançamentos</h1>
        </div>
        <div className="row-wrap">
          <div className="month-nav">
            <button
              type="button"
              className="icon-btn"
              style={{ width: 30, height: 30 }}
              onClick={() => setSelectedMonth((m) => addMonths(m, -1))}
              aria-label="Mês anterior"
            >
              <ChevronLeft size={16} />
            </button>
            <span>{formatMonthLabel(selectedMonth)}</span>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 30, height: 30 }}
              onClick={() => setSelectedMonth((m) => addMonths(m, 1))}
              aria-label="Próximo mês"
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={openCreateTx}>
            <Plus size={16} />
            <span>Novo</span>
          </button>
        </div>
      </header>

      <div className="subtabs" role="tablist">
        <button
          type="button"
          className={`subtab-btn ${subTab === 'history' ? 'active' : ''}`}
          onClick={() => setSubTab('history')}
        >
          Histórico
        </button>
        <button
          type="button"
          className={`subtab-btn ${subTab === 'cards' ? 'active' : ''}`}
          onClick={() => setSubTab('cards')}
        >
          Cartões
        </button>
        <button
          type="button"
          className={`subtab-btn ${subTab === 'installments' ? 'active' : ''}`}
          onClick={() => setSubTab('installments')}
        >
          Parcelas
        </button>
        <button
          type="button"
          className={`subtab-btn ${subTab === 'recurring' ? 'active' : ''}`}
          onClick={() => setSubTab('recurring')}
        >
          Fixas
        </button>
      </div>

      {/* ================= HISTÓRICO ================= */}
      {subTab === 'history' && (
        <section className="card">
          <div className="row-wrap mb-2">
            <select
              className="select"
              style={{ maxWidth: 160 }}
              value={filterType}
              onChange={(e) => setFilterType(e.target.value as typeof filterType)}
              aria-label="Filtrar por tipo"
            >
              <option value="all">Todos os tipos</option>
              <option value="income">Receitas</option>
              <option value="expense">Despesas</option>
              <option value="transfer">Transferências</option>
            </select>
            <select
              className="select"
              style={{ maxWidth: 210 }}
              value={filterSource}
              onChange={(e) => setFilterSource(e.target.value)}
              aria-label="Filtrar por origem"
            >
              <option value="all">Todas contas e cartões</option>
              {activeAccounts.map((a) => (
                <option key={a.id} value={`account:${a.id}`}>
                  {a.type === 'box' ? 'Caixinha: ' : ''}{a.name}
                </option>
              ))}
              {activeCards.map((c) => (
                <option key={c.id} value={`card:${c.id}`}>
                  Cartão: {c.name}
                </option>
              ))}
            </select>
          </div>

          {filteredHistory.length === 0 && filteredVirtual.length === 0 ? (
            <div className="empty-state">
              Nenhum lançamento em {formatMonthLabel(selectedMonth)}.
            </div>
          ) : (
            <div className="list-stack">
              {filteredVirtual.map((occ) => (
                <div
                  key={`virt-${occ.rule.id}`}
                  className="list-item"
                  style={{ borderStyle: 'dashed', opacity: 0.92 }}
                >
                  <div className="list-item-main">
                    <div className="list-item-title">
                      <Repeat size={14} className="text-warning" />
                      <span>{occ.description}</span>
                      <span className="badge badge-yellow">Fixo previsto</span>
                    </div>
                    <div className="list-item-meta">
                      {formatDateBR(occ.date)} • {occ.category} •{' '}
                      {occ.rule.sourceType === 'card'
                        ? cardMap.get(occ.rule.sourceId) ?? 'Cartão'
                        : accountMap.get(occ.rule.sourceId) ?? 'Conta'}
                    </div>
                  </div>
                  <div className="list-item-end">
                    <strong
                      className={`font-mono-num ${occ.rule.type === 'income' ? 'text-positive' : ''}`}
                    >
                      {occ.rule.type === 'income' ? '+' : '-'} {formatBRL(occ.amountCents)}
                    </strong>
                    {occ.rule.sourceType === 'account' && (
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 32, height: 32 }}
                        title="Marcar como pago/recebido"
                        onClick={() => handleMaterializeRecurring(occ, true)}
                      >
                        <Check size={15} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 32, height: 32 }}
                      title="Pular apenas neste mês"
                      onClick={async () => {
                        await skipRecurringMonth(occ.rule.id, occ.month);
                        onNotify('Ocorrência pulada apenas neste mês.');
                      }}
                    >
                      <SkipForward size={14} />
                    </button>
                  </div>
                </div>
              ))}

              {filteredHistory.map((tx) => {
                const isCard = tx.sourceType === 'card';
                const originLabel = isCard
                  ? `Cartão: ${cardMap.get(tx.sourceId) ?? 'Cartão'}`
                  : accountMap.get(tx.sourceId) ?? 'Conta';
                return (
                  <div key={tx.id} className="list-item">
                    <div className="list-item-main">
                      <div className="list-item-title">
                        <span>{tx.description}</span>
                        {tx.salaryTag === 'thirteenth' && (
                          <span className="badge badge-yellow">13º</span>
                        )}
                        {tx.salaryTag === 'vacation' && (
                          <span className="badge badge-lilac">Férias</span>
                        )}
                        {tx.installmentTotal && (
                          <span className="badge badge-lilac">
                            {tx.installmentNumber}/{tx.installmentTotal}
                          </span>
                        )}
                        {!isCard && (
                          <span className={`badge ${tx.paid ? 'badge-green' : 'badge-yellow'}`}>
                            {tx.paid ? (tx.type === 'income' ? 'Recebido' : 'Pago') : 'Pendente'}
                          </span>
                        )}
                      </div>
                      <div className="list-item-meta">
                        {formatDateBR(tx.date)} • {tx.category} • {originLabel}
                        {tx.type === 'transfer' && tx.targetAccountId
                          ? ` → ${accountMap.get(tx.targetAccountId) ?? 'Destino'}`
                          : ''}
                      </div>
                    </div>
                    <div className="list-item-end">
                      <strong
                        className={`font-mono-num ${
                          tx.type === 'income' ? 'text-positive' : tx.type === 'expense' ? '' : 'text-muted'
                        }`}
                      >
                        {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : '⇄'}{' '}
                        {formatBRL(tx.amountCents)}
                      </strong>
                      {!isCard && (
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 32, height: 32 }}
                          title={tx.paid ? 'Marcar como pendente' : 'Marcar como pago/recebido'}
                          onClick={async () => {
                            await toggleTransactionPaid(tx.id, !tx.paid);
                            onNotify(tx.paid ? 'Marcado como pendente.' : 'Marcado como pago/recebido.');
                          }}
                        >
                          <Check size={15} className={tx.paid ? 'text-positive' : ''} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 32, height: 32 }}
                        title="Editar"
                        onClick={() => openEditTx(tx)}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 32, height: 32 }}
                        title="Excluir"
                        onClick={() => handleDeleteTx(tx)}
                      >
                        <Trash2 size={14} className="text-danger" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ================= CARTÕES E FATURAS ================= */}
      {subTab === 'cards' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {activeCards.length === 0 ? (
            <section className="card empty-state">
              <CreditCardIcon size={28} style={{ opacity: 0.6, marginBottom: 8 }} />
              <p style={{ margin: '0 0 12px' }}>
                Você ainda não cadastrou nenhum cartão de crédito.
              </p>
              <button type="button" className="btn btn-primary btn-sm" onClick={onGoToCardsSetup}>
                Cadastrar cartão em Mais
              </button>
            </section>
          ) : (
            cardSummaries.map((cs) => {
              const inputVal =
                manualInputs[cs.statementId] ?? formatCentsForInput(cs.manualTotalCents);
              const payAccId =
                payCardAccount[cs.statementId] ?? cs.card.defaultAccountId ?? activeAccounts[0]?.id ?? '';

              return (
                <section key={cs.statementId} className="card">
                  <div className="card-header" style={{ flexWrap: 'wrap' }}>
                    <div>
                      <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <CreditCardIcon size={17} style={{ color: 'var(--accent-lilac)' }} />
                        {cs.card.name}
                        {cs.paid && <span className="badge badge-green">Fatura paga</span>}
                      </h2>
                      <span className="card-label mt-1">
                        Fecha dia {cs.card.closingDay} • Pagamento:{' '}
                        <strong>{formatDateBR(cs.effectivePaymentDate)}</strong>{' '}
                        ({cs.card.payRule === 'first_business_day' ? '1º dia útil c/ feriados BR' : 'vencimento'})
                      </span>
                    </div>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <div style={{ textAlign: 'right' }}>
                        <span className="card-label">Total considerado</span>
                        <div className="metric-value font-mono-num">
                          {formatBRL(cs.effectiveTotalCents)}
                        </div>
                      </div>
                      <HelpCardButton topicId="cartoes_fatura" label="Ajuda sobre cartões e faturas" />
                    </div>
                  </div>

                  {/* Alternador anti-duplicidade */}
                  <div className="subtabs mb-2">
                    <button
                      type="button"
                      className={`subtab-btn ${cs.mode === 'itemized' ? 'active' : ''}`}
                      onClick={async () => {
                        await setCardStatementMode(cs.card.id, cs.month, 'itemized');
                        onNotify('Fatura no modo compra por compra.');
                      }}
                    >
                      Compra por compra ({formatBRL(cs.itemizedTotalCents)})
                    </button>
                    <button
                      type="button"
                      className={`subtab-btn ${cs.mode === 'manual_total' ? 'active' : ''}`}
                      onClick={async () => {
                        await setCardStatementMode(
                          cs.card.id,
                          cs.month,
                          'manual_total',
                          parseMoneyInputToCents(inputVal),
                        );
                        onNotify('Fatura no modo total manual (itens ignorados para não somar em dobro).');
                      }}
                    >
                      Só total da fatura
                    </button>
                  </div>

                  {cs.mode === 'manual_total' ? (
                    <div className="form-stack">
                      {cs.hasManualOverrideOnItems && (
                        <div className="alert alert-warning">
                          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                          <span>
                            Existem {cs.itemsCount} compras somando {formatBRL(cs.itemizedTotalCents)} nesta fatura, mas <strong>elas não estão sendo somadas</strong> para evitar dupla contagem.
                          </span>
                        </div>
                      )}
                      <div className="row-wrap" style={{ alignItems: 'flex-end' }}>
                        <div className="field" style={{ flex: 1, minWidth: 180 }}>
                          <label>Valor total da fatura (R$)</label>
                          <input
                            className="input input-money"
                            inputMode="decimal"
                            placeholder="0,00"
                            value={inputVal}
                            onChange={(e) =>
                              setManualInputs((prev) => ({
                                ...prev,
                                [cs.statementId]: e.target.value,
                              }))
                            }
                          />
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={async () => {
                            await setCardStatementMode(
                              cs.card.id,
                              cs.month,
                              'manual_total',
                              parseMoneyInputToCents(inputVal),
                            );
                            onNotify('Total manual da fatura salvo.');
                          }}
                        >
                          Salvar total
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="list-stack">
                      {cs.items.length === 0 && cs.recurringItems.length === 0 ? (
                        <div className="empty-state" style={{ padding: 14 }}>
                          Nenhuma compra nesta fatura ainda.
                        </div>
                      ) : (
                        <>
                          {cs.items.map((item) => (
                            <div key={item.id} className="list-item" style={{ padding: '10px 12px' }}>
                              <div className="list-item-main">
                                <div className="list-item-title">
                                  <span>{item.description}</span>
                                  {item.installmentTotal && (
                                    <span className="badge badge-lilac">
                                      {item.installmentNumber}/{item.installmentTotal}
                                    </span>
                                  )}
                                </div>
                                <div className="list-item-meta">
                                  {formatDateBR(item.date)} • {item.category}
                                </div>
                              </div>
                              <div className="list-item-end">
                                <strong className="font-mono-num">{formatBRL(item.amountCents)}</strong>
                                <button
                                  type="button"
                                  className="icon-btn"
                                  style={{ width: 28, height: 28 }}
                                  onClick={() => handleDeleteTx(item)}
                                  aria-label="Excluir item"
                                >
                                  <Trash2 size={13} className="text-danger" />
                                </button>
                              </div>
                            </div>
                          ))}
                          {cs.recurringItems.map((rec, i) => (
                            <div key={`r-${i}`} className="list-item" style={{ padding: '10px 12px', borderStyle: 'dashed' }}>
                              <div className="list-item-main">
                                <div className="list-item-title">
                                  <Repeat size={13} className="text-warning" />
                                  <span>{rec.description}</span>
                                </div>
                                <div className="list-item-meta">Fixo no cartão • {rec.category}</div>
                              </div>
                              <strong className="font-mono-num">{formatBRL(rec.amountCents)}</strong>
                            </div>
                          ))}
                        </>
                      )}
                    </div>
                  )}

                  {/* Pagamento da fatura */}
                  <div
                    style={{
                      marginTop: 14,
                      paddingTop: 12,
                      borderTop: '1px solid var(--border)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <select
                      className="select"
                      style={{ maxWidth: 220 }}
                      value={payAccId}
                      disabled={cs.paid}
                      onChange={(e) =>
                        setPayCardAccount((prev) => ({
                          ...prev,
                          [cs.statementId]: e.target.value,
                        }))
                      }
                      aria-label="Conta para pagar a fatura"
                    >
                      {activeAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          Debitar de: {a.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className={`btn btn-sm ${cs.paid ? '' : 'btn-primary'}`}
                      onClick={async () => {
                        await toggleCardStatementPaid(
                          cs.card.id,
                          cs.month,
                          cs.effectiveTotalCents,
                          payAccId,
                          !cs.paid,
                        );
                        onNotify(
                          cs.paid
                            ? 'Pagamento da fatura desfeito e saldo estornado.'
                            : 'Fatura marcada como paga e descontada da conta.',
                        );
                      }}
                    >
                      <Check size={15} />
                      <span>{cs.paid ? 'Desfazer pagamento' : 'Marcar como paga'}</span>
                    </button>
                  </div>
                </section>
              );
            })
          )}
        </div>
      )}

      {/* ================= PARCELAS ================= */}
      {subTab === 'installments' && (
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Parcelas em andamento</h2>
              <span className="card-label">
                A partir de {formatMonthLabel(selectedMonth)}
              </span>
            </div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <span className="badge badge-lilac font-mono-num">
                {formatBRL(installmentPlans.reduce((s, p) => s + p.remainingTotalCents, 0))} restantes
              </span>
              <HelpCardButton topicId="parcelamentos" label="Ajuda sobre parcelamentos" />
            </div>
          </div>

          {installmentPlans.length === 0 ? (
            <div className="empty-state">
              Nenhum parcelamento restante a partir de {formatMonthLabel(selectedMonth)}.
            </div>
          ) : (
            <div className="list-stack">
              {installmentPlans.map((plan) => (
                <div key={plan.groupId} className="list-item">
                  <div className="list-item-main">
                    <div className="list-item-title">
                      <span>{plan.description}</span>
                      <span className="badge badge-lilac">
                        Faltam {plan.remainingCount}/{plan.installmentTotal}
                      </span>
                    </div>
                    <div className="list-item-meta">
                      {plan.sourceLabel} • {plan.category} • próxima ({plan.nextInstallmentNumber}/{plan.installmentTotal}) em{' '}
                      {formatMonthLabel(plan.nextMonth)}: {formatBRL(plan.nextAmountCents)}
                    </div>
                  </div>
                  <div className="list-item-end">
                    <strong className="font-mono-num">{formatBRL(plan.remainingTotalCents)}</strong>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 30, height: 30 }}
                      onClick={() => handleDeleteTx(plan.sampleTx)}
                      title="Excluir parcelamento"
                    >
                      <Trash2 size={13} className="text-danger" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ================= FIXAS (DESPESAS E RECEITAS RECORRENTES) ================= */}
      {subTab === 'recurring' && (
        <section className="card">
          <div className="card-header" style={{ flexWrap: 'wrap' }}>
            <div>
              <h2 className="card-title">Despesas e receitas fixas</h2>
              <span className="card-label">
                Mês exibido: <strong>{formatMonthLabel(selectedMonth)}</strong> — altere o valor ou pule só este mês quando precisar
              </span>
            </div>
            <div className="row-wrap">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => openCreateRec('expense')}
              >
                <Plus size={15} />
                <span>Adicionar despesa fixa</span>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => openCreateRec('income')}
              >
                <Plus size={15} />
                <span>Receita fixa</span>
              </button>
              <HelpCardButton topicId="despesas_fixas" label="Ajuda sobre despesas e receitas fixas" />
            </div>
          </div>

          {recurringRules.length === 0 ? (
            <div className="empty-state">
              Nenhuma despesa fixa cadastrada ainda (ex.: Passagem, Aluguel, Internet). Clique em{' '}
              <strong>Adicionar despesa fixa</strong> acima.
            </div>
          ) : (
            <div className="list-stack">
              {recurringRules.map((rule) => {
                const exception = rule.exceptions?.[selectedMonth];
                const isSkipped = Boolean(exception?.skipped);
                const hasMonthOverride = exception?.overrideAmountCents !== undefined;
                const monthAmountCents = hasMonthOverride
                  ? (exception!.overrideAmountCents as number)
                  : rule.amountCents;
                const materializedTx = monthTxs.find((tx) => tx.recurringRuleId === rule.id);
                const displayAmount = materializedTx ? materializedTx.amountCents : monthAmountCents;
                const payLabel =
                  rule.paymentMethod ??
                  (rule.sourceType === 'card' ? 'Cartão' : 'Conta');

                return (
                  <div
                    key={rule.id}
                    className="list-item"
                    style={{
                      flexWrap: 'wrap',
                      opacity: isSkipped ? 0.65 : 1,
                      borderStyle: isSkipped ? 'dashed' : 'solid',
                    }}
                  >
                    <div className="list-item-main" style={{ minWidth: 200 }}>
                      <div className="list-item-title">
                        <span>{rule.description}</span>
                        <span className={`badge ${rule.type === 'income' ? 'badge-green' : 'badge-yellow'}`}>
                          {rule.type === 'income' ? 'Receita fixa' : 'Despesa fixa'}
                        </span>
                        {isSkipped && <span className="badge badge-danger">Pulada neste mês</span>}
                        {!isSkipped && hasMonthOverride && (
                          <span className="badge badge-lilac">Valor ajustado no mês</span>
                        )}
                        {materializedTx?.paid && <span className="badge badge-green">Paga</span>}
                      </div>
                      <div className="list-item-meta">
                        Venc. dia {rule.dayOfMonth} • {rule.category} • {payLabel} (
                        {rule.sourceType === 'card'
                          ? cardMap.get(rule.sourceId) ?? 'Cartão'
                          : accountMap.get(rule.sourceId) ?? 'Conta'}
                        )
                        {hasMonthOverride ? ` • sugerido: ${formatBRL(rule.amountCents)}` : ''}
                      </div>
                    </div>

                    <div
                      className="list-item-end"
                      style={{ flexWrap: 'wrap', flexShrink: 1, minWidth: 0, maxWidth: '100%' }}
                    >
                      <strong
                        className={`font-mono-num ${rule.type === 'income' ? 'text-positive' : ''}`}
                        style={{ textDecoration: isSkipped ? 'line-through' : 'none' }}
                      >
                        {formatBRL(displayAmount)}
                      </strong>

                      {!isSkipped && !materializedTx && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setOverrideRule(rule);
                            setOverrideAmountInput(formatCentsForInput(monthAmountCents));
                          }}
                        >
                          Alterar valor
                        </button>
                      )}

                      {!materializedTx && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={async () => {
                            if (isSkipped) {
                              await unskipRecurringMonth(rule.id, selectedMonth);
                              onNotify(`"${rule.description}" reativada neste mês.`);
                            } else {
                              await skipRecurringMonth(rule.id, selectedMonth);
                              onNotify(`"${rule.description}" pulada apenas em ${formatMonthLabel(selectedMonth)}.`);
                            }
                          }}
                        >
                          <SkipForward size={13} />
                          <span>{isSkipped ? 'Reativar mês' : 'Pular este mês'}</span>
                        </button>
                      )}

                      {!isSkipped && !materializedTx && rule.sourceType === 'account' && (
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 32, height: 32 }}
                          title={rule.type === 'income' ? 'Marcar como recebida' : 'Marcar como paga'}
                          onClick={() =>
                            handleMaterializeRecurring(
                              {
                                rule,
                                month: selectedMonth,
                                date: `${selectedMonth}-${String(Math.min(28, rule.dayOfMonth)).padStart(2, '0')}`,
                                description: rule.description,
                                category: rule.category,
                                amountCents: monthAmountCents,
                                isVirtual: true,
                              },
                              true,
                            )
                          }
                        >
                          <Check size={15} />
                        </button>
                      )}

                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 32, height: 32 }}
                        onClick={() => openEditRec(rule)}
                        aria-label="Editar regra"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 32, height: 32 }}
                        onClick={async () => {
                          if (window.confirm(`Excluir regra "${rule.description}"?`)) {
                            await deleteRecurringRule(rule.id);
                            onNotify('Regra fixa excluída.');
                          }
                        }}
                        aria-label="Excluir regra"
                      >
                        <Trash2 size={14} className="text-danger" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Modal Novo / Editar Lançamento */}
      <Modal
        open={txModalOpen}
        title={editingTx ? 'Editar lançamento' : 'Novo lançamento'}
        onClose={() => setTxModalOpen(false)}
      >
        <form className="form-stack" onSubmit={handleSaveTx}>
          {!editingTx && (
            <div className="subtabs">
              {(['expense', 'income', 'transfer'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`subtab-btn ${txMode === m ? 'active' : ''}`}
                  onClick={() => {
                    setTxMode(m);
                    setTxCategory(
                      m === 'income' ? DEFAULT_INCOME_CATEGORIES[0] : DEFAULT_EXPENSE_CATEGORIES[0],
                    );
                    if (m !== 'expense') setTxSourceType('account');
                  }}
                >
                  {m === 'expense' ? 'Despesa' : m === 'income' ? 'Receita' : 'Transferir'}
                </button>
              ))}
            </div>
          )}

          {!editingTx && txMode === 'expense' && (
            <div className="field-row">
              <button
                type="button"
                className={`btn btn-sm ${txSourceType === 'account' ? 'btn-primary' : ''}`}
                onClick={() => {
                  setTxSourceType('account');
                  setTxSourceId(activeAccounts[0]?.id ?? '');
                }}
              >
                Conta / Caixinha
              </button>
              <button
                type="button"
                className={`btn btn-sm ${txSourceType === 'card' ? 'btn-primary' : ''}`}
                onClick={() => {
                  setTxSourceType('card');
                  setTxSourceId(activeCards[0]?.id ?? '');
                }}
              >
                Cartão de crédito
              </button>
            </div>
          )}

          <div className="field">
            <label>Descrição</label>
            <input
              className="input"
              placeholder={txMode === 'transfer' ? 'Ex.: Guardar na caixinha' : 'Ex.: Mercado'}
              value={txDesc}
              onChange={(e) => setTxDesc(e.target.value)}
              required
            />
          </div>

          <div className="field-row">
            <div className="field">
              <label>Valor (R$)</label>
              <input
                className="input input-money"
                inputMode="decimal"
                placeholder="0,00"
                value={txAmount}
                onChange={(e) => setTxAmount(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Data</label>
              <input
                className="input"
                type="date"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                required
              />
            </div>
          </div>

          {txMode !== 'transfer' && (
            <div className="field-row">
              <div className="field">
                <label>Categoria</label>
                <select
                  className="select"
                  value={txCategory}
                  onChange={(e) => setTxCategory(e.target.value)}
                >
                  {(txMode === 'income' ? DEFAULT_INCOME_CATEGORIES : DEFAULT_EXPENSE_CATEGORIES).map(
                    (cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ),
                  )}
                </select>
              </div>
              <div className="field">
                <label>{txSourceType === 'card' ? 'Cartão' : 'Conta / Caixinha'}</label>
                <select
                  className="select"
                  value={txSourceId}
                  onChange={(e) => setTxSourceId(e.target.value)}
                >
                  {txSourceType === 'card'
                    ? activeCards.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))
                    : activeAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                </select>
              </div>
            </div>
          )}

          {txMode === 'income' && txCategory === 'Salário' && !txIsFixed && (
            <div className="field">
              <label htmlFor="tx-salary-tag">Tipo de salário</label>
              <select
                id="tx-salary-tag"
                className="select"
                value={txSalaryTag}
                onChange={(e) => setTxSalaryTag(e.target.value as SalaryTag)}
              >
                <option value="regular">Salário mensal (entra na média da emergência)</option>
                <option value="thirteenth">13º salário (fora da média da emergência)</option>
                <option value="vacation">Férias (fora da média da emergência)</option>
              </select>
            </div>
          )}

          {txMode === 'transfer' && (
            <div className="field-row">
              <div className="field">
                <label>De</label>
                <select className="select" value={txSourceId} onChange={(e) => setTxSourceId(e.target.value)}>
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Para</label>
                <select className="select" value={txTargetId} onChange={(e) => setTxTargetId(e.target.value)}>
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {!editingTx && txMode !== 'transfer' && (
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 13,
                padding: '10px 12px',
                borderRadius: 14,
                background: txIsFixed ? 'rgba(243, 240, 181, 0.1)' : 'var(--surface-2)',
                border: `1px solid ${txIsFixed ? 'var(--accent-yellow)' : 'var(--border)'}`,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={txIsFixed}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setTxIsFixed(checked);
                  if (checked) {
                    setTxFixedDay(String(Number(txDate.slice(8, 10)) || 10));
                    setTxFixedStartMonth(getYearMonth(txDate));
                  }
                }}
              />
              <span>
                <strong>É fixa (repete todo mês)</strong>
                <span className="text-xs text-muted" style={{ display: 'block' }}>
                  Vai direto para Lançamentos → Fixas e entra nas previsões mensais.
                </span>
              </span>
            </label>
          )}

          {!editingTx && txIsFixed && txMode !== 'transfer' && (
            <div className="field-row">
              <div className="field">
                <label>Dia do vencimento</label>
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={31}
                  value={txFixedDay}
                  onChange={(e) => setTxFixedDay(e.target.value)}
                  required
                />
              </div>
              {txSourceType === 'account' ? (
                <div className="field">
                  <label>Forma de pagamento</label>
                  <select
                    className="select"
                    value={txFixedMethod}
                    onChange={(e) => setTxFixedMethod(e.target.value)}
                  >
                    {PAYMENT_METHODS.filter((pm) => pm !== 'Cartão').map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="field">
                  <label>A partir de</label>
                  <input
                    className="input"
                    type="month"
                    value={txFixedStartMonth}
                    onChange={(e) => setTxFixedStartMonth(e.target.value)}
                    required
                  />
                </div>
              )}
            </div>
          )}

          {!editingTx && txIsFixed && txMode !== 'transfer' && txSourceType === 'account' && (
            <div className="field">
              <label>A partir de</label>
              <input
                className="input"
                type="month"
                value={txFixedStartMonth}
                onChange={(e) => setTxFixedStartMonth(e.target.value)}
                required
              />
            </div>
          )}

          {!editingTx && !txIsFixed && txSourceType === 'card' && txMode === 'expense' && (
            <div className="field">
              <label>Parcelas</label>
              <input
                className="input"
                type="number"
                min={1}
                max={48}
                value={txInstallments}
                onChange={(e) => setTxInstallments(e.target.value)}
              />
              <span className="text-xs text-muted">
                Compras parceladas aparecem automaticamente nas faturas seguintes.
              </span>
            </div>
          )}

          {!txIsFixed && txSourceType === 'account' && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={txPaid}
                onChange={(e) => setTxPaid(e.target.checked)}
              />
              <span>
                {txMode === 'income' ? 'Já recebido (somar no saldo agora)' : 'Já pago (descontar do saldo agora)'}
              </span>
            </label>
          )}

          <div className="field">
            <label>Observações (opcional)</label>
            <input
              className="input"
              value={txNotes}
              onChange={(e) => setTxNotes(e.target.value)}
              placeholder="Detalhes adicionais"
            />
          </div>

          <button type="submit" className="btn btn-primary mt-1">
            Salvar lançamento
          </button>
        </form>
      </Modal>

      {/* Modal Regra Recorrente */}
      <Modal
        open={recModalOpen}
        title={
          editingRec
            ? 'Editar fixo'
            : recType === 'expense'
              ? 'Adicionar despesa fixa'
              : 'Adicionar receita fixa'
        }
        onClose={() => setRecModalOpen(false)}
      >
        <form className="form-stack" onSubmit={handleSaveRec}>
          <div className="subtabs">
            <button
              type="button"
              className={`subtab-btn ${recType === 'expense' ? 'active' : ''}`}
              onClick={() => {
                setRecType('expense');
                setRecCategory(DEFAULT_EXPENSE_CATEGORIES[1]);
              }}
            >
              Despesa fixa
            </button>
            <button
              type="button"
              className={`subtab-btn ${recType === 'income' ? 'active' : ''}`}
              onClick={() => {
                setRecType('income');
                setRecSourceType('account');
                setRecSourceId(activeAccounts[0]?.id ?? '');
                setRecCategory(DEFAULT_INCOME_CATEGORIES[0]);
              }}
            >
              Receita fixa
            </button>
          </div>

          <div className="field">
            <label>Nome</label>
            <input
              className="input"
              placeholder={recType === 'income' ? 'Ex.: Salário' : 'Ex.: Passagem, Aluguel'}
              value={recDesc}
              onChange={(e) => setRecDesc(e.target.value)}
              required
            />
          </div>

          <div className="field-row">
            <div className="field">
              <label>Valor sugerido (R$)</label>
              <input
                className="input input-money"
                inputMode="decimal"
                placeholder="0,00"
                value={recAmount}
                onChange={(e) => setRecAmount(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Dia do vencimento</label>
              <input
                className="input"
                type="number"
                min={1}
                max={31}
                value={recDay}
                onChange={(e) => setRecDay(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label>Categoria</label>
              <select className="select" value={recCategory} onChange={(e) => setRecCategory(e.target.value)}>
                {(recType === 'income' ? DEFAULT_INCOME_CATEGORIES : DEFAULT_EXPENSE_CATEGORIES).map(
                  (c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ),
                )}
              </select>
            </div>
            <div className="field">
              <label>Forma de pagamento</label>
              <select
                className="select"
                value={recPaymentMethod}
                onChange={(e) => {
                  const next = e.target.value;
                  setRecPaymentMethod(next);
                  if (next === 'Cartão' && activeCards.length > 0 && recType === 'expense') {
                    setRecSourceType('card');
                    setRecSourceId(activeCards[0].id);
                  } else {
                    setRecSourceType('account');
                    setRecSourceId(activeAccounts[0]?.id ?? '');
                  }
                }}
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label>{recSourceType === 'card' ? 'Cartão vinculado' : 'Conta / Caixinha'}</label>
            <select
              className="select"
              value={`${recSourceType}:${recSourceId}`}
              onChange={(e) => {
                const [st, sid] = e.target.value.split(':');
                setRecSourceType(st as 'account' | 'card');
                setRecSourceId(sid);
              }}
            >
              {activeAccounts.map((a) => (
                <option key={a.id} value={`account:${a.id}`}>
                  {a.name}
                </option>
              ))}
              {recType === 'expense' &&
                activeCards.map((c) => (
                  <option key={c.id} value={`card:${c.id}`}>
                    Cartão: {c.name}
                  </option>
                ))}
            </select>
          </div>

          <div className="field-row">
            <div className="field">
              <label>A partir de</label>
              <input
                className="input"
                type="month"
                value={recStartMonth}
                onChange={(e) => setRecStartMonth(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Até (opcional)</label>
              <input
                className="input"
                type="month"
                value={recEndMonth}
                onChange={(e) => setRecEndMonth(e.target.value)}
              />
            </div>
          </div>

          <button type="submit" className="btn btn-primary mt-1">
            Salvar
          </button>
        </form>
      </Modal>

      {/* Modal Alterar Valor Só Deste Mês */}
      <Modal
        open={Boolean(overrideRule)}
        title={`Valor em ${formatMonthLabel(selectedMonth)}`}
        onClose={() => setOverrideRule(null)}
      >
        <form
          className="form-stack"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!overrideRule) return;
            const cents = parseMoneyInputToCents(overrideAmountInput);
            if (cents <= 0) {
              onNotify('Informe um valor maior que zero.');
              return;
            }
            await setRecurringMonthOverride(overrideRule.id, selectedMonth, cents);
            setOverrideRule(null);
            onNotify(`Valor ajustado apenas em ${formatMonthLabel(selectedMonth)}.`);
          }}
        >
          <p className="text-xs text-muted" style={{ margin: 0 }}>
            Despesa: <strong>{overrideRule?.description}</strong> (valor sugerido padrão:{' '}
            {overrideRule ? formatBRL(overrideRule.amountCents) : ''}). Esta alteração vale somente para{' '}
            <strong>{formatMonthLabel(selectedMonth)}</strong>.
          </p>
          <div className="field">
            <label>Valor neste mês (R$)</label>
            <input
              className="input input-money"
              inputMode="decimal"
              value={overrideAmountInput}
              onChange={(e) => setOverrideAmountInput(e.target.value)}
              required
            />
          </div>
          <div className="row-wrap">
            <button type="submit" className="btn btn-primary">
              Salvar para este mês
            </button>
            <button
              type="button"
              className="btn"
              onClick={async () => {
                if (!overrideRule) return;
                await setRecurringMonthOverride(overrideRule.id, selectedMonth, null);
                setOverrideRule(null);
                onNotify('Voltou ao valor sugerido padrão.');
              }}
            >
              Usar valor sugerido
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
