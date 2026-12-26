import { getEffectiveAssetValueCents } from './assetUnification';
import { computeCardStatementSummary } from './cards';
import { UNDETAILED_INVOICE_LABEL } from './charts';
import { addMonths, formatMonthShort, getNextMonth, getYearMonth } from './money';
import { expandRecurringForMonth } from './recurring';
import type {
  Account,
  CardStatement,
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
} from './types';

export const CHART_METRIC_LABELS: Record<ChartMetric, string> = {
  expenses: 'Gastos',
  incomes: 'Receitas',
  cashflow: 'Ganhos × Gastos',
  installments: 'Parcelas',
  investments: 'Investimentos',
};

export const CHART_GROUPBY_LABELS: Record<ChartGroupBy, string> = {
  category: 'Categoria',
  month: 'Mês',
  card: 'Cartão',
  account: 'Conta / Caixinha',
  bucket: 'Faixa da carteira',
  expenseType: 'Fixas × Parcelas × Avulsos',
};

export const CHART_PERIOD_LABELS: Record<ChartPeriod, string> = {
  global: 'Seguir filtro geral',
  this_month: 'Este mês',
  next_month: 'Próximo mês',
  last_3m: 'Últimos 3 meses',
  last_6m: 'Últimos 6 meses',
  next_6m: 'Próximos 6 meses',
  all_future: 'Todas as futuras',
  current: 'Posição atual',
};

export const CHART_TYPE_LABELS: Record<ChartVisualType, string> = {
  bar: 'Barras',
  line: 'Linha',
  donut: 'Rosca',
  area: 'Área',
  kpi: 'Só o número',
};

export function getValidGroupBys(metric: ChartMetric): ChartGroupBy[] {
  if (metric === 'expenses') return ['category', 'month', 'card', 'account', 'expenseType'];
  if (metric === 'incomes') return ['category', 'month', 'account'];
  if (metric === 'cashflow') return ['month'];
  if (metric === 'installments') return ['month', 'card', 'category'];
  return ['bucket', 'month'];
}

export function getValidChartTypes(
  _metric: ChartMetric,
  groupBy: ChartGroupBy,
): ChartVisualType[] {
  if (groupBy === 'month') {
    return ['bar', 'line', 'area', 'kpi'];
  }
  return ['bar', 'donut', 'kpi'];
}

export function getValidPeriods(
  metric: ChartMetric,
  groupBy: ChartGroupBy,
): ChartPeriod[] {
  if (metric === 'investments' && groupBy === 'bucket') return ['current'];
  if (metric === 'investments' && groupBy === 'month') return ['global', 'last_3m', 'last_6m'];
  if (metric === 'installments') return ['global', 'next_month', 'next_6m', 'all_future'];
  if (groupBy === 'month') return ['global', 'last_3m', 'last_6m', 'next_6m'];
  return ['global', 'this_month', 'next_month', 'last_3m', 'last_6m'];
}

export function coerceValidWidgetConfig(draft: ChartWidgetConfig): ChartWidgetConfig {
  const validGroups = getValidGroupBys(draft.metric);
  const groupBy = validGroups.includes(draft.groupBy) ? draft.groupBy : validGroups[0];
  const validTypes = getValidChartTypes(draft.metric, groupBy);
  const chartType = validTypes.includes(draft.chartType) ? draft.chartType : validTypes[0];
  const validPeriods = getValidPeriods(draft.metric, groupBy);
  const period = validPeriods.includes(draft.period) ? draft.period : validPeriods[0];
  return { ...draft, groupBy, chartType, period };
}

export function getDefaultWidgetTitle(widget: Pick<ChartWidgetConfig, 'metric' | 'groupBy'>): string {
  if (widget.metric === 'cashflow') return 'Ganhos × Gastos';
  if (widget.metric === 'expenses' && widget.groupBy === 'expenseType') {
    return 'Fixas × Parcelas × Avulsos';
  }
  if (widget.metric === 'investments' && widget.groupBy === 'month') {
    return 'Dividendos por mês';
  }
  if (widget.metric === 'investments' && widget.groupBy === 'bucket') {
    return 'Investimentos por faixa';
  }
  if (widget.metric === 'installments' && widget.groupBy === 'month') {
    return 'Parcelas nos próximos meses';
  }
  return `${CHART_METRIC_LABELS[widget.metric]} por ${CHART_GROUPBY_LABELS[widget.groupBy].toLowerCase()}`;
}

export const DEFAULT_CHARTS_LAYOUT: ChartWidgetConfig[] = [
  {
    id: 'w_exp_cat',
    metric: 'expenses',
    groupBy: 'category',
    period: 'global',
    chartType: 'bar',
    size: 'half',
  },
  {
    id: 'w_exp_type',
    metric: 'expenses',
    groupBy: 'expenseType',
    period: 'global',
    chartType: 'donut',
    size: 'half',
  },
  {
    id: 'w_cashflow',
    metric: 'cashflow',
    groupBy: 'month',
    period: 'global',
    chartType: 'bar',
    size: 'full',
  },
  {
    id: 'w_inst_future',
    metric: 'installments',
    groupBy: 'month',
    period: 'all_future',
    chartType: 'bar',
    size: 'half',
  },
  {
    id: 'w_inv_bucket',
    metric: 'investments',
    groupBy: 'bucket',
    period: 'current',
    chartType: 'donut',
    size: 'half',
  },
];

export type GlobalPeriodPreset = 'selected' | 'last_3m' | 'last_6m' | 'next_6m';

export const GLOBAL_PERIOD_OPTIONS: { id: GlobalPeriodPreset; label: string }[] = [
  { id: 'selected', label: 'Mês selecionado' },
  { id: 'last_3m', label: 'Últimos 3 meses' },
  { id: 'last_6m', label: 'Últimos 6 meses' },
  { id: 'next_6m', label: 'Próximos 6 meses' },
];

export interface WidgetDataPoint {
  key: string;
  label: string;
  valueCents: number;
  percent: number;
}

export interface WidgetCashflowRow {
  month: string;
  label: string;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
}

export interface WidgetDataset {
  totalCents: number;
  points: WidgetDataPoint[];
  cashflowRows: WidgetCashflowRow[];
  periodLabel: string;
  emptyMessage: string;
  kpiSubtitle?: string;
}

export interface DashboardDataInputs {
  accounts: Account[];
  cards: CreditCard[];
  cardStatements: CardStatement[];
  transactions: Transaction[];
  recurringRules: RecurringRule[];
  assets: InvestmentAsset[];
  strategy: InvestmentStrategy;
  dividends: DividendRecord[];
  selectedMonth: string;
  globalPreset: GlobalPeriodPreset;
  todayIso: string;
}

function buildMonthRange(endMonth: string, count: number): string[] {
  return Array.from({ length: count }, (_, idx) => addMonths(endMonth, idx - (count - 1)));
}

function buildForwardRange(startMonth: string, count: number): string[] {
  return Array.from({ length: count }, (_, idx) => addMonths(startMonth, idx));
}

function resolveMonths(
  widget: ChartWidgetConfig,
  selectedMonth: string,
  globalPreset: GlobalPeriodPreset,
  todayIso: string,
): { months: string[]; label: string } {
  const thisMonth = getYearMonth(todayIso);
  const nextMonth = getNextMonth(todayIso);

  const effective = widget.period === 'global' ? globalPreset : widget.period;

  if (widget.groupBy === 'month' && effective === 'selected') {
    return {
      months: buildMonthRange(addMonths(selectedMonth, 1), 6),
      label: `6 meses (ref. ${formatMonthShort(selectedMonth)})`,
    };
  }
  if (effective === 'selected') {
    return { months: [selectedMonth], label: formatMonthShort(selectedMonth) };
  }
  if (effective === 'this_month') {
    return { months: [thisMonth], label: `Este mês (${formatMonthShort(thisMonth)})` };
  }
  if (effective === 'next_month') {
    return { months: [nextMonth], label: `Próximo mês (${formatMonthShort(nextMonth)})` };
  }
  if (effective === 'last_3m') {
    return { months: buildMonthRange(selectedMonth, 3), label: 'Últimos 3 meses' };
  }
  if (effective === 'last_6m') {
    return { months: buildMonthRange(selectedMonth, 6), label: 'Últimos 6 meses' };
  }
  if (effective === 'next_6m') {
    return { months: buildForwardRange(selectedMonth, 6), label: 'Próximos 6 meses' };
  }
  return { months: [], label: 'Futuras' };
}

function aggregatePoints(map: Map<string, number>, sortByValue = true): {
  totalCents: number;
  points: WidgetDataPoint[];
} {
  const entries = Array.from(map.entries())
    .filter(([, v]) => v > 0)
    .map(([key, valueCents]) => ({ key, label: key, valueCents }));

  if (sortByValue) entries.sort((a, b) => b.valueCents - a.valueCents);
  const totalCents = entries.reduce((sum, e) => sum + e.valueCents, 0);

  return {
    totalCents,
    points: entries.map((e) => ({
      ...e,
      percent: totalCents > 0 ? Math.round((e.valueCents / totalCents) * 100) : 0,
    })),
  };
}

function getMonthExpensesAndIncomes(inputs: DashboardDataInputs, month: string) {
  const monthTxs = inputs.transactions.filter((tx) => tx.competenceMonth === month);
  const virtualOcc = expandRecurringForMonth(inputs.recurringRules, monthTxs, month);
  const stmtMap = new Map(
    inputs.cardStatements.filter((s) => s.month === month).map((s) => [s.cardId, s]),
  );
  const activeCards = inputs.cards.filter((c) => !c.archived);

  const cardSummaries = activeCards.map((card) => {
    const cardRec = virtualOcc
      .filter((occ) => occ.rule.sourceType === 'card' && occ.rule.sourceId === card.id)
      .map((occ) => ({
        amountCents: occ.amountCents,
        category: occ.category,
        description: occ.description,
      }));
    return computeCardStatementSummary(card, month, stmtMap.get(card.id), monthTxs, cardRec);
  });

  const accountExpenses = monthTxs.filter((tx) => tx.type === 'expense' && tx.sourceType === 'account');
  const accountRecExpenses = virtualOcc.filter(
    (occ) => occ.rule.type === 'expense' && occ.rule.sourceType === 'account',
  );
  const accountIncomes = monthTxs.filter((tx) => tx.type === 'income' && tx.sourceType === 'account');
  const accountRecIncomes = virtualOcc.filter(
    (occ) => occ.rule.type === 'income' && occ.rule.sourceType === 'account',
  );

  return { cardSummaries, accountExpenses, accountRecExpenses, accountIncomes, accountRecIncomes };
}

export function computeWidgetDataset(
  rawWidget: ChartWidgetConfig,
  inputs: DashboardDataInputs,
): WidgetDataset {
  const widget = coerceValidWidgetConfig(rawWidget);
  const accMap = new Map(inputs.accounts.map((a) => [a.id, a.name]));
  const cardMap = new Map(inputs.cards.map((c) => [c.id, c.name]));
  const { months, label: periodLabel } = resolveMonths(
    widget,
    inputs.selectedMonth,
    inputs.globalPreset,
    inputs.todayIso,
  );

  // ================= INVESTIMENTOS =================
  if (widget.metric === 'investments') {
    if (widget.groupBy === 'bucket') {
      const map = new Map<string, number>();
      for (const b of inputs.strategy.buckets) map.set(b.name, 0);
      const bucketNames = new Map(inputs.strategy.buckets.map((b) => [b.key, b.name]));
      for (const a of inputs.assets) {
        const name = bucketNames.get(a.bucketKey) ?? a.bucketKey;
        map.set(name, (map.get(name) ?? 0) + getEffectiveAssetValueCents(a));
      }
      const agg = aggregatePoints(map, false);
      return {
        ...agg,
        cashflowRows: [],
        periodLabel: 'Posição atual',
        emptyMessage: 'Cadastre ativos em Investimentos para visualizar a distribuição por faixa.',
        kpiSubtitle: 'Total na carteira (sem moedas de viagem)',
      };
    }

    // Dividendos por mês
    const map = new Map<string, number>();
    for (const m of months) {
      const sum = inputs.dividends
        .filter((d) => (d.month || d.date.slice(0, 7)) === m)
        .reduce((acc, d) => acc + Math.max(0, d.amountCents), 0);
      map.set(formatMonthShort(m), sum);
    }
    const entries = months.map((m) => ({
      key: m,
      label: formatMonthShort(m),
      valueCents: map.get(formatMonthShort(m)) ?? 0,
    }));
    const totalCents = entries.reduce((sum, e) => sum + e.valueCents, 0);
    const maxVal = Math.max(1, ...entries.map((e) => e.valueCents));
    return {
      totalCents,
      points: totalCents > 0 ? entries.map((e) => ({ ...e, percent: Math.round((e.valueCents / maxVal) * 100) })) : [],
      cashflowRows: [],
      periodLabel,
      emptyMessage: 'Sem dividendos registrados neste período.',
      kpiSubtitle: `Dividendos (${periodLabel})`,
    };
  }

  // ================= PARCELAS =================
  if (widget.metric === 'installments') {
    const startMonth =
      widget.period === 'next_month' ? getNextMonth(inputs.todayIso) : inputs.selectedMonth;
    const isAllFuture = widget.period === 'all_future';
    const allowedMonths = new Set(months);
    const filtered = inputs.transactions.filter((tx) => {
      if (tx.type !== 'expense' || !tx.installmentGroupId || (tx.installmentTotal ?? 1) <= 1) {
        return false;
      }
      if (isAllFuture) return tx.competenceMonth >= startMonth;
      return allowedMonths.has(tx.competenceMonth);
    });

    if (widget.groupBy === 'month') {
      const monthMap = new Map<string, number>();
      for (const tx of filtered) {
        monthMap.set(tx.competenceMonth, (monthMap.get(tx.competenceMonth) ?? 0) + tx.amountCents);
      }
      const sortedMonths = Array.from(monthMap.keys()).sort();
      const totalCents = filtered.reduce((sum, tx) => sum + tx.amountCents, 0);
      const maxVal = Math.max(1, ...Array.from(monthMap.values()));
      return {
        totalCents,
        points: sortedMonths.map((m) => ({
          key: m,
          label: formatMonthShort(m),
          valueCents: monthMap.get(m) ?? 0,
          percent: Math.round(((monthMap.get(m) ?? 0) / maxVal) * 100),
        })),
        cashflowRows: [],
        periodLabel: isAllFuture ? `A partir de ${formatMonthShort(startMonth)}` : periodLabel,
        emptyMessage: 'Nenhuma parcela encontrada nesse período.',
        kpiSubtitle: 'Total em parcelas',
      };
    }

    const map = new Map<string, number>();
    for (const tx of filtered) {
      const key =
        widget.groupBy === 'card'
          ? tx.sourceType === 'card'
            ? cardMap.get(tx.sourceId) ?? 'Cartão'
            : 'Conta'
          : tx.category || 'Outros';
      map.set(key, (map.get(key) ?? 0) + tx.amountCents);
    }
    const agg = aggregatePoints(map);
    return {
      ...agg,
      cashflowRows: [],
      periodLabel: isAllFuture ? `A partir de ${formatMonthShort(startMonth)}` : periodLabel,
      emptyMessage: 'Nenhuma parcela encontrada nesse período.',
      kpiSubtitle: 'Total em parcelas',
    };
  }

  // ================= GANHOS × GASTOS (CASHFLOW) =================
  if (widget.metric === 'cashflow') {
    const rows: WidgetCashflowRow[] = months.map((m) => {
      const { cardSummaries, accountExpenses, accountRecExpenses, accountIncomes, accountRecIncomes } =
        getMonthExpensesAndIncomes(inputs, m);
      const incomeCents =
        accountIncomes.reduce((s, tx) => s + tx.amountCents, 0) +
        accountRecIncomes.reduce((s, o) => s + o.amountCents, 0);
      const expenseCents =
        cardSummaries.reduce((s, c) => s + c.effectiveTotalCents, 0) +
        accountExpenses.reduce((s, tx) => s + tx.amountCents, 0) +
        accountRecExpenses.reduce((s, o) => s + o.amountCents, 0);
      return {
        month: m,
        label: formatMonthShort(m),
        incomeCents,
        expenseCents,
        netCents: incomeCents - expenseCents,
      };
    });

    const hasAny = rows.some((r) => r.incomeCents > 0 || r.expenseCents > 0);
    const totalNet = rows.reduce((s, r) => s + r.netCents, 0);
    const maxAbs = Math.max(1, ...rows.flatMap((r) => [r.incomeCents, r.expenseCents]));

    return {
      totalCents: totalNet,
      points: hasAny
        ? rows.map((r) => ({
            key: r.month,
            label: r.label,
            valueCents: r.netCents,
            percent: Math.round((Math.abs(r.netCents) / maxAbs) * 100),
          }))
        : [],
      cashflowRows: hasAny ? rows : [],
      periodLabel,
      emptyMessage: 'Ainda há poucos dados mensais para comparar ganhos e gastos.',
      kpiSubtitle: 'Diferença acumulada no período',
    };
  }

  // ================= RECEITAS =================
  if (widget.metric === 'incomes') {
    if (widget.groupBy === 'month') {
      const points = months.map((m) => {
        const { accountIncomes, accountRecIncomes } = getMonthExpensesAndIncomes(inputs, m);
        const val =
          accountIncomes.reduce((s, tx) => s + tx.amountCents, 0) +
          accountRecIncomes.reduce((s, o) => s + o.amountCents, 0);
        return { key: m, label: formatMonthShort(m), valueCents: val };
      });
      const totalCents = points.reduce((s, p) => s + p.valueCents, 0);
      const maxVal = Math.max(1, ...points.map((p) => p.valueCents));
      return {
        totalCents,
        points: totalCents > 0 ? points.map((p) => ({ ...p, percent: Math.round((p.valueCents / maxVal) * 100) })) : [],
        cashflowRows: [],
        periodLabel,
        emptyMessage: 'Nenhuma receita registrada neste período.',
        kpiSubtitle: `Receitas (${periodLabel})`,
      };
    }

    const map = new Map<string, number>();
    for (const m of months) {
      const { accountIncomes, accountRecIncomes } = getMonthExpensesAndIncomes(inputs, m);
      for (const tx of accountIncomes) {
        const k = widget.groupBy === 'account' ? accMap.get(tx.sourceId) ?? 'Conta' : tx.category || 'Outros';
        map.set(k, (map.get(k) ?? 0) + tx.amountCents);
      }
      for (const o of accountRecIncomes) {
        const k = widget.groupBy === 'account' ? accMap.get(o.rule.sourceId) ?? 'Conta' : o.category || 'Outros';
        map.set(k, (map.get(k) ?? 0) + o.amountCents);
      }
    }
    const agg = aggregatePoints(map);
    return {
      ...agg,
      cashflowRows: [],
      periodLabel,
      emptyMessage: 'Nenhuma receita registrada neste período.',
      kpiSubtitle: `Receitas (${periodLabel})`,
    };
  }

  // ================= GASTOS (EXPENSES) =================
  if (widget.groupBy === 'month') {
    const points = months.map((m) => {
      const { cardSummaries, accountExpenses, accountRecExpenses } = getMonthExpensesAndIncomes(inputs, m);
      const val =
        cardSummaries.reduce((s, c) => s + c.effectiveTotalCents, 0) +
        accountExpenses.reduce((s, tx) => s + tx.amountCents, 0) +
        accountRecExpenses.reduce((s, o) => s + o.amountCents, 0);
      return { key: m, label: formatMonthShort(m), valueCents: val };
    });
    const totalCents = points.reduce((s, p) => s + p.valueCents, 0);
    const maxVal = Math.max(1, ...points.map((p) => p.valueCents));
    return {
      totalCents,
      points: totalCents > 0 ? points.map((p) => ({ ...p, percent: Math.round((p.valueCents / maxVal) * 100) })) : [],
      cashflowRows: [],
      periodLabel,
      emptyMessage: 'Nenhum gasto encontrado neste período.',
      kpiSubtitle: `Gastos (${periodLabel})`,
    };
  }

  const map = new Map<string, number>();
  const add = (key: string, cents: number) => {
    if (cents <= 0) return;
    map.set(key, (map.get(key) ?? 0) + cents);
  };

  for (const m of months) {
    const { cardSummaries, accountExpenses, accountRecExpenses } = getMonthExpensesAndIncomes(inputs, m);

    for (const cs of cardSummaries) {
      if (widget.groupBy === 'card') {
        add(cs.card.name, cs.effectiveTotalCents);
        continue;
      }
      if (widget.groupBy === 'account') {
        add(`Cartão: ${cs.card.name}`, cs.effectiveTotalCents);
        continue;
      }
      if (cs.mode === 'manual_total') {
        add(UNDETAILED_INVOICE_LABEL, cs.effectiveTotalCents);
      } else {
        for (const tx of cs.items) {
          if (tx.type !== 'expense') continue;
          if (widget.groupBy === 'category') add(tx.category || 'Outros', tx.amountCents);
          else if (widget.groupBy === 'expenseType') {
            add(
              tx.recurringRuleId ? 'Fixas' : (tx.installmentTotal ?? 1) > 1 ? 'Parcelas' : 'Avulsos',
              tx.amountCents,
            );
          }
        }
        for (const rec of cs.recurringItems) {
          if (widget.groupBy === 'category') add(rec.category || 'Outros', rec.amountCents);
          else if (widget.groupBy === 'expenseType') add('Fixas', rec.amountCents);
        }
      }
    }

    if (widget.groupBy !== 'card') {
      for (const tx of accountExpenses) {
        if (widget.groupBy === 'category') add(tx.category || 'Outros', tx.amountCents);
        else if (widget.groupBy === 'account') add(accMap.get(tx.sourceId) ?? 'Conta', tx.amountCents);
        else if (widget.groupBy === 'expenseType') {
          add(
            tx.recurringRuleId ? 'Fixas' : (tx.installmentTotal ?? 1) > 1 ? 'Parcelas' : 'Avulsos',
            tx.amountCents,
          );
        }
      }
      for (const o of accountRecExpenses) {
        if (widget.groupBy === 'category') add(o.category || 'Outros', o.amountCents);
        else if (widget.groupBy === 'account') add(accMap.get(o.rule.sourceId) ?? 'Conta', o.amountCents);
        else if (widget.groupBy === 'expenseType') add('Fixas', o.amountCents);
      }
    }
  }

  const agg = aggregatePoints(map);
  return {
    ...agg,
    cashflowRows: [],
    periodLabel,
    emptyMessage:
      widget.groupBy === 'card'
        ? 'Nenhuma fatura de cartão encontrada neste período.'
        : 'Ainda há poucos gastos para exibir neste período.',
    kpiSubtitle: `Gastos (${periodLabel})`,
  };
}
