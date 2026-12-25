import { Ban, Calculator, CheckCircle2, Clock, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { GradientProgressBar } from '../components/GradientProgressBar';
import { Modal } from '../components/Modal';
import { markDebtUncollectible, recordDebtPayment, saveDebt } from '../db/actions';
import {
  calculateInterest,
  computeDebtStatus,
  getDebtPaidCents,
  getDebtRemainingCents,
  isDebtOverdue,
} from '../domain/debts';
import {
  formatBRL,
  formatCentsForInput,
  formatDateBR,
  getTodayIso,
  parseMoneyInputToCents,
} from '../domain/money';
import { PAYMENT_METHODS, type Account, type Debt } from '../domain/types';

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

  // Modal de nova dívida
  const [debtModalOpen, setDebtModalOpen] = useState(false);
  const [debtorName, setDebtorName] = useState('');
  const [debtAmount, setDebtAmount] = useState('');
  const [debtDate, setDebtDate] = useState(today);
  const [debtMethod, setDebtMethod] = useState<string>(PAYMENT_METHODS[0]);
  const [debtExpected, setDebtExpected] = useState(today);
  const [debtNotes, setDebtNotes] = useState('');

  // Modal de pagamento parcial/total
  const [payDebt, setPayDebt] = useState<Debt | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(today);
  const [payMethod, setPayMethod] = useState<string>(PAYMENT_METHODS[0]);
  const [payAccountId, setPayAccountId] = useState(activeAccounts[0]?.id ?? '');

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

  async function handleCreateDebt(e: React.FormEvent) {
    e.preventDefault();
    const amountCents = parseMoneyInputToCents(debtAmount);
    if (!debtorName.trim() || amountCents <= 0) {
      onNotify('Informe quem deve e o valor.');
      return;
    }
    await saveDebt({
      debtorName,
      originalAmountCents: amountCents,
      date: debtDate,
      paymentMethod: debtMethod,
      expectedDate: debtExpected,
      notes: debtNotes,
    });
    setDebtModalOpen(false);
    setDebtorName('');
    setDebtAmount('');
    setDebtNotes('');
    onNotify('Dívida registrada. Só entra no caixa quando você marcar como recebida.');
  }

  async function handleConfirmPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payDebt) return;
    const amountCents = parseMoneyInputToCents(payAmount);
    if (amountCents <= 0) {
      onNotify('Informe um valor recebido maior que zero.');
      return;
    }
    await recordDebtPayment(payDebt.id, {
      amountCents,
      date: payDate,
      method: payMethod,
      accountId: payAccountId || activeAccounts[0]?.id,
    });
    setPayDebt(null);
    onNotify('Recebimento confirmado e somado ao saldo da conta escolhida.');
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
            onClick={() => setDebtModalOpen(true)}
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
            <div className="row-wrap mb-2">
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

            {filteredDebts.length === 0 ? (
              <div className="empty-state">Nenhuma dívida nesse filtro.</div>
            ) : (
              <div className="list-stack">
                {filteredDebts.map((debt) => {
                  const status = computeDebtStatus(debt);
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
                          </div>
                          <div className="list-item-meta">
                            Empréstimo: {formatDateBR(debt.date)} • {debt.paymentMethod} • Previsão:{' '}
                            {formatDateBR(debt.expectedDate)}
                          </div>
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
                        </div>
                      )}

                      {status !== 'paid' && (
                        <div className="row-wrap mt-2">
                          {status !== 'uncollectible' && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => {
                                setPayDebt(debt);
                                setPayAmount(formatCentsForInput(remainingCents));
                                setPayDate(today);
                                setPayMethod(debt.paymentMethod);
                                setPayAccountId(activeAccounts[0]?.id ?? '');
                              }}
                            >
                              <CheckCircle2 size={14} />
                              <span>Registrar recebimento</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className={`btn btn-sm ${status === 'uncollectible' ? '' : 'btn-danger'}`}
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
                        </div>
                      )}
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

      {/* Modal Nova Dívida */}
      <Modal
        open={debtModalOpen}
        title="Registrar quem me deve"
        onClose={() => setDebtModalOpen(false)}
      >
        <form className="form-stack" onSubmit={handleCreateDebt}>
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
              <label>Valor (R$)</label>
              <input
                className="input input-money"
                inputMode="decimal"
                value={debtAmount}
                onChange={(e) => setDebtAmount(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Forma</label>
              <select
                className="select"
                value={debtMethod}
                onChange={(e) => setDebtMethod(e.target.value)}
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>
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
              <label>Previsão de pagamento</label>
              <input
                className="input"
                type="date"
                value={debtExpected}
                onChange={(e) => setDebtExpected(e.target.value)}
                required
              />
            </div>
          </div>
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
              <label>Forma</label>
              <select
                className="select"
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
              >
                {PAYMENT_METHODS.map((m) => (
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
          <button type="submit" className="btn btn-primary mt-1">
            Confirmar recebimento no caixa
          </button>
        </form>
      </Modal>
    </div>
  );
}
