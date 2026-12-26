import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Copy,
  Maximize2,
  Minimize2,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { CapsuleBarChart } from '../components/CapsuleBarChart';
import { HelpCardButton } from '../components/HelpTooltip';
import { Modal } from '../components/Modal';
import { SimpleDonutChart, SimpleLineAreaChart } from '../components/WidgetCharts';
import { resetChartsLayout, saveChartsLayout } from '../db/actions';
import {
  CHART_GROUPBY_LABELS,
  CHART_METRIC_LABELS,
  CHART_PERIOD_LABELS,
  CHART_TYPE_LABELS,
  coerceValidWidgetConfig,
  computeWidgetDataset,
  DEFAULT_CHARTS_LAYOUT,
  getDefaultWidgetTitle,
  getValidChartTypes,
  getValidGroupBys,
  getValidPeriods,
  GLOBAL_PERIOD_OPTIONS,
  type GlobalPeriodPreset,
} from '../domain/chartWidgets';
import {
  formatBRL,
  formatMonthLabel,
  generateId,
  getNextMonth,
  getTodayIso,
  addMonths,
} from '../domain/money';
import type {
  Account,
  AppTheme,
  CardStatement,
  ChartCardSize,
  ChartGroupBy,
  ChartMetric,
  ChartPeriod,
  ChartVisualType,
  ChartWidgetConfig,
  CreditCard,
  DividendRecord,
  InvestmentAsset,
  InvestmentStrategy,
  RecurringRule,
  Transaction,
} from '../domain/types';

interface ChartsPageProps {
  accounts: Account[];
  cards: CreditCard[];
  cardStatements: CardStatement[];
  transactions: Transaction[];
  recurringRules: RecurringRule[];
  assets: InvestmentAsset[];
  strategy: InvestmentStrategy;
  dividends: DividendRecord[];
  layout: ChartWidgetConfig[];
  theme: AppTheme;
  onNotify: (msg: string) => void;
}

export function ChartsPage({
  accounts,
  cards,
  cardStatements,
  transactions,
  recurringRules,
  assets,
  strategy,
  dividends,
  layout,
  theme,
  onNotify,
}: ChartsPageProps) {
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getNextMonth(getTodayIso()));
  const [globalPreset, setGlobalPreset] = useState<GlobalPeriodPreset>('selected');

  // Modal de adicionar / editar card
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftMetric, setDraftMetric] = useState<ChartMetric>('expenses');
  const [draftGroupBy, setDraftGroupBy] = useState<ChartGroupBy>('category');
  const [draftPeriod, setDraftPeriod] = useState<ChartPeriod>('global');
  const [draftType, setDraftType] = useState<ChartVisualType>('bar');
  const [draftSize, setDraftSize] = useState<ChartCardSize>('half');

  const activeLayout = layout.length > 0 ? layout : DEFAULT_CHARTS_LAYOUT;
  const todayIso = getTodayIso();
  const palette = theme.chartColors.categories;

  const dataInputs = useMemo(
    () => ({
      accounts,
      cards,
      cardStatements,
      transactions,
      recurringRules,
      assets,
      strategy,
      dividends,
      selectedMonth,
      globalPreset,
      todayIso,
    }),
    [
      accounts,
      cards,
      cardStatements,
      transactions,
      recurringRules,
      assets,
      strategy,
      dividends,
      selectedMonth,
      globalPreset,
      todayIso,
    ],
  );

  function openAddModal() {
    setEditingId(null);
    setDraftTitle('');
    setDraftMetric('expenses');
    setDraftGroupBy('category');
    setDraftPeriod('global');
    setDraftType('bar');
    setDraftSize('half');
    setModalOpen(true);
  }

  function openEditModal(w: ChartWidgetConfig) {
    const safe = coerceValidWidgetConfig(w);
    setEditingId(safe.id);
    setDraftTitle(safe.title ?? '');
    setDraftMetric(safe.metric);
    setDraftGroupBy(safe.groupBy);
    setDraftPeriod(safe.period);
    setDraftType(safe.chartType);
    setDraftSize(safe.size);
    setModalOpen(true);
  }

  function handleMetricChange(nextMetric: ChartMetric) {
    const validGroups = getValidGroupBys(nextMetric);
    const nextGroup = validGroups.includes(draftGroupBy) ? draftGroupBy : validGroups[0];
    const validTypes = getValidChartTypes(nextMetric, nextGroup);
    const nextType = validTypes.includes(draftType) ? draftType : validTypes[0];
    const validPeriods = getValidPeriods(nextMetric, nextGroup);
    const nextPeriod = validPeriods.includes(draftPeriod) ? draftPeriod : validPeriods[0];
    setDraftMetric(nextMetric);
    setDraftGroupBy(nextGroup);
    setDraftType(nextType);
    setDraftPeriod(nextPeriod);
  }

  function handleGroupByChange(nextGroup: ChartGroupBy) {
    const validTypes = getValidChartTypes(draftMetric, nextGroup);
    const nextType = validTypes.includes(draftType) ? draftType : validTypes[0];
    const validPeriods = getValidPeriods(draftMetric, nextGroup);
    const nextPeriod = validPeriods.includes(draftPeriod) ? draftPeriod : validPeriods[0];
    setDraftGroupBy(nextGroup);
    setDraftType(nextType);
    setDraftPeriod(nextPeriod);
  }

  async function handleSaveWidget(e: React.FormEvent) {
    e.preventDefault();
    const config = coerceValidWidgetConfig({
      id: editingId ?? generateId('wid'),
      title: draftTitle.trim() || undefined,
      metric: draftMetric,
      groupBy: draftGroupBy,
      period: draftPeriod,
      chartType: draftType,
      size: draftSize,
    });
    const next = editingId
      ? activeLayout.map((w) => (w.id === editingId ? config : w))
      : [...activeLayout, config];
    await saveChartsLayout(next);
    setModalOpen(false);
    onNotify(editingId ? 'Card atualizado.' : 'Card adicionado ao painel.');
  }

  async function handleMove(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= activeLayout.length) return;
    const copy = [...activeLayout];
    [copy[index], copy[target]] = [copy[target], copy[index]];
    await saveChartsLayout(copy);
  }

  async function handleDuplicate(w: ChartWidgetConfig, index: number) {
    const dup: ChartWidgetConfig = {
      ...w,
      id: generateId('wid'),
      title: w.title ? `${w.title} (cópia)` : undefined,
    };
    const copy = [...activeLayout];
    copy.splice(index + 1, 0, dup);
    await saveChartsLayout(copy);
    onNotify('Card duplicado.');
  }

  async function handleToggleSize(w: ChartWidgetConfig) {
    const nextSize: ChartCardSize = w.size === 'full' ? 'half' : 'full';
    const copy = activeLayout.map((item) =>
      item.id === w.id ? { ...item, size: nextSize } : item,
    );
    await saveChartsLayout(copy);
    onNotify(nextSize === 'full' ? 'Card expandido (tamanho salvo).' : 'Card reduzido (tamanho salvo).');
  }

  async function handleRemove(id: string) {
    const copy = activeLayout.filter((w) => w.id !== id);
    await saveChartsLayout(copy);
    onNotify('Card removido do painel.');
  }

  const validGroups = getValidGroupBys(draftMetric);
  const validTypes = getValidChartTypes(draftMetric, draftGroupBy);
  const validPeriods = getValidPeriods(draftMetric, draftGroupBy);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-page)' }}>
      <header className="page-header">
        <div>
          <span className="card-label">
            Painel personalizável • {formatMonthLabel(selectedMonth)}
          </span>
          <h1>Gráficos</h1>
        </div>
        <div className="row-wrap">
          <button type="button" className="btn btn-primary btn-sm" onClick={openAddModal}>
            <Plus size={15} />
            <span>Adicionar card</span>
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={async () => {
              if (window.confirm('Restaurar o painel de gráficos padrão?')) {
                await resetChartsLayout();
                onNotify('Painel padrão restaurado.');
              }
            }}
          >
            <RotateCcw size={14} />
            <span>Restaurar painel padrão</span>
          </button>
          <HelpCardButton topicId="painel_graficos" label="Ajuda sobre o painel de gráficos" />
        </div>
      </header>

      {/* Filtro geral de período */}
      <section className="card card-compact">
        <div className="row-between" style={{ flexWrap: 'wrap' }}>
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

          <div className="row-wrap">
            <label className="text-xs text-muted" htmlFor="global-period-select">
              Filtro geral:
            </label>
            <select
              id="global-period-select"
              className="select"
              style={{ width: 180 }}
              value={globalPreset}
              onChange={(e) => setGlobalPreset(e.target.value as GlobalPeriodPreset)}
            >
              {GLOBAL_PERIOD_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Grid de Cards do Painel */}
      {activeLayout.length === 0 ? (
        <section className="card empty-state">
          Nenhum card no painel. Clique em <strong>Adicionar card</strong> ou{' '}
          <strong>Restaurar painel padrão</strong>.
        </section>
      ) : (
        <div className="bi-grid">
          {activeLayout.map((rawWidget, index) => {
            const w = coerceValidWidgetConfig(rawWidget);
            const dataset = computeWidgetDataset(w, dataInputs);
            const title = w.title?.trim() || getDefaultWidgetTitle(w);
            const isCashflow = w.metric === 'cashflow';

            return (
              <section
                key={w.id}
                className={`card ${w.size === 'full' ? 'bi-card-full' : ''}`}
              >
                <div className="card-header" style={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0 }}>
                    <h2 className="card-title">{title}</h2>
                    <span className="card-label">
                      {dataset.periodLabel} • {CHART_TYPE_LABELS[w.chartType]} •{' '}
                      {w.size === 'full' ? 'Grande' : 'Compacto'}
                    </span>
                  </div>
                  <div className="bi-card-actions">
                    <button
                      type="button"
                      className="bi-action-btn"
                      disabled={index === 0}
                      onClick={() => void handleMove(index, -1)}
                      title="Mover para trás"
                      aria-label="Mover card para trás"
                    >
                      <ArrowLeft size={13} />
                    </button>
                    <button
                      type="button"
                      className="bi-action-btn"
                      disabled={index === activeLayout.length - 1}
                      onClick={() => void handleMove(index, 1)}
                      title="Mover para frente"
                      aria-label="Mover card para frente"
                    >
                      <ArrowRight size={13} />
                    </button>
                    <button
                      type="button"
                      className="bi-action-btn"
                      onClick={() => void handleToggleSize(w)}
                      title={w.size === 'full' ? 'Reduzir (1 coluna)' : 'Expandir (2 colunas)'}
                      aria-label="Redimensionar card"
                    >
                      {w.size === 'full' ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                    </button>
                    <button
                      type="button"
                      className="bi-action-btn"
                      onClick={() => openEditModal(w)}
                      title="Editar card"
                      aria-label="Editar card"
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      type="button"
                      className="bi-action-btn"
                      onClick={() => void handleDuplicate(w, index)}
                      title="Duplicar card"
                      aria-label="Duplicar card"
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      type="button"
                      className="bi-action-btn"
                      onClick={() => void handleRemove(w.id)}
                      title="Remover card"
                      aria-label="Remover card"
                    >
                      <Trash2 size={13} className="text-danger" />
                    </button>
                  </div>
                </div>

                {/* Corpo do Widget */}
                {dataset.points.length === 0 && dataset.cashflowRows.length === 0 ? (
                  <div className="empty-state">{dataset.emptyMessage}</div>
                ) : w.chartType === 'kpi' ? (
                  <div>
                    <span className="card-label">{dataset.kpiSubtitle}</span>
                    <div
                      className={`hero-value bi-kpi-value font-mono-num ${
                        isCashflow
                          ? dataset.totalCents < 0
                            ? 'text-danger'
                            : dataset.totalCents > 0
                              ? 'text-positive'
                              : ''
                          : ''
                      }`}
                      style={{ marginTop: 4 }}
                    >
                      {isCashflow && dataset.totalCents > 0 ? '+' : ''}
                      {formatBRL(dataset.totalCents)}
                    </div>
                    {isCashflow && (
                      <div className="text-xs text-muted mt-1">
                        {dataset.totalCents < 0 ? 'Saldo no vermelho no período' : 'Saldo positivo no período'}
                      </div>
                    )}
                  </div>
                ) : isCashflow ? (
                  <div>
                    {w.chartType === 'bar' ? (
                      <div className="dual-chart-grid">
                        {dataset.cashflowRows.map((pt) => {
                          const maxVal = Math.max(
                            1,
                            ...dataset.cashflowRows.flatMap((r) => [r.incomeCents, r.expenseCents]),
                          );
                          const incH = Math.round((pt.incomeCents / maxVal) * 100);
                          const expH = Math.round((pt.expenseCents / maxVal) * 100);
                          return (
                            <div key={pt.month} className="dual-col">
                              <div className="dual-bars-track">
                                <div
                                  className="dual-bar"
                                  style={{
                                    height: `${pt.incomeCents > 0 ? Math.max(4, incH) : 0}%`,
                                    backgroundColor: theme.colors.positive,
                                  }}
                                  title={`Ganhos: ${formatBRL(pt.incomeCents)}`}
                                />
                                <div
                                  className="dual-bar"
                                  style={{
                                    height: `${pt.expenseCents > 0 ? Math.max(4, expH) : 0}%`,
                                    backgroundColor: palette[0],
                                  }}
                                  title={`Gastos: ${formatBRL(pt.expenseCents)}`}
                                />
                              </div>
                              <span className="text-xs text-muted">{pt.label}</span>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <SimpleLineAreaChart
                        points={dataset.points}
                        color={theme.colors.positive}
                        area={w.chartType === 'area'}
                        expanded={w.size === 'full'}
                        cashflowRows={dataset.cashflowRows}
                        incomeColor={theme.colors.positive}
                        expenseColor={palette[0]}
                      />
                    )}

                    <div className="cashflow-table-wrap">
                      <table className="cashflow-table" aria-label="Tabela mensal de ganhos, gastos e diferença">
                        <thead>
                          <tr>
                            <th>Mês</th>
                            <th>Ganhos</th>
                            <th>Gastos</th>
                            <th>Diferença</th>
                          </tr>
                        </thead>
                        <tbody>
                          {dataset.cashflowRows.map((pt) => {
                            const isRed = pt.netCents < 0;
                            const isGreen = pt.netCents > 0;
                            return (
                              <tr
                                key={`cf-${pt.month}`}
                                className={pt.month === selectedMonth ? 'is-selected' : ''}
                              >
                                <td>{pt.label}</td>
                                <td className={pt.incomeCents > 0 ? 'text-positive' : 'text-muted'}>
                                  {formatBRL(pt.incomeCents)}
                                </td>
                                <td className={pt.expenseCents > 0 ? '' : 'text-muted'}>
                                  {formatBRL(pt.expenseCents)}
                                </td>
                                <td
                                  className={isRed ? 'text-danger' : isGreen ? 'text-positive' : 'text-muted'}
                                  style={{ fontWeight: isRed || isGreen ? 700 : 400 }}
                                >
                                  {isGreen ? '+' : ''}
                                  {formatBRL(pt.netCents)}
                                  {isRed && (
                                    <span
                                      className="badge badge-danger"
                                      style={{ marginLeft: 6, padding: '2px 6px', fontSize: 10 }}
                                    >
                                      No vermelho
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : w.chartType === 'donut' ? (
                  <SimpleDonutChart
                    points={dataset.points}
                    totalCents={dataset.totalCents}
                    palette={palette}
                    expanded={w.size === 'full'}
                  />
                ) : w.chartType === 'line' || w.chartType === 'area' ? (
                  <SimpleLineAreaChart
                    points={dataset.points}
                    color={palette[0]}
                    area={w.chartType === 'area'}
                    expanded={w.size === 'full'}
                  />
                ) : (
                  <CapsuleBarChart
                    items={dataset.points.map((pt, idx) => ({
                      label: pt.label,
                      valueLabel:
                        w.groupBy === 'month' ? formatBRL(pt.valueCents) : `${pt.percent}%`,
                      percent: pt.percent,
                      color: palette[idx % palette.length],
                      detail: formatBRL(pt.valueCents),
                    }))}
                    showLegend={w.groupBy !== 'month'}
                  />
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Modal Adicionar / Editar Card */}
      <Modal
        open={modalOpen}
        title={editingId ? 'Editar card de gráfico' : 'Adicionar card ao painel'}
        onClose={() => setModalOpen(false)}
      >
        <form className="form-stack" onSubmit={handleSaveWidget}>
          <div className="field">
            <label>Título (opcional)</label>
            <input
              className="input"
              placeholder={getDefaultWidgetTitle({ metric: draftMetric, groupBy: draftGroupBy })}
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
            />
          </div>

          <div className="field-row">
            <div className="field">
              <label>Dado</label>
              <select
                className="select"
                value={draftMetric}
                onChange={(e) => handleMetricChange(e.target.value as ChartMetric)}
              >
                {(Object.keys(CHART_METRIC_LABELS) as ChartMetric[]).map((m) => (
                  <option key={m} value={m}>
                    {CHART_METRIC_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Agrupamento</label>
              <select
                className="select"
                value={draftGroupBy}
                onChange={(e) => handleGroupByChange(e.target.value as ChartGroupBy)}
              >
                {validGroups.map((g) => (
                  <option key={g} value={g}>
                    {CHART_GROUPBY_LABELS[g]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label>Período</label>
              <select
                className="select"
                value={draftPeriod}
                onChange={(e) => setDraftPeriod(e.target.value as ChartPeriod)}
              >
                {validPeriods.map((p) => (
                  <option key={p} value={p}>
                    {CHART_PERIOD_LABELS[p]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Tipo de gráfico</label>
              <select
                className="select"
                value={draftType}
                onChange={(e) => setDraftType(e.target.value as ChartVisualType)}
              >
                {validTypes.map((t) => (
                  <option key={t} value={t}>
                    {CHART_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label>Tamanho no PC (no celular é sempre 1 por linha)</label>
            <select
              className="select"
              value={draftSize}
              onChange={(e) => setDraftSize(e.target.value as ChartCardSize)}
            >
              <option value="half">Meia largura (1 coluna)</option>
              <option value="full">Largura total (2 colunas)</option>
            </select>
          </div>

          <button type="submit" className="btn btn-primary mt-1">
            {editingId ? 'Salvar alterações' : 'Adicionar ao painel'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
