import {
  Ban,
  Calculator,
  CheckCircle2,
  Clock,
  Pencil,
  Plus,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { GradientProgressBar } from '../components/GradientProgressBar';
import { HelpCardButton } from '../components/HelpTooltip';
import { Modal } from '../components/Modal';
import {
  deleteDebt,
  markDebtUncollectible,
  recordDebtPayment,
  restoreDeletedDebt,
  saveDebt,
  type DeleteDebtPaymentMode,
  type DeletedDebtUndoSnapshot,
} from '../db/actions';
import {
  buildDefaultInstallmentDates,
  calculateInterest,
  computeDebtStatus,
  computeDebtTerms,
  formatTransferMethod,
  getDebtLentMethod,
  getDebtPaidCents,
  getDebtReceivedMethodsSummary,
  getDebtRemainingCents,
  getDebtSummary,
  isDebtOverdue,
  splitTransferMethod,
} from '../domain/debts';
import {
  formatBRL,
  formatCentsForInput,
  formatDateBR,
  formatPercent,
  getTodayIso,
  parseMoneyInputToCents,
} from '../domain/money';
import {
  DEBT_TRANSFER_METHODS,
  type Account,
  type Debt,
  type DebtInterestMode,
  type DebtInterestRegime,
  type DebtInterestScope,
} from '../domain/types';

interface DebtsPageProps {
  debts: Debt[];
  accounts: Account[];
  onNotify: (msg: string) => void;
}

type DebtFilter = 'all' | 'open' | 'overdue' | 'partial' | 'paid' | 'uncollectible';

export function DebtsPage({ debts, accounts, onNotify }: DebtsPageProps) {
  const [subTab, setSubTab] = useState<'list' | 'calculator'>('list');
  const [filter, setFilter] = useState<DebtFilter>('all');

  const activeAccounts = useMemo(() => accounts.filter((a) => !a.archived), [accounts]);
  const today = getTodayIso();

  // Modal de nova / editar dívida
  const [debtModalOpen, setDebtModalOpen] = useState(false);
  const [editingDebt, setEditingDebt] = useState<Debt | null>(null);
  const [debtorName, setDebtorName] = useState('');
  const [debtAmount, setDebtAmount] = useState(''); // valor emprestado
  const [debtInterestMode, setDebtInterestMode] = useState<DebtInterestMode>('none');
  const [debtFinalMode, setDebtFinalMode] = useState<'total' | 'per_installment'>('total');
  const [debtFinalAmount, setDebtFinalAmount] = useState('');
  const [debtPerInstallment, setDebtPerInstallment] = useState('');
  const [debtInterestPercent, setDebtInterestPercent] = useState('');
  const [debtInterestScope, setDebtInterestScope] = useState<DebtInterestScope>('total');
  const [debtInterestRegime, setDebtInterestRegime] = useState<DebtInterestRegime>('simple');
  const [debtInterestMonths, setDebtInterestMonths] = useState('1');
  const [debtInstallments, setDebtInstallments] = useState('1');
  const [debtInstallmentDates, setDebtInstallmentDates] = useState<string[]>([today]);
  const [debtDate, setDebtDate] = useState(today);
  const [debtMethod, setDebtMethod] = useState<string>('Pix');
  const [debtMethodOther, setDebtMethodOther] = useState('');
  const [debtExpectedReceive, setDebtExpectedReceive] = useState('');
  const [debtExpectedReceiveOther, setDebtExpectedReceiveOther] = useState('');
  const [editingPaymentMethods, setEditingPaymentMethods] = useState<
    Record<string, { base: string; detail: string }>
  >({});
  const [debtExpected, setDebtExpected] = useState(today);
  const [debtNotes, setDebtNotes] = useState('');

  // Modal de pagamento parcial/total
  const [payDebt, setPayDebt] = useState<Debt | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(today);
  const [payMethod, setPayMethod] = useState<string>('Pix');
  const [payMethodOther, setPayMethodOther] = useState('');
  const [payAccountId, setPayAccountId] = useState(activeAccounts[0]?.id ?? '');

  // Exclusão de dívida + Desfazer (8s)
  const [deleteTargetDebt, setDeleteTargetDebt] = useState<Debt | null>(null);
  const [deleteMode, setDeleteMode] = useState<DeleteDebtPaymentMode>('revert_payments');
  const [undoState, setUndoState] = useState<{
    snapshot: DeletedDebtUndoSnapshot;
    message: string;
  } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const accountNameById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.name])),
    [accounts],
  );

  const deletePaymentSummary = useMemo(() => {
    if (!deleteTargetDebt) return { totalCents: 0, byAccount: [] as { name: string; amountCents: number }[] };
    const map = new Map<string, number>();
    let totalCents = 0;
    for (const p of deleteTargetDebt.payments) {
      totalCents += p.amountCents;
      const key = accountNameById.get(p.accountId) ?? 'Conta vinculada';
      map.set(key, (map.get(key) ?? 0) + p.amountCents);
    }
    return {
      totalCents,
      byAccount: Array.from(map.entries()).map(([name, amountCents]) => ({ name, amountCents })),
    };
  }, [deleteTargetDebt, accountNameById]);

  function openDeleteDebtModal(debt: Debt) {
    setDeleteTargetDebt(debt);
    setDeleteMode('revert_payments');
  }

  async function handleConfirmDeleteDebt() {
    if (!deleteTargetDebt) return;
    const target = deleteTargetDebt;
    const hasPayments = target.payments.length > 0;
    const mode: DeleteDebtPaymentMode = hasPayments ? deleteMode : 'keep_payments';
    const snapshot = await deleteDebt(target.id, mode);
    setDeleteTargetDebt(null);
    if (!snapshot) return;

    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    const msg = hasPayments
      ? mode === 'revert_payments'
        ? `Dívida "${target.debtorName}" excluída e pagamentos desfeitos.`
        : `Dívida "${target.debtorName}" excluída (pagamentos mantidos).`
      : `Dívida "${target.debtorName}" excluída.`;
    setUndoState({ snapshot, message: msg });
    undoTimerRef.current = window.setTimeout(() => {
      setUndoState(null);
    }, 8000);
  }

  async function handleUndoDeleteDebt() {
    if (!undoState) return;
    const snap = undoState.snapshot;
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    setUndoState(null);
    await restoreDeletedDebt(snap);
    onNotify('Exclusão desfeita! Dívida e saldos restaurados.');
  }

  // Calculadora de juros
  const [calcPrincipal, setCalcPrincipal] = useState('1000,00');
  const [calcContrib, setCalcContrib] = useState('0,00');
  const [calcRate, setCalcRate] = useState('1');
  const [calcRatePeriod, setCalcRatePeriod] = useState<'monthly' | 'annual'>('monthly');
  const [calcDuration, setCalcDuration] = useState('12');
  const [calcUnit, setCalcUnit] = useState<'months' | 'years'>('months');

  const totalOpenCents = useMemo(
    () =>
      debts
        .filter((d) => {
          const st = computeDebtStatus(d);
          return st === 'open' || st === 'partial';
        })
        .reduce((sum, d) => sum + getDebtRemainingCents(d), 0),
    [debts],
  );

  const overdueCount = useMemo(
    () => debts.filter((d) => isDebtOverdue(d, today)).length,
    [debts, today],
  );

  const filteredDebts = useMemo(() => {
    return debts
      .filter((d) => {
        const st = computeDebtStatus(d);
        if (filter === 'all') return true;
        if (filter === 'overdue') return isDebtOverdue(d, today);
        return st === filter;
      })
      .sort((a, b) => a.expectedDate.localeCompare(b.expectedDate));
  }, [debts, filter, today]);

  const interestResult = useMemo(() => {
    const rate = Number(calcRate.replace(',', '.')) || 0;
    const duration = Number(calcDuration) || 1;
    return calculateInterest({
      principalCents: parseMoneyInputToCents(calcPrincipal),
      monthlyContributionCents: parseMoneyInputToCents(calcContrib),
      ratePercent: rate,
      ratePeriod: calcRatePeriod,
      duration,
      durationUnit: calcUnit,
    });
  }, [calcPrincipal, calcContrib, calcRate, calcRatePeriod, calcDuration, calcUnit]);

  const draftTerms = useMemo(() => {
    const count = Math.max(1, Math.min(48, Number(debtInstallments) || 1));
    const principalCents = parseMoneyInputToCents(debtAmount);
    const interestPct = Number(debtInterestPercent.replace(',', '.')) || 0;
    const months = Math.max(1, Number(debtInterestMonths) || count);

    return computeDebtTerms({
      principalCents,
      interestMode: debtInterestMode,
      finalAmountCents:
        debtInterestMode === 'final_amount' && debtFinalMode === 'total'
          ? parseMoneyInputToCents(debtFinalAmount)
          : undefined,
      perInstallmentCents:
        debtInterestMode === 'final_amount' && debtFinalMode === 'per_installment'
          ? parseMoneyInputToCents(debtPerInstallment)
          : undefined,
      interestPercent: interestPct,
      interestScope: debtInterestScope,
      interestRegime: debtInterestRegime,
      interestMonths: months,
      installmentCount: count,
    });
  }, [
    debtAmount,
    debtInterestMode,
    debtFinalMode,
    debtFinalAmount,
    debtPerInstallment,
    debtInterestPercent,
    debtInterestScope,
    debtInterestRegime,
    debtInterestMonths,
    debtInstallments,
  ]);

  function syncInstallmentCount(rawCount: string, baseDate = debtExpected) {
    setDebtInstallments(rawCount);
    const count = Math.max(1, Math.min(48, Number(rawCount) || 1));
    const defaults = buildDefaultInstallmentDates(baseDate, count);
    setDebtInstallmentDates((prev) => defaults.map((d, i) => prev[i] ?? d));
    if (debtInterestScope === 'monthly') {
      setDebtInterestMonths(String(count));
    }
  }

  function openCreateDebt() {
    setEditingDebt(null);
    setDebtorName('');
    setDebtAmount('');
    setDebtInterestMode('none');
    setDebtFinalMode('total');
    setDebtFinalAmount('');
    setDebtPerInstallment('');
    setDebtInterestPercent('');
    setDebtInterestScope('total');
    setDebtInterestRegime('simple');
    setDebtInterestMonths('1');
    setDebtInstallments('1');
    setDebtInstallmentDates([today]);
    setDebtDate(today);
    setDebtMethod('Pix');
    setDebtMethodOther('');
    setDebtExpectedReceive('');
    setDebtExpectedReceiveOther('');
    setEditingPaymentMethods({});
    setDebtExpected(today);
    setDebtNotes('');
    setDebtModalOpen(true);
  }

  function openEditDebt(debt: Debt) {
    const summary = getDebtSummary(debt);
    const lentParsed = splitTransferMethod(getDebtLentMethod(debt));
    const expectedParsed = debt.expectedReceiveMethod
      ? splitTransferMethod(debt.expectedReceiveMethod)
      : { base: '', detail: '' };
    const nextPaymentMethods: Record<string, { base: string; detail: string }> = {};
    for (const p of debt.payments) {
      nextPaymentMethods[p.id] = splitTransferMethod(p.method);
    }

    setEditingDebt(debt);
    setDebtorName(debt.debtorName);
    setDebtAmount(formatCentsForInput(summary.principalCents));
    const mode: DebtInterestMode =
      debt.interestMode ?? (summary.hasInterest ? 'final_amount' : 'none');
    setDebtInterestMode(mode);
    setDebtFinalMode('total');
    setDebtFinalAmount(formatCentsForInput(summary.totalToReceiveCents));
    setDebtPerInstallment(formatCentsForInput(summary.perInstallmentCents));
    setDebtInterestPercent(
      debt.interestPercent !== undefined ? String(debt.interestPercent).replace('.', ',') : '',
    );
    setDebtInterestScope(debt.interestScope ?? 'total');
    setDebtInterestRegime(debt.interestRegime ?? 'simple');
    setDebtInterestMonths(String(debt.interestMonths ?? summary.installmentCount));
    setDebtInstallments(String(summary.installmentCount));
    setDebtInstallmentDates(
      debt.installmentSchedule && debt.installmentSchedule.length > 0
        ? debt.installmentSchedule.map((i) => i.dueDate)
        : buildDefaultInstallmentDates(debt.expectedDate, summary.installmentCount),
    );
    setDebtDate(debt.date);
    setDebtMethod(lentParsed.base);
    setDebtMethodOther(lentParsed.detail);
    setDebtExpectedReceive(expectedParsed.base);
    setDebtExpectedReceiveOther(expectedParsed.detail);
    setEditingPaymentMethods(nextPaymentMethods);
    setDebtExpected(debt.expectedDate);
    setDebtNotes(debt.notes ?? '');
    setDebtModalOpen(true);
  }

  async function handleSaveDebt(e: React.FormEvent) {
    e.preventDefault();
    if (!debtorName.trim() || draftTerms.principalCents <= 0) {
      onNotify('Informe quem deve e o valor emprestado.');
      return;
    }
    if (draftTerms.totalToReceiveCents <= 0) {
      onNotify('O total a receber deve ser maior que zero.');
      return;
    }

    const dates = buildDefaultInstallmentDates(debtExpected, draftTerms.installmentCount).map(
      (fallback, idx) => debtInstallmentDates[idx] || fallback,
    );
    const installmentSchedule =
      draftTerms.installmentCount > 1
        ? draftTerms.installmentAmountsCents.map((amountCents, idx) => ({
            number: idx + 1,
            dueDate: dates[idx],
            amountCents,
          }))
        : undefined;

    const lentMethod = formatTransferMethod(debtMethod, debtMethodOther);
    const expectedReceiveMethod = debtExpectedReceive
      ? formatTransferMethod(debtExpectedReceive, debtExpectedReceiveOther)
      : undefined;
    const updatedPaymentMethods: Record<string, string> = {};
    if (editingDebt) {
      for (const p of editingDebt.payments) {
        const entry = editingPaymentMethods[p.id];
        if (entry) {
          updatedPaymentMethods[p.id] = formatTransferMethod(entry.base, entry.detail);
        }
      }
    }

    await saveDebt({
      id: editingDebt?.id,
      debtorName,
      originalAmountCents: draftTerms.totalToReceiveCents,
      principalAmountCents: draftTerms.principalCents,
      interestMode: debtInterestMode,
      interestPercent:
        debtInterestMode === 'percent'
          ? Number(debtInterestPercent.replace(',', '.')) || 0
          : undefined,
      interestScope: debtInterestMode === 'percent' ? debtInterestScope : undefined,
      interestRegime:
        debtInterestMode === 'percent' && debtInterestScope === 'monthly'
          ? debtInterestRegime
          : undefined,
      interestMonths:
        debtInterestMode === 'percent' && debtInterestScope === 'monthly'
          ? Math.max(1, Number(debtInterestMonths) || draftTerms.installmentCount)
          : undefined,
      installmentCount: draftTerms.installmentCount,
      installmentSchedule,
      date: debtDate,
      paymentMethod: lentMethod,
      lentMethod,
      expectedReceiveMethod,
      expectedDate: installmentSchedule ? installmentSchedule[0].dueDate : debtExpected,
      notes: debtNotes,
      updatedPaymentMethods: editingDebt ? updatedPaymentMethods : undefined,
    });
    setDebtModalOpen(false);
    setEditingDebt(null);
    onNotify(
      editingDebt
        ? editingDebt.payments.length > 0
          ? 'Dívida atualizada! Todos os pagamentos recebidos foram preservados.'
          : 'Dívida atualizada.'
        : 'Dívida registrada. Só entra no caixa quando você marcar como recebida.',
    );
  }

  async function handleConfirmPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payDebt) return;
    const amountCents = parseMoneyInputToCents(payAmount);
    if (amountCents <= 0) {
      onNotify('Informe um valor recebido maior que zero.');
      return;
    }
    const receivedMethod = formatTransferMethod(payMethod, payMethodOther);
    await recordDebtPayment(payDebt.id, {
      amountCents,
      date: payDate,
      method: receivedMethod,
      accountId: payAccountId || activeAccounts[0]?.id,
    });
    setPayDebt(null);
    setPayMethodOther('');
    onNotify(`Recebimento via ${receivedMethod} confirmado e somado ao saldo da conta escolhida.`);
  }

  const maxInterestBar = Math.max(
    1,
    interestResult.compoundTotalCents,
    interestResult.simpleTotalCents,
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <header className="page-header">
        <div>
          <span className="card-label">Valores a receber e simulações</span>
          <h1>Dívidas</h1>
        </div>
        {subTab === 'list' && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={openCreateDebt}
          >
            <Plus size={16} />
            <span>Nova dívida</span>
          </button>
        )}
      </header>

      <div className="subtabs">
        <button
          type="button"
          className={`subtab-btn ${subTab === 'list' ? 'active' : ''}`}
          onClick={() => setSubTab('list')}
        >
          Quem me deve
        </button>
        <button
          type="button"
          className={`subtab-btn ${subTab === 'calculator' ? 'active' : ''}`}
          onClick={() => setSubTab('calculator')}
        >
          Calculadora de Juros
        </button>
      </div>

      {subTab === 'list' && (
        <>
          <section className="grid-2">
            <div className="card card-compact">
              <span className="card-label">Em aberto a receber</span>
              <div className="metric-value font-mono-num" style={{ marginTop: 4 }}>
                {formatBRL(totalOpenCents)}
              </div>
              <span className="text-xs text-muted">Fora do saldo até você confirmar</span>
            </div>
            <div className="card card-compact">
              <span className="card-label">Em atraso</span>
              <div
                className={`metric-value font-mono-num ${overdueCount > 0 ? 'text-danger' : ''}`}
                style={{ marginTop: 4 }}
              >
                {overdueCount}
              </div>
              <span className="text-xs text-muted">Nada é apagado automaticamente</span>
            </div>
          </section>

          <section className="card">
            <div className="row-between mb-2" style={{ alignItems: 'flex-start', gap: 8 }}>
              <div className="row-wrap">
              {(
                [
                  ['all', 'Todas'],
                  ['open', 'Em aberto'],
                  ['overdue', 'Atrasadas'],
                  ['partial', 'Parciais'],
                  ['paid', 'Quitadas'],
                  ['uncollectible', 'Não vou receber'],
                ] as [DebtFilter, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`btn btn-sm ${filter === key ? 'btn-primary' : ''}`}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </button>
              ))}
              </div>
              <HelpCardButton topicId="dividas_a_receber" label="Ajuda sobre dívidas a receber" />
            </div>

            {filteredDebts.length === 0 ? (
              <div className="empty-state">Nenhuma dívida nesse filtro.</div>
            ) : (
              <div className="list-stack">
                {filteredDebts.map((debt) => {
                  const status = computeDebtStatus(debt);
                  const summary = getDebtSummary(debt);
                  const paidCents = getDebtPaidCents(debt);
                  const remainingCents = getDebtRemainingCents(debt);
                  const overdue = isDebtOverdue(debt, today);
                  const pct =
                    debt.originalAmountCents > 0
                      ? Math.round((paidCents / debt.originalAmountCents) * 100)
                      : 0;

                  return (
                    <div
                      key={debt.id}
                      className="card card-compact"
                      style={{ background: 'var(--surface-2)', boxShadow: 'none' }}
                    >
                      <div className="row-between">
                        <div>
                          <div className="list-item-title">
                            <span>{debt.debtorName}</span>
                            {overdue && (
                              <span className="badge badge-danger">
                                <Clock size={11} /> Atrasada
                              </span>
                            )}
                            {status === 'partial' && <span className="badge badge-yellow">Parcial</span>}
                            {status === 'paid' && <span className="badge badge-green">Recebida</span>}
                            {status === 'uncollectible' && (
                              <span className="badge badge-danger">Não vou receber</span>
                            )}
                            {summary.hasInterest ? (
                              <span className="badge badge-lilac">
                                Ganho: {summary.gainCents >= 0 ? '+' : ''}
                                {formatBRL(summary.gainCents)} ({formatPercent(summary.gainPercent)})
                              </span>
                            ) : (
                              <span className="badge">Sem juros</span>
                            )}
                            {summary.installmentCount > 1 && (
                              <span className="badge badge-yellow">
                                {summary.installmentCount}x de {formatBRL(summary.perInstallmentCents)}
                              </span>
                            )}
                          </div>
                          <div className="list-item-meta">
                            Emprestado: <strong>{formatBRL(summary.principalCents)}</strong> • Total a receber:{' '}
                            <strong>{formatBRL(summary.totalToReceiveCents)}</strong> •{' '}
                            {summary.installmentCount > 1 ? '1ª parcela' : 'Previsão'}: {formatDateBR(debt.expectedDate)}
                          </div>
                          <div className="list-item-meta">
                            Emprestado via: <strong>{getDebtLentMethod(debt)}</strong>
                            {debt.expectedReceiveMethod && status !== 'paid' && (
                              <>
                                {' '}• Previsto receber via: <strong>{debt.expectedReceiveMethod}</strong>
                              </>
                            )}
                            {debt.payments.length > 0 && (
                              <>
                                {' '}• Recebido via: <strong>{getDebtReceivedMethodsSummary(debt)}</strong>
                              </>
                            )}
                          </div>
                          {debt.installmentSchedule && debt.installmentSchedule.length > 1 && (
                            <div className="row-wrap mt-1" style={{ gap: 6 }}>
                              {debt.installmentSchedule.map((inst) => (
                                <span key={inst.number} className="text-xs text-muted font-mono-num">
                                  {inst.number}ª: {formatDateBR(inst.dueDate)} ({formatBRL(inst.amountCents)})
                                </span>
                              ))}
                            </div>
                          )}
                          {debt.notes && (
                            <div className="list-item-meta" style={{ fontStyle: 'italic' }}>
                              {debt.notes}
                            </div>
                          )}
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <span className="card-label">
                            {status === 'paid' ? 'Total quitado' : 'Falta receber'}
                          </span>
                          <strong className="metric-value-sm font-mono-num">
                            {formatBRL(status === 'paid' ? debt.originalAmountCents : remainingCents)}
                          </strong>
                        </div>
                      </div>

                      {debt.payments.length > 0 && (
                        <div className="mt-2">
                          <GradientProgressBar
                            percent={pct}
                            metaLeftLabel="Original"
                            metaLeftValue={formatBRL(debt.originalAmountCents)}
                            metaCenterLabel="Recebido"
                            metaCenterValue={formatBRL(paidCents)}
                            metaRightLabel="Restante"
                            metaRightValue={formatBRL(remainingCents)}
                          />
                          <div className="text-xs text-muted mt-1" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            {debt.payments.map((p) => (
                              <span key={p.id}>
                                • Recebido em {formatDateBR(p.date)} • via <strong>{p.method}</strong>:{' '}
                                <strong className="font-mono-num">{formatBRL(p.amountCents)}</strong>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="row-wrap mt-2">
                        {status !== 'paid' && status !== 'uncollectible' && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => {
                              const defaultReceive = debt.expectedReceiveMethod
                                ? splitTransferMethod(debt.expectedReceiveMethod)
                                : { base: 'Pix', detail: '' };
                              setPayDebt(debt);
                              setPayAmount(formatCentsForInput(remainingCents));
                              setPayDate(today);
                              setPayMethod(defaultReceive.base);
                              setPayMethodOther(defaultReceive.detail);
                              setPayAccountId(activeAccounts[0]?.id ?? '');
                            }}
                          >
                            <CheckCircle2 size={14} />
                            <span>Registrar recebimento</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => openEditDebt(debt)}
                        >
                          <Pencil size={13} />
                          <span>Editar</span>
                        </button>
                        {status !== 'paid' && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={async () => {
                              await markDebtUncollectible(debt.id, status !== 'uncollectible');
                              onNotify(
                                status === 'uncollectible'
                                  ? 'Dívida reaberta (histórico preservado).'
                                  : 'Marcada como "Não vou receber". Nada foi apagado.',
                              );
                            }}
                          >
                            <Ban size={14} />
                            <span>
                              {status === 'uncollectible' ? 'Reabrir dívida' : 'Não vou receber'}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          aria-label={`Excluir dívida de ${debt.debtorName}`}
                          onClick={() => openDeleteDebtModal(debt)}
                        >
                          <Trash2 size={13} />
                          <span>Excluir</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {subTab === 'calculator' && (
        <div className="grid-split">
          <section className="card">
            <div className="card-header">
              <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Calculator size={17} style={{ color: 'var(--accent-yellow)' }} />
                Simulador de juros
              </h2>
              <HelpCardButton topicId="juros_simples_compostos" label="Ajuda sobre juros simples e compostos" />
            </div>

            <div className="form-stack">
              <div className="field-row">
                <div className="field">
                  <label>Valor inicial (R$)</label>
                  <input
                    className="input input-money"
                    inputMode="decimal"
                    value={calcPrincipal}
                    onChange={(e) => setCalcPrincipal(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Aporte mensal (opcional)</label>
                  <input
                    className="input input-money"
                    inputMode="decimal"
                    value={calcContrib}
                    onChange={(e) => setCalcContrib(e.target.value)}
                  />
                </div>
              </div>

              <div className="field-row">
                <div className="field">
                  <label>Taxa de juros (%)</label>
                  <input
                    className="input"
                    inputMode="decimal"
                    value={calcRate}
                    onChange={(e) => setCalcRate(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Período da taxa</label>
                  <select
                    className="select"
                    value={calcRatePeriod}
                    onChange={(e) => setCalcRatePeriod(e.target.value as 'monthly' | 'annual')}
                  >
                    <option value="monthly">ao mês</option>
                    <option value="annual">ao ano</option>
                  </select>
                </div>
              </div>

              <div className="field-row">
                <div className="field">
                  <label>Prazo</label>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    max={600}
                    value={calcDuration}
                    onChange={(e) => setCalcDuration(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Unidade</label>
                  <select
                    className="select"
                    value={calcUnit}
                    onChange={(e) => setCalcUnit(e.target.value as 'months' | 'years')}
                  >
                    <option value="months">meses</option>
                    <option value="years">anos</option>
                  </select>
                </div>
              </div>
            </div>
          </section>

          <section className="card">
            <h2 className="card-title mb-2">Comparativo: Simples vs. Compostos</h2>

            <div className="form-stack">
              <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                <span className="card-label">Total aportado</span>
                <div className="metric-value font-mono-num">{formatBRL(interestResult.investedCents)}</div>
              </div>

              <div>
                <div className="row-between text-xs mb-2">
                  <span>Juros simples</span>
                  <strong className="font-mono-num">
                    {formatBRL(interestResult.simpleTotalCents)} (juros: {formatBRL(interestResult.simpleInterestCents)})
                  </strong>
                </div>
                <div className="compare-track">
                  <div
                    className="compare-fill"
                    style={{
                      width: `${Math.round((interestResult.simpleTotalCents / maxInterestBar) * 100)}%`,
                      background: 'var(--accent-yellow)',
                    }}
                  />
                </div>
              </div>

              <div>
                <div className="row-between text-xs mb-2">
                  <span>Juros compostos</span>
                  <strong className="font-mono-num text-positive">
                    {formatBRL(interestResult.compoundTotalCents)} (juros: {formatBRL(interestResult.compoundInterestCents)})
                  </strong>
                </div>
                <div className="compare-track">
                  <div
                    className="compare-fill"
                    style={{
                      width: `${Math.round((interestResult.compoundTotalCents / maxInterestBar) * 100)}%`,
                      background: 'var(--gradient-signature)',
                    }}
                  />
                </div>
              </div>

              <div className="alert alert-success">
                <span>
                  Diferença a favor dos juros compostos:{' '}
                  <strong className="font-mono-num">{formatBRL(interestResult.differenceCents)}</strong> em{' '}
                  {interestResult.totalMonths} mês(es).
                </span>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Modal Nova / Editar Dívida */}
      <Modal
        open={debtModalOpen}
        title={editingDebt ? 'Editar dívida' : 'Registrar quem me deve'}
        onClose={() => {
          setDebtModalOpen(false);
          setEditingDebt(null);
        }}
      >
        <form className="form-stack" onSubmit={handleSaveDebt}>
          {editingDebt && editingDebt.payments.length > 0 && (() => {
            const alreadyPaid = getDebtPaidCents(editingDebt);
            const willSettle =
              draftTerms.totalToReceiveCents > 0 && draftTerms.totalToReceiveCents <= alreadyPaid;
            return (
              <div className={`alert ${willSettle ? 'alert-warning' : 'alert-success'}`} style={{ fontSize: 12 }}>
                <span>
                  {editingDebt.payments.length} pagamento(s) já recebido(s) somando{' '}
                  <strong className="font-mono-num">{formatBRL(alreadyPaid)}</strong> serão preservados.
                  {willSettle
                    ? ' Como o total a receber é menor ou igual ao já recebido, a dívida ficará marcada como quitada.'
                    : ''}
                </span>
              </div>
            );
          })()}
          <div className="field">
            <label>Nome da pessoa</label>
            <input
              className="input"
              value={debtorName}
              onChange={(e) => setDebtorName(e.target.value)}
              placeholder="Ex.: João"
              required
            />
          </div>
          <div className="field-row">
            <div className="field">
              <label>Valor emprestado (R$)</label>
              <input
                className="input input-money"
                inputMode="decimal"
                placeholder="Ex.: 500,00"
                value={debtAmount}
                onChange={(e) => setDebtAmount(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Como emprestei</label>
              <select
                className="select"
                value={debtMethod}
                onChange={(e) => {
                  setDebtMethod(e.target.value);
                  if (e.target.value !== 'Outro') setDebtMethodOther('');
                }}
              >
                {DEBT_TRANSFER_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {debtMethod === 'Outro' && (
            <div className="field">
              <label>Especifique como emprestou (opcional)</label>
              <input
                className="input"
                placeholder="Ex.: Cheque, Cartão, Permuta"
                value={debtMethodOther}
                onChange={(e) => setDebtMethodOther(e.target.value)}
              />
            </div>
          )}

          <div className="field-row">
            <div className="field">
              <label>Como pretende receber (opcional)</label>
              <select
                className="select"
                value={debtExpectedReceive}
                onChange={(e) => {
                  setDebtExpectedReceive(e.target.value);
                  if (e.target.value !== 'Outro') setDebtExpectedReceiveOther('');
                }}
              >
                <option value="">A definir</option>
                {DEBT_TRANSFER_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            {debtExpectedReceive === 'Outro' ? (
              <div className="field">
                <label>Especifique como pretende receber</label>
                <input
                  className="input"
                  placeholder="Ex.: Cheque, Depósito"
                  value={debtExpectedReceiveOther}
                  onChange={(e) => setDebtExpectedReceiveOther(e.target.value)}
                />
              </div>
            ) : (
              <div />
            )}
          </div>

          <div className="field-row">
            <div className="field">
              <label>Juros</label>
              <select
                className="select"
                value={debtInterestMode}
                onChange={(e) => setDebtInterestMode(e.target.value as DebtInterestMode)}
              >
                <option value="none">Sem juros</option>
                <option value="final_amount">Valor final / por parcela</option>
                <option value="percent">Porcentagem (%)</option>
              </select>
            </div>
            <div className="field">
              <label>Parcelas</label>
              <input
                className="input"
                type="number"
                min={1}
                max={48}
                value={debtInstallments}
                onChange={(e) => syncInstallmentCount(e.target.value)}
              />
            </div>
          </div>

          {debtInterestMode === 'final_amount' && (
            <div className="form-stack" style={{ gap: 8 }}>
              {draftTerms.installmentCount > 1 && (
                <div className="subtabs">
                  <button
                    type="button"
                    className={`subtab-btn ${debtFinalMode === 'total' ? 'active' : ''}`}
                    onClick={() => setDebtFinalMode('total')}
                  >
                    Total a receber
                  </button>
                  <button
                    type="button"
                    className={`subtab-btn ${debtFinalMode === 'per_installment' ? 'active' : ''}`}
                    onClick={() => setDebtFinalMode('per_installment')}
                  >
                    Valor por parcela
                  </button>
                </div>
              )}
              <div className="field">
                <label>
                  {draftTerms.installmentCount > 1 && debtFinalMode === 'per_installment'
                    ? `Valor de cada parcela (${draftTerms.installmentCount}x) em R$`
                    : 'Valor final total a receber (R$)'}
                </label>
                <input
                  className="input input-money"
                  inputMode="decimal"
                  placeholder="Ex.: 150,00"
                  value={
                    draftTerms.installmentCount > 1 && debtFinalMode === 'per_installment'
                      ? debtPerInstallment
                      : debtFinalAmount
                  }
                  onChange={(e) =>
                    draftTerms.installmentCount > 1 && debtFinalMode === 'per_installment'
                      ? setDebtPerInstallment(e.target.value)
                      : setDebtFinalAmount(e.target.value)
                  }
                  required
                />
              </div>
            </div>
          )}

          {debtInterestMode === 'percent' && (
            <div className="form-stack" style={{ gap: 8 }}>
              <div className="field-row">
                <div className="field">
                  <label>Taxa de juros (%)</label>
                  <input
                    className="input input-money"
                    inputMode="decimal"
                    placeholder="Ex.: 10"
                    value={debtInterestPercent}
                    onChange={(e) => setDebtInterestPercent(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label>Aplicar</label>
                  <select
                    className="select"
                    value={debtInterestScope}
                    onChange={(e) => {
                      const next = e.target.value as DebtInterestScope;
                      setDebtInterestScope(next);
                      if (next === 'monthly') setDebtInterestMonths(String(draftTerms.installmentCount));
                    }}
                  >
                    <option value="total">Sobre o total</option>
                    <option value="monthly">Ao mês</option>
                  </select>
                </div>
              </div>
              {debtInterestScope === 'monthly' && (
                <div className="field-row">
                  <div className="field">
                    <label>Tipo de juros</label>
                    <select
                      className="select"
                      value={debtInterestRegime}
                      onChange={(e) => setDebtInterestRegime(e.target.value as DebtInterestRegime)}
                    >
                      <option value="simple">Simples</option>
                      <option value="compound">Compostos</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Meses</label>
                    <input
                      className="input"
                      type="number"
                      min={1}
                      max={60}
                      value={debtInterestMonths}
                      onChange={(e) => setDebtInterestMonths(e.target.value)}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="field-row">
            <div className="field">
              <label>Data do empréstimo</label>
              <input
                className="input"
                type="date"
                value={debtDate}
                onChange={(e) => setDebtDate(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>
                {draftTerms.installmentCount > 1 ? '1ª parcela' : 'Previsão de pagamento'}
              </label>
              <input
                className="input"
                type="date"
                value={debtExpected}
                onChange={(e) => {
                  setDebtExpected(e.target.value);
                  setDebtInstallmentDates(
                    buildDefaultInstallmentDates(e.target.value, draftTerms.installmentCount),
                  );
                }}
                required
              />
            </div>
          </div>

          {draftTerms.installmentCount > 1 && (
            <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
              <span className="card-label mb-2">Datas e valores das parcelas</span>
              <div className="form-stack" style={{ gap: 6 }}>
                {draftTerms.installmentAmountsCents.map((cents, idx) => (
                  <div key={idx} className="row-between" style={{ gap: 8 }}>
                    <span className="text-xs font-mono-num" style={{ minWidth: 96 }}>
                      {idx + 1}ª: <strong>{formatBRL(cents)}</strong>
                    </span>
                    <input
                      className="input"
                      type="date"
                      style={{ maxWidth: 180, padding: '6px 10px', fontSize: 12 }}
                      value={debtInstallmentDates[idx] ?? debtExpected}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDebtInstallmentDates((prev) => {
                          const next = [...prev];
                          next[idx] = val;
                          return next;
                        });
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Resumo ao vivo: Emprestado, Total, Ganho (R$ e %), Parcela */}
          {draftTerms.principalCents > 0 && (
            <div className="card card-compact" style={{ background: 'var(--bg-elevated)', boxShadow: 'none', borderColor: 'var(--border-strong)' }}>
              <div className="grid-2 text-xs" style={{ gap: 6 }}>
                <span>Emprestado: <strong className="font-mono-num">{formatBRL(draftTerms.principalCents)}</strong></span>
                <span>Total a receber: <strong className="font-mono-num">{formatBRL(draftTerms.totalToReceiveCents)}</strong></span>
                <span>
                  {draftTerms.hasInterest ? (
                    <>
                      Ganho:{' '}
                      <strong className={`font-mono-num ${draftTerms.gainCents >= 0 ? 'text-positive' : 'text-danger'}`}>
                        {draftTerms.gainCents >= 0 ? '+' : ''}
                        {formatBRL(draftTerms.gainCents)} ({formatPercent(draftTerms.gainPercent)})
                      </strong>
                    </>
                  ) : (
                    <strong>Sem juros</strong>
                  )}
                </span>
                <span>
                  Por parcela:{' '}
                  <strong className="font-mono-num">
                    {draftTerms.installmentCount}x de {formatBRL(draftTerms.perInstallmentCents)}
                  </strong>
                </span>
              </div>
            </div>
          )}
          {editingDebt && editingDebt.payments.length > 0 && (
            <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
              <span className="card-label mb-2" style={{ display: 'block' }}>
                Pagamentos já recebidos (ajuste como recebeu, se precisar)
              </span>
              <div className="form-stack" style={{ gap: 8 }}>
                {editingDebt.payments.map((p) => {
                  const entry = editingPaymentMethods[p.id] ?? splitTransferMethod(p.method);
                  return (
                    <div key={p.id} className="form-stack" style={{ gap: 4 }}>
                      <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                        <span className="text-xs font-mono-num">
                          {formatDateBR(p.date)} — <strong>{formatBRL(p.amountCents)}</strong>
                        </span>
                        <select
                          className="select"
                          aria-label={`Como recebi o pagamento de ${formatDateBR(p.date)}`}
                          style={{ maxWidth: 160, padding: '6px 10px', fontSize: 12 }}
                          value={entry.base}
                          onChange={(e) =>
                            setEditingPaymentMethods((prev) => ({
                              ...prev,
                              [p.id]: {
                                base: e.target.value,
                                detail: e.target.value === 'Outro' ? entry.detail : '',
                              },
                            }))
                          }
                        >
                          {DEBT_TRANSFER_METHODS.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      </div>
                      {entry.base === 'Outro' && (
                        <input
                          className="input"
                          style={{ padding: '6px 10px', fontSize: 12 }}
                          placeholder="Especifique como recebeu (opcional)"
                          value={entry.detail}
                          onChange={(e) =>
                            setEditingPaymentMethods((prev) => ({
                              ...prev,
                              [p.id]: { ...entry, detail: e.target.value },
                            }))
                          }
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="field">
            <label>Observações (opcional)</label>
            <input className="input" value={debtNotes} onChange={(e) => setDebtNotes(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary mt-1">
            Salvar dívida
          </button>
        </form>
      </Modal>

      {/* Modal Recebimento Parcial/Total */}
      <Modal
        open={Boolean(payDebt)}
        title={`Receber de ${payDebt?.debtorName ?? ''}`}
        onClose={() => setPayDebt(null)}
      >
        <form className="form-stack" onSubmit={handleConfirmPayment}>
          {payDebt && (
            <div className="alert alert-lilac" style={{ fontSize: 12 }}>
              <span>
                Emprestado via: <strong>{getDebtLentMethod(payDebt)}</strong>. Escolha abaixo como você recebeu este pagamento.
              </span>
            </div>
          )}
          <div className="field-row">
            <div className="field">
              <label>Valor recebido (R$)</label>
              <input
                className="input input-money"
                inputMode="decimal"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Data</label>
              <input
                className="input"
                type="date"
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label>Como recebi</label>
              <select
                className="select"
                value={payMethod}
                onChange={(e) => {
                  setPayMethod(e.target.value);
                  if (e.target.value !== 'Outro') setPayMethodOther('');
                }}
              >
                {DEBT_TRANSFER_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Entrar em</label>
              <select
                className="select"
                value={payAccountId}
                onChange={(e) => setPayAccountId(e.target.value)}
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {payMethod === 'Outro' && (
            <div className="field">
              <label>Especifique como recebeu (opcional)</label>
              <input
                className="input"
                placeholder="Ex.: Cheque, Vale, Boleto"
                value={payMethodOther}
                onChange={(e) => setPayMethodOther(e.target.value)}
              />
            </div>
          )}
          <button type="submit" className="btn btn-primary mt-1">
            Confirmar recebimento no caixa
          </button>
        </form>
      </Modal>

      {/* Modal Confirmar Exclusão de Dívida */}
      <Modal
        open={Boolean(deleteTargetDebt)}
        title="Excluir dívida"
        onClose={() => setDeleteTargetDebt(null)}
      >
        {deleteTargetDebt && (
          <div className="form-stack" style={{ gap: 12 }}>
            <div className="text-sm">
              Tem certeza que deseja excluir a dívida de{' '}
              <strong>{deleteTargetDebt.debtorName}</strong> (
              <strong className="font-mono-num">
                {formatBRL(deleteTargetDebt.originalAmountCents)}
              </strong>
              )? Ela será removida dos totais, gráficos e backup.
            </div>

            {deleteTargetDebt.payments.length > 0 ? (
              <div className="form-stack" style={{ gap: 10 }}>
                <div className="alert alert-warning" style={{ fontSize: 12 }}>
                  <span>
                    Esta dívida possui{' '}
                    <strong>{deleteTargetDebt.payments.length} pagamento(s)</strong> registrado(s),
                    somando{' '}
                    <strong className="font-mono-num">
                      {formatBRL(deletePaymentSummary.totalCents)}
                    </strong>
                    . Escolha o que fazer com esse valor no saldo:
                    {deletePaymentSummary.byAccount.map((item) => (
                      <div key={item.name} style={{ marginTop: 4 }}>
                        • <strong>{item.name}</strong>: −{formatBRL(item.amountCents)} se desfazer
                      </div>
                    ))}
                  </span>
                </div>

                <label
                  className="card card-compact"
                  style={{
                    background:
                      deleteMode === 'revert_payments'
                        ? 'rgba(248, 113, 113, 0.12)'
                        : 'var(--surface-2)',
                    borderColor:
                      deleteMode === 'revert_payments'
                        ? 'rgba(248, 113, 113, 0.45)'
                        : 'var(--border)',
                    boxShadow: 'none',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 8,
                  }}
                >
                  <input
                    type="radio"
                    name="delete-debt-mode"
                    checked={deleteMode === 'revert_payments'}
                    onChange={() => setDeleteMode('revert_payments')}
                  />
                  <div>
                    <strong style={{ fontSize: 13 }}>
                      Desfazer pagamentos e descontar do saldo
                    </strong>
                    <div className="text-xs text-muted">
                      Apaga os lançamentos de recebimento e subtrai{' '}
                      {formatBRL(deletePaymentSummary.totalCents)} do saldo das contas vinculadas.
                    </div>
                  </div>
                </label>

                <label
                  className="card card-compact"
                  style={{
                    background:
                      deleteMode === 'keep_payments'
                        ? 'rgba(134, 239, 172, 0.1)'
                        : 'var(--surface-2)',
                    borderColor:
                      deleteMode === 'keep_payments'
                        ? 'rgba(134, 239, 172, 0.45)'
                        : 'var(--border)',
                    boxShadow: 'none',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 8,
                  }}
                >
                  <input
                    type="radio"
                    name="delete-debt-mode"
                    checked={deleteMode === 'keep_payments'}
                    onChange={() => setDeleteMode('keep_payments')}
                  />
                  <div>
                    <strong style={{ fontSize: 13 }}>
                      Manter pagamentos no histórico e no saldo
                    </strong>
                    <div className="text-xs text-muted">
                      Exclui apenas o registro da dívida. O dinheiro já recebido permanece nas suas
                      contas e no histórico de lançamentos.
                    </div>
                  </div>
                </label>
              </div>
            ) : (
              <div className="text-xs text-muted">
                Nenhum pagamento foi registrado nesta dívida, portanto seu saldo não será afetado.
                (Se preferir manter o registro como inadimplente, use <em>Não vou receber</em>.)
              </div>
            )}

            <div className="row-wrap" style={{ justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn"
                onClick={() => setDeleteTargetDebt(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void handleConfirmDeleteDebt()}
              >
                <Trash2 size={14} />
                <span>Confirmar exclusão</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Barra flutuante "Desfazer" por 8 segundos */}
      {undoState && (
        <div className="undo-toast" role="status" aria-live="polite">
          <span>{undoState.message}</span>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => void handleUndoDeleteDebt()}
          >
            <Undo2 size={13} />
            <span>Desfazer</span>
          </button>
        </div>
      )}
    </div>
  );
}
