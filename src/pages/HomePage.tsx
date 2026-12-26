import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  CreditCard,
  PiggyBank,
  Plus,
  ReceiptText,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { CapsuleBarChart } from '../components/CapsuleBarChart';
import { HelpCardButton, HelpTerm } from '../components/HelpTooltip';
import { isBackupReminderDue } from '../domain/backup';
import type { NextMonthOverview } from '../domain/dashboard';
import { formatBRL, formatMonthLabel } from '../domain/money';
import { DEFAULT_THEME } from '../domain/theme';
import type { AppSettings, AppTheme, HomeCardId } from '../domain/types';

interface HomePageProps {
  overview: NextMonthOverview;
  settings: AppSettings;
  theme: AppTheme;
  hasUserData: boolean;
  onQuickAction: (action: 'new_tx' | 'cards' | 'boxes' | 'simulate_aporte' | 'backup' | 'charts' | 'fixed') => void;
}

export function HomePage({
  overview,
  settings,
  theme,
  hasUserData,
  onQuickAction,
}: HomePageProps) {
  const backupDue = isBackupReminderDue(
    settings.lastBackupAt,
    settings.backupReminderDays,
    hasUserData,
  );

  const isNegativeLeftover = overview.projectedLeftoverCents < 0;
  const chartPalette = theme.chartColors.categories ?? DEFAULT_THEME.chartColors.categories;

  const visibleCards = (theme.homeCards ?? DEFAULT_THEME.homeCards).filter((c) => c.visible);

  function renderCard(id: HomeCardId) {
    if (id === 'hero') {
      return (
        <section key="hero" className="card-gradient" aria-label="Resumo principal do próximo mês">
          <div className="row-between">
            <span style={{ fontSize: 13, fontWeight: 600, opacity: 0.78 }}>
              Previsão de sobra em {formatMonthLabel(overview.month)}
            </span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <HelpCardButton topicId="inicio_proximo_mes" label="Ajuda sobre a previsão do próximo mês" />
              <button
                type="button"
                className="icon-btn icon-btn-dark"
                onClick={() => onQuickAction('new_tx')}
                aria-label="Novo lançamento"
              >
                <Plus size={18} />
              </button>
            </div>
          </div>

          <div className="hero-inner-dark">
            <div className="row-between" style={{ alignItems: 'flex-end' }}>
              <div>
                <span className="card-label">
                  <HelpTerm topicId="inicio_proximo_mes">Quanto deve sobrar</HelpTerm>
                </span>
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
                  <Wallet size={13} />{' '}
                  <HelpTerm topicId="inicio_saldo_atual">Saldo atual (Conta)</HelpTerm>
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
      );
    }

    if (id === 'metrics') {
      return (
        <section key="metrics" className="grid-2" aria-label="Indicadores do próximo mês">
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

          <button
            type="button"
            className="card card-compact card-clickable"
            onClick={() => onQuickAction('fixed')}
            aria-label="Contas fixas — tocar para abrir Fixas"
          >
            <span className="card-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <ReceiptText size={14} style={{ color: 'var(--accent-yellow)' }} /> Contas fixas
            </span>
            <div className="metric-value" style={{ marginTop: 6 }}>
              {formatBRL(overview.fixedBillsAccountCents)}
            </div>
            <div className="text-xs text-muted mt-1">
              {overview.otherAccountExpensesCents > 0
                ? `+ ${formatBRL(overview.otherAccountExpensesCents)} outros • ver fixas`
                : 'Toque para gerenciar fixas'}
            </div>
          </button>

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
      );
    }

    if (id === 'shortcuts') {
      return (
        <section key="shortcuts" className="shortcuts-row" aria-label="Atalhos rápidos">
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
      );
    }

    // Gráfico compacto clicável -> abre a tela "Gráficos"
    return (
      <div
        key="categories"
        role="button"
        tabIndex={0}
        className="card card-clickable"
        aria-label="Gastos do próximo mês por categoria — tocar para abrir Gráficos"
        onClick={() => onQuickAction('charts')}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onQuickAction('charts');
          }
        }}
      >
        <div className="card-header">
          <div>
            <h2 className="card-title">Gastos por categoria</h2>
            <span className="card-label">
              {formatMonthLabel(overview.month)} • toque para ver gráficos
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className="badge badge-lilac font-mono-num">
              {formatBRL(overview.totalSpendingCents)}
            </span>
            <HelpCardButton topicId="inicio_gastos_categoria" label="Ajuda sobre gastos por categoria" />
            <ChevronRight size={16} className="text-muted" />
          </div>
        </div>

        <CapsuleBarChart
          items={overview.categorySpending.map((cat, idx) => ({
            label: cat.category,
            valueLabel: `${cat.percent}%`,
            percent: cat.percent,
            color: chartPalette[idx % chartPalette.length],
            detail: formatBRL(cat.amountCents),
          }))}
          emptyText="Cadastre despesas fixas, compras no cartão ou o total da fatura para ver o resumo."
        />
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-page)' }}>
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

      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-grid)' }}>
        {visibleCards.map((card) => renderCard(card.id))}
      </div>
    </div>
  );
}
