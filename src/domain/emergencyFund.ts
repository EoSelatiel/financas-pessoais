import type { CategorySlice } from './dashboard';
import {
  addMonths,
  diffMonths,
  foreignCentsToBrlCents,
  getTodayIso,
  getYearMonth,
  RATE_SCALE,
} from './money';
import type {
  CurrencyConfig,
  EmergencyExtraExpenseItem,
  EmergencyFundConfig,
  RecurringRule,
  SalaryTag,
  Transaction,
} from './types';

export const DEFAULT_ESSENTIAL_CATEGORIES = [
  'Moradia',
  'Alimentação',
  'Transporte',
  'Saúde',
];

export const EMERGENCY_MONTH_PRESETS = [3, 6, 12] as const;
export const EMERGENCY_SURPLUS_PRESETS = [25, 50, 75, 100] as const;

export const CVM_EMERGENCY_NOTE =
  'A CVM estima de 6 a 12 meses de gastos essenciais; 3 meses é um primeiro patamar para começar.';

export function createDefaultEmergencyFund(): EmergencyFundConfig {
  return {
    currentAmountCents: 0,
    targetAmountCents: 0,
    currencyCode: 'BRL',
    yieldMode: 'cdi',
    yieldRatePercent: 100,
    cdiReferenceAnnualPercent: 10.5,
    storageLocation: '',
    targetMonths: 3,
    essentialExpenseSource: 'fixed_and_extras',
    essentialCategories: [...DEFAULT_ESSENTIAL_CATEGORIES],
    manualMonthlyEssentialCents: 0,
    salaryAdjustmentCents: 0,
    excludedSalaryTxIds: [],
    excludedFixedRuleIds: [],
    extraEssentialItems: [],
    suggestedSurplusPercent: 50,
    monthlyContributionCents: 0,
    updatedAt: new Date().toISOString(),
  };
}

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function isSalaryCategory(category: string): boolean {
  return normalizeText(category) === 'salario';
}

export function detectSalaryTag(
  tx: Pick<Transaction, 'salaryTag' | 'description' | 'notes'>,
): SalaryTag {
  if (tx.salaryTag) return tx.salaryTag;
  const hay = normalizeText(`${tx.description} ${tx.notes ?? ''}`);
  if (/\b(13o|13º|13\s*salario|decimo\s*terceiro)\b/.test(hay)) {
    return 'thirteenth';
  }
  if (/\bferias\b/.test(hay)) {
    return 'vacation';
  }
  return 'regular';
}

export interface SalaryRegularEntry {
  tx: Transaction;
  excluded: boolean;
}

export interface SalarySpecialEntry {
  tx: Transaction;
  tag: 'thirteenth' | 'vacation';
}

export interface SalaryBaseSummary {
  source: 'transactions' | 'recurring_fallback' | 'none';
  monthsCount: number;
  averageMonthlyCents: number; // base antes do ajuste
  adjustmentCents: number;
  effectiveMonthlySalaryCents: number; // base + ajuste (nunca negativo)
  regularItems: SalaryRegularEntry[];
  specialItems: SalarySpecialEntry[];
  fallbackRecurringNames: string[];
}

export function computeSalaryBase(
  transactions: Transaction[],
  recurringRules: RecurringRule[],
  fund: Pick<EmergencyFundConfig, 'salaryAdjustmentCents' | 'excludedSalaryTxIds'>,
): SalaryBaseSummary {
  const excludedSet = new Set(fund.excludedSalaryTxIds ?? []);
  const salaryTxs = transactions
    .filter((tx) => tx.type === 'income' && isSalaryCategory(tx.category))
    .sort((a, b) => b.date.localeCompare(a.date));

  const regularItems: SalaryRegularEntry[] = [];
  const specialItems: SalarySpecialEntry[] = [];
  const monthlyTotals = new Map<string, number>();

  for (const tx of salaryTxs) {
    const tag = detectSalaryTag(tx);
    if (tag === 'thirteenth' || tag === 'vacation') {
      specialItems.push({ tx, tag });
    } else {
      const excluded = excludedSet.has(tx.id);
      regularItems.push({ tx, excluded });
      if (!excluded) {
        const month = tx.competenceMonth || getYearMonth(tx.date);
        monthlyTotals.set(month, (monthlyTotals.get(month) ?? 0) + Math.max(0, tx.amountCents));
      }
    }
  }

  const monthsCount = monthlyTotals.size;
  const totalRegular = Array.from(monthlyTotals.values()).reduce((sum, v) => sum + v, 0);
  const averageFromTxs = monthsCount > 0 ? Math.round(totalRegular / monthsCount) : 0;

  let source: SalaryBaseSummary['source'] = 'none';
  let averageMonthlyCents = 0;
  let fallbackRecurringNames: string[] = [];

  if (monthsCount > 0) {
    source = 'transactions';
    averageMonthlyCents = averageFromTxs;
  } else {
    const activeSalaryRules = recurringRules.filter(
      (r) => r.type === 'income' && r.active && isSalaryCategory(r.category),
    );
    if (activeSalaryRules.length > 0) {
      source = 'recurring_fallback';
      averageMonthlyCents = activeSalaryRules.reduce(
        (sum, r) => sum + Math.max(0, r.amountCents),
        0,
      );
      fallbackRecurringNames = activeSalaryRules.map((r) => r.description);
    }
  }

  const adjustmentCents = Math.round(fund.salaryAdjustmentCents ?? 0);
  const effectiveMonthlySalaryCents =
    source === 'none' && adjustmentCents <= 0
      ? 0
      : Math.max(0, averageMonthlyCents + adjustmentCents);

  return {
    source,
    monthsCount,
    averageMonthlyCents,
    adjustmentCents,
    effectiveMonthlySalaryCents,
    regularItems,
    specialItems,
    fallbackRecurringNames,
  };
}

export interface FixedEssentialEntry {
  rule: RecurringRule;
  included: boolean;
}

export interface FixedAndExtrasSummary {
  fixedItems: FixedEssentialEntry[];
  fixedTotalCents: number;
  extraItems: EmergencyExtraExpenseItem[];
  extraTotalCents: number;
  totalCents: number;
}

export function computeFixedAndExtraEssentials(
  fund: Pick<EmergencyFundConfig, 'excludedFixedRuleIds' | 'extraEssentialItems'>,
  recurringRules: RecurringRule[] = [],
): FixedAndExtrasSummary {
  const excludedSet = new Set(fund.excludedFixedRuleIds ?? []);
  const seenIds = new Set<string>();
  const fixedItems: FixedEssentialEntry[] = [];

  for (const rule of recurringRules) {
    if (rule.type !== 'expense' || !rule.active) continue;
    if (seenIds.has(rule.id)) continue;
    seenIds.add(rule.id);
    fixedItems.push({ rule, included: !excludedSet.has(rule.id) });
  }

  const fixedTotalCents = fixedItems.reduce(
    (sum, item) => (item.included ? sum + Math.max(0, item.rule.amountCents) : sum),
    0,
  );
  const extraItems = (fund.extraEssentialItems ?? []).filter(
    (item) => item.name.trim().length > 0 && item.amountCents > 0,
  );
  const extraTotalCents = extraItems.reduce(
    (sum, item) => sum + Math.max(0, Math.round(item.amountCents)),
    0,
  );

  return {
    fixedItems,
    fixedTotalCents,
    extraItems,
    extraTotalCents,
    totalCents: fixedTotalCents + extraTotalCents,
  };
}

export function computeEssentialMonthlyBrlCents(
  fund: Pick<
    EmergencyFundConfig,
    | 'essentialExpenseSource'
    | 'essentialCategories'
    | 'manualMonthlyEssentialCents'
    | 'excludedFixedRuleIds'
    | 'extraEssentialItems'
  >,
  categorySpending: CategorySlice[] = [],
  recurringRules: RecurringRule[] = [],
): number {
  if (fund.essentialExpenseSource === 'manual') {
    return Math.max(0, Math.round(fund.manualMonthlyEssentialCents ?? 0));
  }
  if (fund.essentialExpenseSource === 'categories') {
    const selected = new Set(fund.essentialCategories ?? DEFAULT_ESSENTIAL_CATEGORIES);
    return categorySpending.reduce(
      (sum, slice) => (selected.has(slice.category) ? sum + Math.max(0, slice.amountCents) : sum),
      0,
    );
  }
  const fixedExtras = computeFixedAndExtraEssentials(fund, recurringRules).totalCents;
  if (fixedExtras > 0) return fixedExtras;

  // Fallback para configurações antigas sem essentialExpenseSource definido
  if (!fund.essentialExpenseSource && categorySpending.length > 0) {
    const selected = new Set(fund.essentialCategories ?? DEFAULT_ESSENTIAL_CATEGORIES);
    return categorySpending.reduce(
      (sum, slice) => (selected.has(slice.category) ? sum + Math.max(0, slice.amountCents) : sum),
      0,
    );
  }
  return 0;
}

export interface EmergencyFundContext {
  transactions?: Transaction[];
  recurringRules?: RecurringRule[];
}

export interface EmergencyFundSummary {
  fund: EmergencyFundConfig;
  isForeign: boolean;
  symbol: string;
  rateMicros: number;
  rateDate: string | null;
  missingRate: boolean;
  currentBrlCents: number;
  essentialMonthlyBrlCents: number;
  monthlyBaseBrlCents: number;
  targetMonths: number;
  targetNativeCents: number;
  targetBrlCents: number;
  remainingNativeCents: number;
  remainingBrlCents: number;
  progressPercent: number;
  monthsCovered: number | null;
  effectiveAnnualYieldPercent: number;
  estimatedAnnualYieldNativeCents: number;
  estimatedMonthlyYieldNativeCents: number;
  estimatedMonthlyYieldBrlCents: number;
  monthsToGoal: number | null;
  monthlyNeededNativeCents: number | null;
  monthlyNeededBrlCents: number | null;
  salaryBase: SalaryBaseSummary;
  essentialsBreakdown: FixedAndExtrasSummary;
  monthlySurplusBrlCents: number | null;
  suggestedSurplusPercent: number;
  suggestedMonthlyContributionBrlCents: number | null;
  suggestedMonthlyContributionNativeCents: number | null;
  estimatedMonthsToComplete: number | null;
  estimatedCompletionMonth: string | null;
  needsExpensesSetup: boolean;
  plannedMonthlyContributionBrlCents: number;
  plannedMonthsToComplete: number | null;
  plannedCompletionMonth: string | null;
}

/**
 * Calcula métricas da Caixinha de Emergência (fora da estratégia e sem somar em dobro com outras caixinhas).
 */
export function computeEmergencyFundSummary(
  fund: EmergencyFundConfig,
  currencies: CurrencyConfig[],
  monthlyTotalExpenseBrlCents: number,
  categorySpending: CategorySlice[] = [],
  todayIso: string = getTodayIso(),
  context?: EmergencyFundContext,
): EmergencyFundSummary {
  const transactions = context?.transactions ?? [];
  const recurringRules = context?.recurringRules ?? [];

  const code = (fund.currencyCode || 'BRL').toUpperCase();
  const isForeign = code !== 'BRL';
  const currency = isForeign ? currencies.find((c) => c.code === code) : undefined;
  const symbol = isForeign ? currency?.symbol ?? code : 'R$';
  const rateMicros = isForeign ? currency?.currentRateMicros ?? 0 : RATE_SCALE;
  const rateDate = isForeign ? currency?.rateDate ?? null : null;
  const missingRate = isForeign && rateMicros <= 0;

  const toBrl = (cents: number) =>
    isForeign ? (rateMicros > 0 ? foreignCentsToBrlCents(cents, rateMicros) : 0) : cents;

  const brlToNative = (brlCents: number) =>
    isForeign
      ? rateMicros > 0
        ? Math.round((brlCents * RATE_SCALE) / rateMicros)
        : 0
      : brlCents;

  const salaryBase = computeSalaryBase(transactions, recurringRules, fund);
  const essentialsBreakdown = computeFixedAndExtraEssentials(fund, recurringRules);

  const targetMonths = Math.max(1, Math.round(fund.targetMonths ?? 3));
  const essentialMonthlyBrlCents = computeEssentialMonthlyBrlCents(
    fund,
    categorySpending,
    recurringRules,
  );
  const monthlyBaseBrlCents =
    essentialMonthlyBrlCents > 0 ? essentialMonthlyBrlCents : Math.max(0, monthlyTotalExpenseBrlCents);

  const currentBrlCents = toBrl(fund.currentAmountCents);

  let targetBrlCents: number;
  let targetNativeCents: number;
  if (essentialMonthlyBrlCents > 0) {
    targetBrlCents = essentialMonthlyBrlCents * targetMonths;
    targetNativeCents = missingRate ? fund.targetAmountCents : brlToNative(targetBrlCents);
  } else {
    targetNativeCents = fund.targetAmountCents;
    targetBrlCents = toBrl(fund.targetAmountCents);
  }

  const remainingNativeCents = Math.max(0, targetNativeCents - fund.currentAmountCents);
  const remainingBrlCents =
    essentialMonthlyBrlCents > 0 && !missingRate
      ? Math.max(0, targetBrlCents - currentBrlCents)
      : toBrl(remainingNativeCents);

  const progressPercent =
    targetNativeCents > 0
      ? Math.min(100, Math.round((fund.currentAmountCents / targetNativeCents) * 100))
      : 0;

  const monthsCovered =
    monthlyBaseBrlCents > 0 && !missingRate
      ? Math.round((currentBrlCents / monthlyBaseBrlCents) * 10) / 10
      : null;

  // Planejamento: sobra mensal, aporte sugerido e prazo estimado
  const suggestedSurplusPercent = Math.max(
    1,
    Math.min(100, Math.round(fund.suggestedSurplusPercent ?? 50)),
  );
  const monthlySurplusBrlCents =
    salaryBase.effectiveMonthlySalaryCents > 0
      ? salaryBase.effectiveMonthlySalaryCents - essentialMonthlyBrlCents
      : null;

  let suggestedMonthlyContributionBrlCents: number | null = null;
  let suggestedMonthlyContributionNativeCents: number | null = null;
  if (monthlySurplusBrlCents !== null) {
    if (monthlySurplusBrlCents > 0 && remainingBrlCents > 0) {
      suggestedMonthlyContributionBrlCents = Math.min(
        remainingBrlCents,
        Math.max(1, Math.round((monthlySurplusBrlCents * suggestedSurplusPercent) / 100)),
      );
    } else {
      suggestedMonthlyContributionBrlCents = 0;
    }
    suggestedMonthlyContributionNativeCents = missingRate
      ? null
      : brlToNative(suggestedMonthlyContributionBrlCents);
  }

  let estimatedMonthsToComplete: number | null = null;
  let estimatedCompletionMonth: string | null = null;
  if (targetBrlCents > 0 && remainingBrlCents <= 0 && !missingRate) {
    estimatedMonthsToComplete = 0;
  } else if (
    suggestedMonthlyContributionBrlCents !== null &&
    suggestedMonthlyContributionBrlCents > 0 &&
    remainingBrlCents > 0
  ) {
    estimatedMonthsToComplete = Math.ceil(remainingBrlCents / suggestedMonthlyContributionBrlCents);
    estimatedCompletionMonth = addMonths(getYearMonth(todayIso), estimatedMonthsToComplete);
  }

  // Planejamento simples escolhido pelo usuário ("quanto vou guardar por mês")
  const needsExpensesSetup = essentialMonthlyBrlCents <= 0;
  const plannedMonthlyContributionBrlCents = Math.max(
    0,
    Math.round(fund.monthlyContributionCents ?? 0),
  );
  let plannedMonthsToComplete: number | null = null;
  let plannedCompletionMonth: string | null = null;
  if (targetBrlCents > 0 && remainingBrlCents <= 0 && !missingRate) {
    plannedMonthsToComplete = 0;
  } else if (plannedMonthlyContributionBrlCents > 0 && remainingBrlCents > 0) {
    plannedMonthsToComplete = Math.ceil(remainingBrlCents / plannedMonthlyContributionBrlCents);
    plannedCompletionMonth = addMonths(getYearMonth(todayIso), plannedMonthsToComplete);
  }

  // Estimativa informativa de rendimento (o valor atual continua sendo atualizado manualmente pelo usuário)
  const effectiveAnnualYieldPercent =
    fund.yieldMode === 'cdi'
      ? Math.max(0, (fund.yieldRatePercent / 100) * Math.max(0, fund.cdiReferenceAnnualPercent))
      : Math.max(0, fund.yieldRatePercent);
  const monthlyRate = Math.pow(1 + effectiveAnnualYieldPercent / 100, 1 / 12) - 1;
  const estimatedAnnualYieldNativeCents = Math.round(
    (Math.max(0, fund.currentAmountCents) * effectiveAnnualYieldPercent) / 100,
  );
  const estimatedMonthlyYieldNativeCents = Math.round(
    Math.max(0, fund.currentAmountCents) * monthlyRate,
  );
  const estimatedMonthlyYieldBrlCents = toBrl(estimatedMonthlyYieldNativeCents);

  let monthsToGoal: number | null = null;
  let monthlyNeededNativeCents: number | null = null;
  let monthlyNeededBrlCents: number | null = null;

  if (fund.targetDate && remainingNativeCents > 0) {
    monthsToGoal = Math.max(1, diffMonths(getYearMonth(todayIso), getYearMonth(fund.targetDate)));
    monthlyNeededNativeCents = Math.ceil(remainingNativeCents / monthsToGoal);
    monthlyNeededBrlCents = toBrl(monthlyNeededNativeCents);
  }

  return {
    fund,
    isForeign,
    symbol,
    rateMicros,
    rateDate,
    missingRate,
    currentBrlCents,
    essentialMonthlyBrlCents,
    monthlyBaseBrlCents,
    targetMonths,
    targetNativeCents,
    targetBrlCents,
    remainingNativeCents,
    remainingBrlCents,
    progressPercent,
    monthsCovered,
    effectiveAnnualYieldPercent,
    estimatedAnnualYieldNativeCents,
    estimatedMonthlyYieldNativeCents,
    estimatedMonthlyYieldBrlCents,
    monthsToGoal,
    monthlyNeededNativeCents,
    monthlyNeededBrlCents,
    salaryBase,
    essentialsBreakdown,
    monthlySurplusBrlCents,
    suggestedSurplusPercent,
    suggestedMonthlyContributionBrlCents,
    suggestedMonthlyContributionNativeCents,
    estimatedMonthsToComplete,
    estimatedCompletionMonth,
    needsExpensesSetup,
    plannedMonthlyContributionBrlCents,
    plannedMonthsToComplete,
    plannedCompletionMonth,
  };
}
