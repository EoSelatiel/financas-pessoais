import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  CreditCard,
  PiggyBank,
  Plus,
  ReceiptText,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { CapsuleBarChart, PASTEL_PALETTE } from '../components/CapsuleBarChart';
import { isBackupReminderDue } from '../domain/backup';
import type { NextMonthOverview } from '../domain/dashboard';
import { formatBRL, formatMonthLabel } from '../domain/money';
import type { AppSettings } from '../domain/types';

interface HomePageProps {
  overview: NextMonthOverview;
  settings: AppSettings;
  hasUserData: boolean;
  onQuickAction: (action: 'new_tx' | 'cards' | 'boxes' | 'simulate_aporte' | 'backup') => void;
}

export function HomePage({ overview, settings, hasUserData, onQuickAction }: HomePageProps) {
  const backupDue = isBackupReminderDue(
    settings.lastBackupAt,
    settings.backupReminderDays,
    hasUserData,
  );

  const isNegativeLeftover = overview.projectedLeftoverCents < 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <header className="page-header">
        <div>
          <span className="card-label">Previsão do próximo mês</span>
          <h1>{formatMonthLabel(overview.month)}</h1>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => onQuickAction('new_tx')}
        >
          <Plus size={16} />
          <span>Lançamento</span>
        </button>
      </header>

      {backupDue && (
        <div className="alert alert-warning" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertCircle size={18} />
            <span>
              <strong>Lembrete mensal de backup:</strong> salve uma cópia JSON dos seus dados no aparelho.
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onQuickAction('backup')}
          >
            Fazer backup
          </button>
        </div>
      )}

      <div className="grid-home">
        {/* Coluna Principal (estrutura Projeto_Design + visual Projeto_Estilo) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <section className="card-gradient" aria-label="Resumo principal do próximo mês">
            <div className="row-between">
              <span style={{ fontSize: 13, fontWeight: 600, opacity: 0.78 }}>
                Previsão de sobra em {formatMonthLabel(overview.month)}
              </span>
              <button
                type="button"
                className="icon-btn icon-btn-dark"
                onClick={() => onQuickAction('new_tx')}
                aria-label="Novo lançamento"
              >
                <Plus size={18} />
              </button>
            </div>

            <div className="hero-inner-dark">
              <div className="row-between" style={{ alignItems: 'flex-end' }}>
                <div>
                  <span className="card-label">Quanto deve sobrar</span>
                  <div
                    className="hero-value"
                    style={{ color: isNegativeLeftover ? 'var(--danger)' : 'var(--text)' }}
                  >
                    {formatBRL(overview.projectedLeftoverCents)}
                  </div>
                </div>
                {overview.receivablesNextMonthCents > 0 && (
                  <div style={{ textAlign: 'right' }}>
                    <span className="card-label">Se receber dívidas</span>
                    <span className="metric-value-sm text-positive">
                      {formatBRL(overview.projectedLeftoverWithReceivablesCents)}
                    </span>
                  </div>
                )}
              </div>

              <div
                style={{
                  marginTop: 14,
                  paddingTop: 12,
                  borderTop: '1px solid var(--border)',
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 12,
                }}
              >
                <div>
                  <span className="card-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <Wallet size={13} /> Saldo atual (Conta)
                  </span>
                  <div className="metric-value-sm font-mono-num" style={{ marginTop: 2 }}>
                    {formatBRL(overview.checkingBalanceCents)}
                  </div>
                </div>
                <div>
                  <span className="card-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <PiggyBank size={13} /> Saldo atual (Caixinhas)
                  </span>
                  <div className="metric-value-sm font-mono-num" style={{ marginTop: 2 }}>
                    {formatBRL(overview.boxesBalanceCents)}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Cards menores do próximo mês */}
          <section className="grid-2" aria-label="Indicadores do próximo mês">
            <div className="card card-compact">
              <span className="card-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <ArrowDownLeft size={14} className="text-positive" /> Receitas previstas
              </span>
              <div className="metric-value text-positive" style={{ marginTop: 6 }}>
                {formatBRL(overview.expectedIncomeCents)}
              </div>
            </div>

            <div className="card card-compact">
              <span className="card-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <CreditCard size={14} style={{ color: 'var(--accent-lilac)' }} /> Faturas de cartão
              </span>
              <div className="metric-value" style={{ marginTop: 6 }}>
                {formatBRL(overview.totalCardInvoicesCents)}
              </div>
            </div>

            <div className="card card-compact">
              <span className="card-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <ReceiptText size={14} style={{ color: 'var(--accent-yellow)' }} /> Contas fixas
              </span>
              <div className="metric-value" style={{ marginTop: 6 }}>
                {formatBRL(overview.fixedBillsAccountCents)}
              </div>
              {overview.otherAccountExpensesCents > 0 && (
                <div className="text-xs text-muted mt-1">
                  + {formatBRL(overview.otherAccountExpensesCents)} outros gastos em conta
                </div>
              )}
            </div>

            <div className="card card-compact">
              <span className="card-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <ArrowUpRight size={14} style={{ color: 'var(--accent-blue)' }} /> Valores a receber
              </span>
              <div className="metric-value" style={{ marginTop: 6 }}>
                {formatBRL(overview.receivablesNextMonthCents)}
              </div>
              <div className="text-xs text-muted mt-1">
                Só entra no caixa ao receber
              </div>
            </div>
          </section>

          {/* Atalhos rápidos */}
          <section className="shortcuts-row" aria-label="Atalhos rápidos">
            <button type="button" className="shortcut-card" onClick={() => onQuickAction('new_tx')}>
              <span className="shortcut-icon">
                <Plus size={18} />
              </span>
              <span>Novo gasto</span>
            </button>
            <button type="button" className="shortcut-card" onClick={() => onQuickAction('cards')}>
              <span className="shortcut-icon" style={{ color: 'var(--accent-lilac)' }}>
                <CreditCard size={18} />
              </span>
              <span>Faturas</span>
            </button>
            <button type="button" className="shortcut-card" onClick={() => onQuickAction('boxes')}>
              <span className="shortcut-icon" style={{ color: 'var(--accent-green)' }}>
                <PiggyBank size={18} />
              </span>
              <span>Caixinhas</span>
            </button>
            <button type="button" className="shortcut-card" onClick={() => onQuickAction('simulate_aporte')}>
              <span className="shortcut-icon" style={{ color: 'var(--accent-blue)' }}>
                <TrendingUp size={18} />
              </span>
              <span>Aportar</span>
            </button>
          </section>
        </div>

        {/* Gráfico simples de gastos por categoria (sem histórico na tela inicial) */}
        <section className="card" aria-label="Gastos previstos por categoria">
          <div className="card-header">
            <div>
              <h2 className="card-title">Gastos por categoria</h2>
              <span className="card-label">
                Previsto para {formatMonthLabel(overview.month)}
              </span>
            </div>
            <span className="badge badge-lilac font-mono-num">
              {formatBRL(overview.totalSpendingCents)}
            </span>
          </div>

          <CapsuleBarChart
            items={overview.categorySpending.map((cat, idx) => ({
              label: cat.category,
              valueLabel: `${cat.percent}%`,
              percent: cat.percent,
              color: PASTEL_PALETTE[idx % PASTEL_PALETTE.length],
              detail: formatBRL(cat.amountCents),
            }))}
            emptyText="Cadastre contas fixas, compras no cartão ou o total da fatura para visualizar a distribuição prevista."
          />

          {overview.cardSummaries.length > 0 && (
            <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
              <span className="card-label mb-2">Faturas do próximo mês</span>
              <div className="list-stack">
                {overview.cardSummaries.map((cs) => (
                  <div key={cs.statementId} className="list-item" style={{ padding: '10px 12px' }}>
                    <div className="list-item-main">
                      <div className="list-item-title">{cs.card.name}</div>
                      <div className="list-item-meta">
                        {cs.mode === 'manual_total' ? 'Valor manual da fatura' : `${cs.itemsCount} item(ns)`}
                        {cs.paid ? ' • Paga' : ''}
                      </div>
                    </div>
                    <strong className="font-mono-num">{formatBRL(cs.effectiveTotalCents)}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
