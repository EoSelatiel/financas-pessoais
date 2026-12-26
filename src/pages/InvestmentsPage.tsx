import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coins,
  Compass,
  Info,
  Plane,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CapsuleBarChart } from '../components/CapsuleBarChart';
import { GradientProgressBar } from '../components/GradientProgressBar';
import { HelpCardButton, HelpTerm } from '../components/HelpTooltip';
import { Modal } from '../components/Modal';
import { StockAssistantPanel } from '../components/StockAssistantPanel';
import { SwitchRow } from '../components/Toast';
import {
  clearInvestorProfile,
  deleteCurrencyPurchase,
  deleteDividend,
  deleteInvestmentAsset,
  deleteTravelGoal,
  mergeInternalAssetPair,
  resolveLegacyDuplicates,
  saveCurrencyConfig,
  saveCurrencyPurchase,
  saveDividend,
  saveEmergencyFund,
  saveInvestmentAsset,
  saveInvestmentStrategy,
  saveInvestorProfileAnswers,
  saveInvestorProfileResult,
  saveStrategyMetadataOnly,
  saveTravelGoal,
  updateCurrencyRate,
  updateSettings,
  type LegacyDuplicateDecision,
} from '../db/actions';
import {
  assetToStockItem,
  classifyLegacyStockItems,
  findInternalAssetDuplicates,
  getEffectiveAssetValueCents,
  isAssetInPortfolio,
  isAssetObserving,
  normalizeAssetTicker,
} from '../domain/assetUnification';
import { createDefaultStockAssistantConfig, evaluateStockItem } from '../domain/stocks';
import { computeCurrencySummary, computeTravelGoalProgress } from '../domain/currencies';
import type { CategorySlice } from '../domain/dashboard';
import {
  computeEmergencyFundSummary,
  createDefaultEmergencyFund,
  CVM_EMERGENCY_NOTE,
  DEFAULT_ESSENTIAL_CATEGORIES,
  EMERGENCY_MONTH_PRESETS,
  EMERGENCY_SURPLUS_PRESETS,
} from '../domain/emergencyFund';
import {
  BUCKET_COLORS,
  BUCKET_ORDER,
  computeMonthlyDividends,
  computePortfolioComparison,
  createDefaultSimulatorConfig,
  evaluateInvestorProfile,
  getInvestorProfileVisual,
  INVESTOR_PROFILE_QUESTIONS,
  simulateContributionWithoutSelling,
  simulateHybridProjection,
  simulateManualContribution,
  validateStrategyTargets,
} from '../domain/investments';
import {
  addMonths,
  formatBRL,
  formatCentsForInput,
  formatCurrency,
  formatDateBR,
  formatMonthLabel,
  formatMonthShort,
  formatPercent,
  formatRate,
  formatRateForInput,
  generateId,
  getTodayIso,
  getYearMonth,
  parseMoneyInputToCents,
  parseRateInputToMicros,
} from '../domain/money';
import { fetchBrapiAssetProfile } from '../services/brapiQuote';
import { fetchExchangeRateToBRL } from '../services/exchangeRate';
import {
  DEFAULT_ASSET_TYPES,
  DEFAULT_EXPENSE_CATEGORIES,
  type AppSettings,
  type AssetFieldOrigin,
  type AssetOriginFieldKey,
  type BucketKey,
  type CurrencyConfig,
  type CurrencyPurchase,
  type DividendRecord,
  type EmergencyEssentialSource,
  type EmergencyExtraExpenseItem,
  type EmergencyFundYieldMode,
  type HybridLimitType,
  type InvestmentAsset,
  type InvestmentAssetStockData,
  type InvestmentStrategy,
  type RecurringRule,
  type SimulatorConfig,
  type SimulatorStrategyMode,
  type StrategyBucket,
  type Transaction,
  type TravelGoal,
} from '../domain/types';
import { DEFAULT_THEME } from '../domain/theme';

export type InvestmentsSubTab = 'strategy' | 'dividends' | 'currencies' | 'profile';

interface InvestmentsPageProps {
  settings: AppSettings;
  strategy: InvestmentStrategy;
  assets: InvestmentAsset[];
  dividends: DividendRecord[];
  currencies: CurrencyConfig[];
  currencyPurchases: CurrencyPurchase[];
  travelGoals: TravelGoal[];
  monthlyExpenseBrlCents: number;
  categorySpending?: CategorySlice[];
  transactions?: Transaction[];
  recurringRules?: RecurringRule[];
  initialSubTab?: InvestmentsSubTab;
  focusContributionSignal?: number;
  onNotify: (msg: string) => void;
}

function parsePercentField(raw: string): number | null {
  const trimmed = raw.trim().replace('%', '').replace(',', '.');
  if (trimmed === '') return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return null;
  return num;
}

function formatPercentField(val: number | null): string {
  if (val === null || Number.isNaN(val)) return '';
  return Number.isInteger(val) ? String(val) : String(val).replace('.', ',');
}

export function InvestmentsPage({
  settings,
  strategy,
  assets,
  dividends,
  currencies,
  currencyPurchases,
  travelGoals,
  monthlyExpenseBrlCents,
  categorySpending = [],
  transactions = [],
  recurringRules = [],
  initialSubTab = 'strategy',
  focusContributionSignal = 0,
  onNotify,
}: InvestmentsPageProps) {
  const [subTab, setSubTab] = useState<InvestmentsSubTab>(initialSubTab);

  // Rascunho editável das 3 faixas (sem modelos prontos e começando vazias)
  const [draftBuckets, setDraftBuckets] = useState<StrategyBucket[]>(strategy.buckets);
  const [draftPercentInputs, setDraftPercentInputs] = useState<Record<BucketKey, string>>(() => ({
    conservative: formatPercentField(
      strategy.buckets.find((b) => b.key === 'conservative')?.targetPercent ?? null,
    ),
    moderate: formatPercentField(
      strategy.buckets.find((b) => b.key === 'moderate')?.targetPercent ?? null,
    ),
    risk: formatPercentField(strategy.buckets.find((b) => b.key === 'risk')?.targetPercent ?? null),
  }));

  useEffect(() => {
    setDraftBuckets(strategy.buckets);
    setDraftPercentInputs({
      conservative: formatPercentField(
        strategy.buckets.find((b) => b.key === 'conservative')?.targetPercent ?? null,
      ),
      moderate: formatPercentField(
        strategy.buckets.find((b) => b.key === 'moderate')?.targetPercent ?? null,
      ),
      risk: formatPercentField(strategy.buckets.find((b) => b.key === 'risk')?.targetPercent ?? null),
    });
  }, [strategy]);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (focusContributionSignal > 0) {
      setSubTab('strategy');
      setTimeout(() => {
        document.getElementById('simulador-aporte')?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    }
  }, [focusContributionSignal]);

  // Simulador de Aporte (Automático / Manual / Híbrido) — salvo em settings.simulatorConfig
  const [simSectionTab, setSimSectionTab] = useState<'allocation' | 'stocks'>('allocation');
  const initialSim = settings.simulatorConfig ?? createDefaultSimulatorConfig();
  const [simMode, setSimMode] = useState<SimulatorStrategyMode>(initialSim.mode);
  const [contributionInput, setContributionInput] = useState(() =>
    initialSim.monthlyContributionCents > 0
      ? formatCentsForInput(initialSim.monthlyContributionCents)
      : '',
  );
  const [manualTargetInputs, setManualTargetInputs] = useState<Record<BucketKey, string>>(() => ({
    conservative:
      initialSim.manualTargetsCents.conservative > 0
        ? formatCentsForInput(initialSim.manualTargetsCents.conservative)
        : '',
    moderate:
      initialSim.manualTargetsCents.moderate > 0
        ? formatCentsForInput(initialSim.manualTargetsCents.moderate)
        : '',
    risk:
      initialSim.manualTargetsCents.risk > 0
        ? formatCentsForInput(initialSim.manualTargetsCents.risk)
        : '',
  }));
  const [contribPriorityOrder, setContribPriorityOrder] = useState<BucketKey[]>(
    initialSim.manualPriorityOrder?.length === 3
      ? [...initialSim.manualPriorityOrder]
      : [...BUCKET_ORDER],
  );
  const [hybridFocusBucket, setHybridFocusBucket] = useState<BucketKey>(
    initialSim.hybridFocusBucket ?? 'risk',
  );
  const [hybridMonthsInput, setHybridMonthsInput] = useState(() =>
    String(initialSim.hybridMonths ?? 3),
  );
  const [hybridLimitType, setHybridLimitType] = useState<HybridLimitType>(
    initialSim.hybridLimitType ?? 'percent',
  );
  const [hybridLimitPercentInput, setHybridLimitPercentInput] = useState(() =>
    String(initialSim.hybridLimitPercent ?? 30).replace('.', ','),
  );
  const [hybridLimitCentsInput, setHybridLimitCentsInput] = useState(() =>
    initialSim.hybridLimitCents > 0 ? formatCentsForInput(initialSim.hybridLimitCents) : '',
  );

  // Sincroniza apenas quando o config salvo é trocado externamente (ex.: importação de backup)
  const serializedSavedSim = JSON.stringify(settings.simulatorConfig ?? null);
  useEffect(() => {
    const saved = settings.simulatorConfig;
    if (!saved) return;
    setSimMode(saved.mode);
    setContributionInput(
      saved.monthlyContributionCents > 0
        ? formatCentsForInput(saved.monthlyContributionCents)
        : '',
    );
    setManualTargetInputs({
      conservative:
        saved.manualTargetsCents?.conservative > 0
          ? formatCentsForInput(saved.manualTargetsCents.conservative)
          : '',
      moderate:
        saved.manualTargetsCents?.moderate > 0
          ? formatCentsForInput(saved.manualTargetsCents.moderate)
          : '',
      risk:
        saved.manualTargetsCents?.risk > 0
          ? formatCentsForInput(saved.manualTargetsCents.risk)
          : '',
    });
    if (saved.manualPriorityOrder?.length === 3) {
      setContribPriorityOrder([...saved.manualPriorityOrder]);
    }
    setHybridFocusBucket(saved.hybridFocusBucket ?? 'risk');
    setHybridMonthsInput(String(saved.hybridMonths ?? 3));
    setHybridLimitType(saved.hybridLimitType ?? 'percent');
    setHybridLimitPercentInput(String(saved.hybridLimitPercent ?? 30).replace('.', ','));
    setHybridLimitCentsInput(
      saved.hybridLimitCents > 0 ? formatCentsForInput(saved.hybridLimitCents) : '',
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serializedSavedSim]);

  function persistSimulatorConfig(overrides?: Partial<SimulatorConfig>) {
    const nextConfig: SimulatorConfig = {
      mode: overrides?.mode ?? simMode,
      monthlyContributionCents:
        overrides?.monthlyContributionCents ?? parseMoneyInputToCents(contributionInput),
      manualTargetsCents: overrides?.manualTargetsCents ?? {
        conservative: parseMoneyInputToCents(manualTargetInputs.conservative),
        moderate: parseMoneyInputToCents(manualTargetInputs.moderate),
        risk: parseMoneyInputToCents(manualTargetInputs.risk),
      },
      manualPriorityOrder: overrides?.manualPriorityOrder ?? contribPriorityOrder,
      hybridFocusBucket: overrides?.hybridFocusBucket ?? hybridFocusBucket,
      hybridMonths:
        overrides?.hybridMonths ?? Math.max(1, Math.min(24, Number(hybridMonthsInput) || 1)),
      hybridLimitType: overrides?.hybridLimitType ?? hybridLimitType,
      hybridLimitPercent:
        overrides?.hybridLimitPercent ??
        Math.max(0, Math.min(100, Number(hybridLimitPercentInput.replace(',', '.')) || 0)),
      hybridLimitCents:
        overrides?.hybridLimitCents ?? parseMoneyInputToCents(hybridLimitCentsInput),
    };
    void updateSettings({ simulatorConfig: nextConfig });
  }

  function movePriorityBucket(index: number, delta: -1 | 1) {
    setContribPriorityOrder((prev) => {
      const targetIndex = index + delta;
      if (targetIndex < 0 || targetIndex >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      persistSimulatorConfig({ manualPriorityOrder: next });
      return next;
    });
  }

  // Modal de ativo unificado (Carteira e Observando)
  const [assetModalOpen, setAssetModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<InvestmentAsset | null>(null);
  const [assetBucket, setAssetBucket] = useState<BucketKey>('conservative');
  const [assetName, setAssetName] = useState('');
  const [assetTicker, setAssetTicker] = useState('');
  const [assetType, setAssetType] = useState<string>(DEFAULT_ASSET_TYPES[0]);
  const [assetUseQtyMode, setAssetUseQtyMode] = useState(false);
  const [assetQty, setAssetQty] = useState('0');
  const [assetUnitPrice, setAssetUnitPrice] = useState('');
  const [assetValue, setAssetValue] = useState('');
  const [assetNotes, setAssetNotes] = useState('');
  const [assetPendingStockData, setAssetPendingStockData] = useState<
    InvestmentAssetStockData | undefined
  >(undefined);
  const [assetFieldOrigins, setAssetFieldOrigins] = useState<
    Partial<Record<AssetOriginFieldKey, AssetFieldOrigin>>
  >({});
  const [assetLookupBusy, setAssetLookupBusy] = useState(false);
  const [assetLookupMsg, setAssetLookupMsg] = useState<{
    kind: 'idle' | 'loading' | 'success' | 'warning' | 'error';
    text: string;
  }>({ kind: 'idle', text: '' });
  const assetAutoFetchedRef = useRef<string>('');
  const assetLookupAbortRef = useRef<AbortController | null>(null);

  // Revisão de possíveis duplicados
  const [dupModalOpen, setDupModalOpen] = useState(false);
  const [legacyDecisions, setLegacyDecisions] = useState<Record<string, 'merge' | 'separate'>>({});
  const [internalDecisions, setInternalDecisions] = useState<Record<string, 'merge' | 'separate'>>({});
  const [dismissedInternalPairs, setDismissedInternalPairs] = useState<string[]>([]);

  const legacyDuplicateCandidates = useMemo(() => {
    const legacyItems = settings.stockAssistant?.items ?? [];
    if (legacyItems.length === 0) return [];
    return classifyLegacyStockItems(assets, legacyItems).duplicateCandidates;
  }, [assets, settings.stockAssistant?.items]);

  const internalDuplicatePairs = useMemo(() => {
    const dismissed = new Set(dismissedInternalPairs);
    return findInternalAssetDuplicates(assets).filter((p) => !dismissed.has(p.pairKey));
  }, [assets, dismissedInternalPairs]);

  const totalPendingDuplicates =
    legacyDuplicateCandidates.length + internalDuplicatePairs.length;

  const portfolioAssets = useMemo(() => assets.filter(isAssetInPortfolio), [assets]);
  const observingAssets = useMemo(() => assets.filter(isAssetObserving), [assets]);

  function openDuplicatesModal() {
    const nextLegacy: Record<string, 'merge' | 'separate'> = {};
    for (const c of legacyDuplicateCandidates) {
      nextLegacy[c.legacyStock.id] = legacyDecisions[c.legacyStock.id] ?? 'merge';
    }
    const nextInternal: Record<string, 'merge' | 'separate'> = {};
    for (const p of internalDuplicatePairs) {
      nextInternal[p.pairKey] = internalDecisions[p.pairKey] ?? 'merge';
    }
    setLegacyDecisions(nextLegacy);
    setInternalDecisions(nextInternal);
    setDupModalOpen(true);
  }

  async function handleApplyDuplicateDecisions() {
    const decisions: LegacyDuplicateDecision[] = legacyDuplicateCandidates.map((c) => ({
      legacyStockId: c.legacyStock.id,
      action: legacyDecisions[c.legacyStock.id] ?? 'merge',
      targetAssetId: c.matchingAsset.id,
    }));

    let mergedCount = 0;
    let separatedCount = 0;

    if (decisions.length > 0) {
      const res = await resolveLegacyDuplicates(decisions);
      mergedCount += res.mergedCount;
      separatedCount += res.separatedCount;
    }

    const newlyDismissed: string[] = [];
    for (const p of internalDuplicatePairs) {
      const action = internalDecisions[p.pairKey] ?? 'merge';
      if (action === 'merge') {
        const ok = await mergeInternalAssetPair(p.primary.id, p.duplicate.id);
        if (ok) mergedCount += 1;
      } else {
        newlyDismissed.push(p.pairKey);
        separatedCount += 1;
      }
    }
    if (newlyDismissed.length > 0) {
      setDismissedInternalPairs((prev) => Array.from(new Set([...prev, ...newlyDismissed])));
    }

    setDupModalOpen(false);
    onNotify(
      `Revisão concluída: ${mergedCount} unido(s), ${separatedCount} mantido(s) separado(s).`,
    );
  }

  // Dividendos
  const [divModalOpen, setDivModalOpen] = useState(false);
  const [divAssetName, setDivAssetName] = useState('');
  const [divDate, setDivDate] = useState(getTodayIso());
  const [divAmount, setDivAmount] = useState('');
  const [divNotes, setDivNotes] = useState('');

  // Moedas e viagem
  const [selectedCode, setSelectedCode] = useState('EUR');
  const [fetchingRate, setFetchingRate] = useState(false);
  const [rateModalOpen, setRateModalOpen] = useState(false);
  const [manualRateInput, setManualRateInput] = useState('');
  const [manualRateDate, setManualRateDate] = useState(getTodayIso());

  const [addCurrencyOpen, setAddCurrencyOpen] = useState(false);
  const [newCurrCode, setNewCurrCode] = useState('');
  const [newCurrName, setNewCurrName] = useState('');
  const [newCurrSymbol, setNewCurrSymbol] = useState('$');

  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [purchDate, setPurchDate] = useState(getTodayIso());
  const [purchForeign, setPurchForeign] = useState('');
  const [purchRate, setPurchRate] = useState('');
  const [purchIof, setPurchIof] = useState('');
  const [purchSpread, setPurchSpread] = useState('');
  const [purchLocation, setPurchLocation] = useState('');
  const [purchNotes, setPurchNotes] = useState('');

  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [goalName, setGoalName] = useState('');
  const [goalAmount, setGoalAmount] = useState('');
  const [goalDate, setGoalDate] = useState('');

  // Questionário orientativo (sincronizado com o IndexedDB e incluído no backup)
  const [answers, setAnswers] = useState<Record<string, number>>(
    () => settings.investorProfileAnswers ?? settings.investorProfileResult?.answers ?? {},
  );

  useEffect(() => {
    const savedAnswers =
      settings.investorProfileAnswers ?? settings.investorProfileResult?.answers ?? {};
    setAnswers(savedAnswers);
  }, [settings.investorProfileAnswers, settings.investorProfileResult]);

  // Caixinha de Emergência (fora da estratégia e separada das outras caixinhas)
  const emergencyFund = settings.emergencyFund ?? createDefaultEmergencyFund();
  const emergencySummary = useMemo(
    () =>
      computeEmergencyFundSummary(
        emergencyFund,
        currencies,
        monthlyExpenseBrlCents,
        categorySpending,
        getTodayIso(),
        { transactions, recurringRules },
      ),
    [emergencyFund, currencies, monthlyExpenseBrlCents, categorySpending, transactions, recurringRules],
  );
  const [efModalOpen, setEfModalOpen] = useState(false);
  const [efCurrent, setEfCurrent] = useState('');
  const [efTarget, setEfTarget] = useState('');
  const [efCurrency, setEfCurrency] = useState('BRL');
  const [efYieldMode, setEfYieldMode] = useState<EmergencyFundYieldMode>('cdi');
  const [efYieldRate, setEfYieldRate] = useState('100');
  const [efCdiRef, setEfCdiRef] = useState('10,5');
  const [efLocation, setEfLocation] = useState('');
  const [efTargetDate, setEfTargetDate] = useState('');
  const [efMonthsPreset, setEfMonthsPreset] = useState<'3' | '6' | '12' | 'custom'>('3');
  const [efCustomMonths, setEfCustomMonths] = useState('5');
  const [efSource, setEfSource] = useState<EmergencyEssentialSource>('fixed_and_extras');
  const [efCategories, setEfCategories] = useState<string[]>([...DEFAULT_ESSENTIAL_CATEGORIES]);
  const [efManualMonthly, setEfManualMonthly] = useState('');
  const [efSalaryAdjustment, setEfSalaryAdjustment] = useState('');
  const [efExcludedSalaryIds, setEfExcludedSalaryIds] = useState<string[]>([]);
  const [efExcludedFixedIds, setEfExcludedFixedIds] = useState<string[]>([]);
  const [efExtraItems, setEfExtraItems] = useState<EmergencyExtraExpenseItem[]>([]);
  const [efNewExtraName, setEfNewExtraName] = useState('');
  const [efNewExtraAmount, setEfNewExtraAmount] = useState('');
  const [efSurplusPct, setEfSurplusPct] = useState(50);
  const [efMonthlySaveInput, setEfMonthlySaveInput] = useState(() =>
    (emergencyFund.monthlyContributionCents ?? 0) > 0
      ? formatCentsForInput(emergencyFund.monthlyContributionCents ?? 0)
      : '',
  );
  const [efModalMonthlySave, setEfModalMonthlySave] = useState('');
  const [efShowAdvancedCard, setEfShowAdvancedCard] = useState(false);
  const [efShowAdvancedModal, setEfShowAdvancedModal] = useState(false);

  const savedMonthlySaveCents = emergencyFund.monthlyContributionCents ?? 0;
  useEffect(() => {
    setEfMonthlySaveInput(
      savedMonthlySaveCents > 0 ? formatCentsForInput(savedMonthlySaveCents) : '',
    );
  }, [savedMonthlySaveCents]);

  const efCardPlannedPreview = useMemo(() => {
    const cents = Math.max(0, parseMoneyInputToCents(efMonthlySaveInput));
    if (
      emergencySummary.targetBrlCents > 0 &&
      emergencySummary.remainingBrlCents <= 0 &&
      !emergencySummary.missingRate
    ) {
      return { cents, months: 0 as number | null };
    }
    if (cents > 0 && emergencySummary.remainingBrlCents > 0) {
      return { cents, months: Math.ceil(emergencySummary.remainingBrlCents / cents) };
    }
    return { cents, months: null };
  }, [
    efMonthlySaveInput,
    emergencySummary.targetBrlCents,
    emergencySummary.remainingBrlCents,
    emergencySummary.missingRate,
  ]);

  async function persistMonthlySave(rawValue: string) {
    const cents = Math.max(0, parseMoneyInputToCents(rawValue));
    if (cents === (emergencyFund.monthlyContributionCents ?? 0)) return;
    await saveEmergencyFund({
      ...emergencyFund,
      monthlyContributionCents: cents,
      updatedAt: new Date().toISOString(),
    });
  }

  async function handleUseSalarySuggestionOnCard() {
    const suggested = emergencySummary.suggestedMonthlyContributionBrlCents ?? 0;
    if (suggested <= 0) return;
    setEfMonthlySaveInput(formatCentsForInput(suggested));
    await saveEmergencyFund({
      ...emergencyFund,
      monthlyContributionCents: suggested,
      updatedAt: new Date().toISOString(),
    });
    onNotify(`Aporte mensal definido em ${formatBRL(suggested)}/mês.`);
  }

  const efCategoryOptions = useMemo(() => {
    const names = new Set<string>([
      ...DEFAULT_ESSENTIAL_CATEGORIES,
      ...DEFAULT_EXPENSE_CATEGORIES,
      ...categorySpending.map((c) => c.category),
      ...efCategories,
    ]);
    return Array.from(names);
  }, [categorySpending, efCategories]);

  const efCategoryAmountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const slice of categorySpending) {
      map.set(slice.category, slice.amountCents);
    }
    return map;
  }, [categorySpending]);

  const efDraftTargetMonths = useMemo(() => {
    if (efMonthsPreset !== 'custom') return Number(efMonthsPreset);
    const parsed = Math.round(Number(efCustomMonths.replace(',', '.')));
    return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
  }, [efMonthsPreset, efCustomMonths]);

  const efDraftAdjustmentCents = useMemo(() => {
    const trimmed = efSalaryAdjustment.trim();
    if (!trimmed) return 0;
    const isNeg = trimmed.startsWith('-');
    const absCents = Math.abs(parseMoneyInputToCents(trimmed));
    return isNeg ? -absCents : absCents;
  }, [efSalaryAdjustment]);

  const efDraftPreviewSummary = useMemo(
    () =>
      computeEmergencyFundSummary(
        {
          currentAmountCents: parseMoneyInputToCents(efCurrent),
          targetAmountCents: parseMoneyInputToCents(efTarget),
          currencyCode: efCurrency,
          yieldMode: efYieldMode,
          yieldRatePercent: Number(efYieldRate.replace(',', '.')) || 0,
          cdiReferenceAnnualPercent: Number(efCdiRef.replace(',', '.')) || 0,
          storageLocation: efLocation.trim(),
          targetDate: efTargetDate || undefined,
          targetMonths: efDraftTargetMonths,
          essentialExpenseSource: efSource,
          essentialCategories: efCategories,
          manualMonthlyEssentialCents: parseMoneyInputToCents(efManualMonthly),
          salaryAdjustmentCents: efDraftAdjustmentCents,
          excludedSalaryTxIds: efExcludedSalaryIds,
          excludedFixedRuleIds: efExcludedFixedIds,
          extraEssentialItems: efExtraItems,
          suggestedSurplusPercent: efSurplusPct,
          monthlyContributionCents: parseMoneyInputToCents(efModalMonthlySave),
          updatedAt: emergencyFund.updatedAt,
        },
        currencies,
        monthlyExpenseBrlCents,
        categorySpending,
        getTodayIso(),
        { transactions, recurringRules },
      ),
    [
      efCurrent,
      efTarget,
      efCurrency,
      efYieldMode,
      efYieldRate,
      efCdiRef,
      efLocation,
      efTargetDate,
      efDraftTargetMonths,
      efSource,
      efCategories,
      efManualMonthly,
      efDraftAdjustmentCents,
      efExcludedSalaryIds,
      efExcludedFixedIds,
      efExtraItems,
      efSurplusPct,
      efModalMonthlySave,
      emergencyFund.updatedAt,
      currencies,
      monthlyExpenseBrlCents,
      categorySpending,
      transactions,
      recurringRules,
    ],
  );

  function toggleEfCategory(cat: string) {
    setEfCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat],
    );
  }

  function toggleEfSalaryTx(txId: string) {
    setEfExcludedSalaryIds((prev) =>
      prev.includes(txId) ? prev.filter((id) => id !== txId) : [...prev, txId],
    );
  }

  function toggleEfFixedRule(ruleId: string) {
    setEfExcludedFixedIds((prev) =>
      prev.includes(ruleId) ? prev.filter((id) => id !== ruleId) : [...prev, ruleId],
    );
  }

  function handleAddEfExtraItem() {
    const cleanName = efNewExtraName.trim();
    const amountCents = parseMoneyInputToCents(efNewExtraAmount);
    if (!cleanName || amountCents <= 0) {
      onNotify('Informe nome e valor mensal maior que zero para o gasto essencial.');
      return;
    }
    setEfExtraItems((prev) => [
      ...prev,
      { id: generateId('efx'), name: cleanName, amountCents },
    ]);
    setEfNewExtraName('');
    setEfNewExtraAmount('');
  }

  function handleRemoveEfExtraItem(id: string) {
    setEfExtraItems((prev) => prev.filter((item) => item.id !== id));
  }

  function openEmergencyModal() {
    const savedMonths = Math.max(1, Math.round(emergencyFund.targetMonths ?? 3));
    if (EMERGENCY_MONTH_PRESETS.includes(savedMonths as (typeof EMERGENCY_MONTH_PRESETS)[number])) {
      setEfMonthsPreset(String(savedMonths) as '3' | '6' | '12');
    } else {
      setEfMonthsPreset('custom');
      setEfCustomMonths(String(savedMonths));
    }
    setEfSource(emergencyFund.essentialExpenseSource ?? 'fixed_and_extras');
    setEfCategories(
      emergencyFund.essentialCategories
        ? [...emergencyFund.essentialCategories]
        : [...DEFAULT_ESSENTIAL_CATEGORIES],
    );
    setEfManualMonthly(formatCentsForInput(emergencyFund.manualMonthlyEssentialCents ?? 0));
    const adj = emergencyFund.salaryAdjustmentCents ?? 0;
    setEfSalaryAdjustment(
      adj === 0 ? '' : `${adj < 0 ? '-' : ''}${formatCentsForInput(Math.abs(adj))}`,
    );
    setEfExcludedSalaryIds([...(emergencyFund.excludedSalaryTxIds ?? [])]);
    setEfExcludedFixedIds([...(emergencyFund.excludedFixedRuleIds ?? [])]);
    setEfExtraItems((emergencyFund.extraEssentialItems ?? []).map((item) => ({ ...item })));
    setEfNewExtraName('');
    setEfNewExtraAmount('');
    setEfSurplusPct(emergencyFund.suggestedSurplusPercent ?? 50);
    setEfModalMonthlySave(
      (emergencyFund.monthlyContributionCents ?? 0) > 0
        ? formatCentsForInput(emergencyFund.monthlyContributionCents ?? 0)
        : '',
    );
    setEfShowAdvancedModal(false);
    setEfCurrent(formatCentsForInput(emergencyFund.currentAmountCents));
    setEfTarget(formatCentsForInput(emergencyFund.targetAmountCents));
    setEfCurrency(emergencyFund.currencyCode || 'BRL');
    setEfYieldMode(emergencyFund.yieldMode);
    setEfYieldRate(String(emergencyFund.yieldRatePercent).replace('.', ','));
    setEfCdiRef(String(emergencyFund.cdiReferenceAnnualPercent).replace('.', ','));
    setEfLocation(emergencyFund.storageLocation || '');
    setEfTargetDate(emergencyFund.targetDate ?? '');
    setEfModalOpen(true);
  }

  async function handleSaveEmergencyFund(e: React.FormEvent) {
    e.preventDefault();
    const rate = Number(efYieldRate.replace(',', '.'));
    const cdiRef = Number(efCdiRef.replace(',', '.'));
    const computedTargetCents =
      efDraftPreviewSummary.essentialMonthlyBrlCents > 0 && !efDraftPreviewSummary.missingRate
        ? efDraftPreviewSummary.targetNativeCents
        : parseMoneyInputToCents(efTarget);

    await saveEmergencyFund({
      currentAmountCents: parseMoneyInputToCents(efCurrent),
      targetAmountCents: computedTargetCents,
      currencyCode: efCurrency,
      yieldMode: efYieldMode,
      yieldRatePercent: Number.isFinite(rate) && rate >= 0 ? rate : 0,
      cdiReferenceAnnualPercent: Number.isFinite(cdiRef) && cdiRef >= 0 ? cdiRef : 0,
      storageLocation: efLocation.trim(),
      targetDate: efTargetDate || undefined,
      targetMonths: efDraftTargetMonths,
      essentialExpenseSource: efSource,
      essentialCategories: efCategories,
      manualMonthlyEssentialCents: parseMoneyInputToCents(efManualMonthly),
      salaryAdjustmentCents: efDraftAdjustmentCents,
      excludedSalaryTxIds: efExcludedSalaryIds,
      excludedFixedRuleIds: efExcludedFixedIds,
      extraEssentialItems: efExtraItems,
      suggestedSurplusPercent: efSurplusPct,
      monthlyContributionCents: parseMoneyInputToCents(efModalMonthlySave),
      updatedAt: new Date().toISOString(),
    });
    setEfModalOpen(false);
    onNotify('Reserva de Emergência atualizada (fora da estratégia).');
  }

  // Resumo total das moedas (para inclusão opcional na estratégia)
  const allCurrencySummaries = useMemo(
    () => currencies.map((c) => computeCurrencySummary(c, currencyPurchases)),
    [currencies, currencyPurchases],
  );
  const totalTravelValueBrlCents = useMemo(
    () => allCurrencySummaries.reduce((sum, s) => sum + s.currentValueBrlCents, 0),
    [allCurrencySummaries],
  );

  // Estratégia ao vivo (recalcula a cada alteração do usuário)
  const liveStrategy: InvestmentStrategy = useMemo(
    () => ({
      id: 'strategy',
      buckets: draftBuckets,
      updatedAt: strategy.updatedAt,
    }),
    [draftBuckets, strategy.updatedAt],
  );

  const strategyValidation = useMemo(
    () => validateStrategyTargets(draftBuckets),
    [draftBuckets],
  );

  const themeBuckets = settings.theme?.chartColors.buckets ?? DEFAULT_THEME.chartColors.buckets;
  const themeDividendsColor = settings.theme?.chartColors.dividends ?? DEFAULT_THEME.chartColors.dividends;
  const bucketColor = (key: BucketKey) => themeBuckets[key] ?? BUCKET_COLORS[key];

  const portfolioComparison = useMemo(
    () =>
      computePortfolioComparison(liveStrategy, assets, {
        include: settings.includeTravelInStrategy,
        bucketKey: settings.travelStrategyBucket,
        valueCents: totalTravelValueBrlCents,
      }),
    [liveStrategy, assets, settings.includeTravelInStrategy, settings.travelStrategyBucket, totalTravelValueBrlCents],
  );

  const contributionCents = parseMoneyInputToCents(contributionInput);

  const autoSimulation = useMemo(
    () =>
      simulateContributionWithoutSelling(portfolioComparison, contributionCents, {
        mode: 'proportional',
      }),
    [portfolioComparison, contributionCents],
  );

  const manualTargetsCents = useMemo(
    () => ({
      conservative: parseMoneyInputToCents(manualTargetInputs.conservative),
      moderate: parseMoneyInputToCents(manualTargetInputs.moderate),
      risk: parseMoneyInputToCents(manualTargetInputs.risk),
    }),
    [manualTargetInputs],
  );

  const manualSimulation = useMemo(
    () =>
      simulateManualContribution(
        portfolioComparison,
        contributionCents,
        manualTargetsCents,
        contribPriorityOrder,
      ),
    [portfolioComparison, contributionCents, manualTargetsCents, contribPriorityOrder],
  );

  const hybridProjection = useMemo(
    () =>
      simulateHybridProjection(portfolioComparison, {
        monthlyContributionCents: contributionCents,
        hybridFocusBucket,
        hybridMonths: Math.max(1, Math.min(24, Number(hybridMonthsInput) || 1)),
        hybridLimitType,
        hybridLimitPercent: Math.max(
          0,
          Math.min(100, Number(hybridLimitPercentInput.replace(',', '.')) || 0),
        ),
        hybridLimitCents: parseMoneyInputToCents(hybridLimitCentsInput),
      }),
    [
      portfolioComparison,
      contributionCents,
      hybridFocusBucket,
      hybridMonthsInput,
      hybridLimitType,
      hybridLimitPercentInput,
      hybridLimitCentsInput,
    ],
  );

  const monthlyDividends = useMemo(() => computeMonthlyDividends(dividends), [dividends]);
  const maxDividendMonth = Math.max(1, ...monthlyDividends.map((m) => m.totalCents));

  const selectedCurrency =
    currencies.find((c) => c.code === selectedCode) ?? currencies[0] ?? null;
  const selectedCurrencySummary = useMemo(
    () =>
      selectedCurrency ? computeCurrencySummary(selectedCurrency, currencyPurchases) : null,
    [selectedCurrency, currencyPurchases],
  );
  const selectedCurrencyGoals = useMemo(
    () =>
      selectedCurrency
        ? travelGoals.filter((g) => g.currencyCode === selectedCurrency.code)
        : [],
    [travelGoals, selectedCurrency],
  );
  const selectedCurrencyPurchases = useMemo(
    () =>
      selectedCurrency
        ? currencyPurchases
            .filter((p) => p.currencyCode === selectedCurrency.code)
            .sort((a, b) => b.date.localeCompare(a.date))
        : [],
    [currencyPurchases, selectedCurrency],
  );

  function updateBucketField(key: BucketKey, field: 'name' | 'description', value: string) {
    setDraftBuckets((prev) =>
      prev.map((b) => (b.key === key ? { ...b, [field]: value } : b)),
    );
  }

  function updateBucketPercent(key: BucketKey, raw: string) {
    setDraftPercentInputs((prev) => ({ ...prev, [key]: raw }));
    const parsed = parsePercentField(raw);
    setDraftBuckets((prev) =>
      prev.map((b) => (b.key === key ? { ...b, targetPercent: parsed } : b)),
    );
  }

  async function handleSaveStrategy() {
    if (!strategyValidation.isValid) {
      onNotify(strategyValidation.statusText);
      return;
    }
    await saveInvestmentStrategy(liveStrategy);
    onNotify('Estratégia salva com sucesso.');
  }

  async function handleSaveBucketMetaBlur() {
    if (strategyValidation.isValid) return;
    // Persiste nomes/descrições mesmo enquanto os percentuais ainda estão em branco
    await saveStrategyMetadataOnly(draftBuckets);
  }

  function isQtyTypeDefault(type: string): boolean {
    return ['Ação', 'FII', 'ETF', 'BDR', 'Cripto / Bitcoin'].includes(type);
  }

  function openCreateAsset(bucketKey: BucketKey, startObserving = false) {
    const defaultType = startObserving ? 'Ação' : DEFAULT_ASSET_TYPES[0];
    setEditingAsset(null);
    setAssetBucket(bucketKey);
    setAssetName('');
    setAssetTicker('');
    setAssetType(defaultType);
    setAssetUseQtyMode(startObserving || isQtyTypeDefault(defaultType));
    setAssetQty(startObserving ? '0' : '1');
    setAssetUnitPrice('');
    setAssetValue('');
    setAssetNotes('');
    setAssetPendingStockData(undefined);
    setAssetFieldOrigins({});
    setAssetLookupMsg({ kind: 'idle', text: '' });
    assetAutoFetchedRef.current = '';
    setAssetModalOpen(true);
  }

  function openMoveToPortfolio(asset: InvestmentAsset) {
    setEditingAsset(asset);
    setAssetBucket(asset.bucketKey);
    setAssetName(asset.name);
    setAssetTicker(asset.ticker ?? '');
    setAssetType(asset.assetType);
    setAssetUseQtyMode(true);
    setAssetQty(asset.quantity && asset.quantity > 0 ? String(asset.quantity) : '1');
    setAssetUnitPrice(
      asset.unitPriceCents !== undefined && asset.unitPriceCents > 0
        ? formatCentsForInput(asset.unitPriceCents)
        : '',
    );
    setAssetValue(formatCentsForInput(getEffectiveAssetValueCents(asset)));
    setAssetNotes(asset.notes ?? '');
    setAssetPendingStockData(asset.stockData);
    setAssetFieldOrigins(asset.stockData?.fieldOrigins ? { ...asset.stockData.fieldOrigins } : {});
    setAssetLookupMsg({ kind: 'idle', text: '' });
    assetAutoFetchedRef.current = asset.ticker ?? '';
    setAssetModalOpen(true);
  }

  function openEditAsset(asset: InvestmentAsset) {
    const hasQtyFields = asset.quantity !== undefined || asset.unitPriceCents !== undefined;
    setEditingAsset(asset);
    setAssetBucket(asset.bucketKey);
    setAssetName(asset.name);
    setAssetTicker(asset.ticker ?? '');
    setAssetType(asset.assetType);
    setAssetUseQtyMode(hasQtyFields);
    setAssetQty(asset.quantity !== undefined ? String(asset.quantity) : '0');
    setAssetUnitPrice(
      asset.unitPriceCents !== undefined ? formatCentsForInput(asset.unitPriceCents) : '',
    );
    setAssetValue(formatCentsForInput(getEffectiveAssetValueCents(asset)));
    setAssetNotes(asset.notes ?? '');
    setAssetPendingStockData(asset.stockData);
    setAssetFieldOrigins(asset.stockData?.fieldOrigins ? { ...asset.stockData.fieldOrigins } : {});
    setAssetLookupMsg({ kind: 'idle', text: '' });
    assetAutoFetchedRef.current = asset.ticker ?? '';
    setAssetModalOpen(true);
  }

  async function runAssetModalLookup(rawTicker: string, isManualTrigger: boolean) {
    const cleanTicker = rawTicker.trim().toUpperCase();
    if (!cleanTicker) {
      if (isManualTrigger) onNotify('Informe o código/ticker (ex.: BBAS3).');
      return;
    }

    assetLookupAbortRef.current?.abort();
    const controller = new AbortController();
    assetLookupAbortRef.current = controller;

    setAssetLookupBusy(true);
    setAssetLookupMsg({ kind: 'loading', text: `Buscando ${cleanTicker} na brapi.dev...` });

    try {
      const res = await fetchBrapiAssetProfile(cleanTicker, settings.brapiToken, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;

      if (!res.ok) {
        setAssetLookupMsg({
          kind: 'error',
          text: res.error ?? 'Falha ao consultar a brapi.dev. Preencha manualmente.',
        });
        if (isManualTrigger && res.error) onNotify(res.error);
        return;
      }

      const nextOrigins: Partial<Record<AssetOriginFieldKey, AssetFieldOrigin>> = {
        ...assetFieldOrigins,
      };
      const applied: string[] = [];

      if (res.name) {
        setAssetName(res.name);
        nextOrigins.name = 'auto';
        applied.push('Nome');
      }
      if (res.priceCents !== undefined) {
        setAssetUseQtyMode(true);
        setAssetUnitPrice(formatCentsForInput(res.priceCents));
        nextOrigins.price = 'auto';
        applied.push('Preço');
      }

      const hasStockFields =
        res.annualDividends?.length ||
        res.ttmDividendPerShareCents !== undefined ||
        res.paymentsPerYear !== undefined ||
        res.lpaCents !== undefined ||
        res.vpaCents !== undefined ||
        res.pvp !== undefined ||
        res.roePercent !== undefined ||
        res.debtIndicator !== undefined ||
        res.priceCents !== undefined;

      if (hasStockFields) {
        const baseSd = assetPendingStockData ?? editingAsset?.stockData;
        if (res.annualDividends?.length) {
          nextOrigins.annualDividends = 'auto';
          applied.push('Dividendos');
        }
        if (res.ttmDividendPerShareCents !== undefined) nextOrigins.ttm = 'auto';
        if (res.paymentsPerYear !== undefined) nextOrigins.paymentsPerYear = 'auto';
        if (res.lpaCents !== undefined) {
          nextOrigins.lpa = 'auto';
          applied.push('LPA');
        }
        if (res.vpaCents !== undefined) {
          nextOrigins.vpa = 'auto';
          applied.push('VPA');
        }
        if (res.pvp !== undefined) {
          nextOrigins.pvp = 'auto';
          applied.push('P/VP');
        }
        if (res.roePercent !== undefined) {
          nextOrigins.roe = 'auto';
          applied.push('ROE');
        }
        if (res.debtIndicator) {
          nextOrigins.debt = 'auto';
          applied.push('Dívida');
        }
        setAssetPendingStockData({
          priceUpdatedAt: res.fetchedAt ?? baseSd?.priceUpdatedAt ?? new Date().toISOString(),
          priceSource: res.priceCents !== undefined ? 'brapi' : baseSd?.priceSource ?? 'manual',
          annualDividends: res.annualDividends ?? baseSd?.annualDividends ?? [],
          ttmDividendPerShareCents:
            res.ttmDividendPerShareCents ?? baseSd?.ttmDividendPerShareCents ?? 0,
          paymentsPerYear: res.paymentsPerYear ?? baseSd?.paymentsPerYear ?? 0,
          minYieldPercent: baseSd?.minYieldPercent,
          manualCeilingCents: baseSd?.manualCeilingCents,
          targetLevelOverride: baseSd?.targetLevelOverride,
          lpaCents: res.lpaCents ?? baseSd?.lpaCents,
          vpaCents: res.vpaCents ?? baseSd?.vpaCents,
          pvp: res.pvp ?? baseSd?.pvp,
          roePercent: res.roePercent ?? baseSd?.roePercent,
          debtIndicator: res.debtIndicator ?? baseSd?.debtIndicator,
          fieldOrigins: nextOrigins,
        });
      }

      setAssetFieldOrigins(nextOrigins);
      const summary = applied.length > 0 ? `Automático: ${applied.join(', ')}.` : 'Sem novos campos.';
      setAssetLookupMsg({
        kind: res.planNote ? 'warning' : 'success',
        text: res.planNote ? `${summary} ${res.planNote}` : summary,
      });
    } finally {
      if (!controller.signal.aborted) setAssetLookupBusy(false);
    }
  }

  useEffect(() => {
    if (!assetModalOpen || editingAsset) return;
    if (!settings.brapiToken?.trim()) return;
    const clean = assetTicker.trim().toUpperCase();
    if (!/^[A-Z]{4}\d{1,2}$/.test(clean)) return;
    if (assetAutoFetchedRef.current === clean) return;

    const timer = window.setTimeout(() => {
      assetAutoFetchedRef.current = clean;
      void runAssetModalLookup(clean, false);
    }, 550);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetModalOpen, editingAsset, assetTicker, settings.brapiToken]);

  async function handleSaveAsset(e: React.FormEvent) {
    e.preventDefault();
    const cleanTicker = normalizeAssetTicker(assetTicker);
    const cleanName = assetName.trim() || cleanTicker || '';
    if (!cleanName) return;

    const quantity = assetUseQtyMode
      ? Math.max(0, Math.floor(Number(assetQty) || 0))
      : undefined;
    const unitPriceCents = assetUseQtyMode ? parseMoneyInputToCents(assetUnitPrice) : undefined;
    const computedValueCents = assetUseQtyMode
      ? (quantity ?? 0) * (unitPriceCents ?? 0)
      : parseMoneyInputToCents(assetValue);

    const stockDataToSave = assetPendingStockData ?? editingAsset?.stockData;
    await saveInvestmentAsset({
      id: editingAsset?.id,
      bucketKey: assetBucket,
      name: cleanName,
      assetType,
      ticker: cleanTicker,
      quantity,
      unitPriceCents,
      valueCents: computedValueCents,
      stockData: stockDataToSave
        ? { ...stockDataToSave, fieldOrigins: { ...assetFieldOrigins } }
        : undefined,
      notes: assetNotes,
    });
    setAssetModalOpen(false);
    onNotify(
      editingAsset
        ? 'Ativo atualizado (sincronizado em todo o app).'
        : quantity === 0
          ? 'Ativo adicionado em Observando.'
          : 'Ativo adicionado à carteira.',
    );
  }

  async function handleSaveDividend(e: React.FormEvent) {
    e.preventDefault();
    const amountCents = parseMoneyInputToCents(divAmount);
    if (!divAssetName.trim() || amountCents <= 0) {
      onNotify('Informe o ativo e o valor recebido.');
      return;
    }
    await saveDividend({
      assetName: divAssetName,
      date: divDate,
      amountCents,
      notes: divNotes,
    });
    setDivModalOpen(false);
    setDivAssetName('');
    setDivAmount('');
    setDivNotes('');
    onNotify('Dividendo registrado.');
  }

  async function handleFetchOnlineRate() {
    if (!selectedCurrency) return;
    setFetchingRate(true);
    try {
      const live = await fetchExchangeRateToBRL(selectedCurrency.code);
      await updateCurrencyRate(selectedCurrency.code, live.rateMicros, live.rateDate, 'api');
      onNotify(`Cotação atualizada (${live.provider}): ${formatRate(live.rateMicros)}`);
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'Offline — mantendo a última cotação salva.',
      );
    } finally {
      setFetchingRate(false);
    }
  }

  async function handleSaveManualRate(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCurrency) return;
    const micros = parseRateInputToMicros(manualRateInput);
    if (micros <= 0) {
      onNotify('Informe uma cotação válida (ex.: 6,15).');
      return;
    }
    await updateCurrencyRate(selectedCurrency.code, micros, manualRateDate, 'manual');
    setRateModalOpen(false);
    onNotify('Cotação manual salva.');
  }

  async function handleAddCurrency(e: React.FormEvent) {
    e.preventDefault();
    const code = newCurrCode.trim().toUpperCase();
    if (code.length < 3 || !newCurrName.trim()) {
      onNotify('Informe código (ex.: USD) e nome da moeda.');
      return;
    }
    await saveCurrencyConfig({
      code,
      name: newCurrName,
      symbol: newCurrSymbol.trim() || code,
      currentRateMicros: 0,
      rateDate: null,
      rateSource: 'manual',
    });
    setSelectedCode(code);
    setAddCurrencyOpen(false);
    setNewCurrCode('');
    setNewCurrName('');
    onNotify(`Moeda ${code} adicionada.`);
  }

  async function handleSavePurchase(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCurrency) return;
    const foreignCents = parseMoneyInputToCents(purchForeign);
    const rateMicros = parseRateInputToMicros(purchRate);
    if (foreignCents <= 0 || rateMicros <= 0) {
      onNotify('Informe a quantidade e a cotação paga.');
      return;
    }
    await saveCurrencyPurchase({
      currencyCode: selectedCurrency.code,
      date: purchDate,
      foreignCents,
      rateMicros,
      iofCents: parseMoneyInputToCents(purchIof),
      spreadCents: parseMoneyInputToCents(purchSpread),
      storageLocation: purchLocation || 'Não informado',
      notes: purchNotes,
    });
    setPurchaseModalOpen(false);
    setPurchForeign('');
    setPurchRate('');
    setPurchIof('');
    setPurchSpread('');
    setPurchNotes('');
    onNotify('Compra de moeda registrada.');
  }

  async function handleSaveGoal(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCurrency) return;
    const targetForeignCents = parseMoneyInputToCents(goalAmount);
    if (!goalName.trim() || targetForeignCents <= 0 || !goalDate) {
      onNotify('Preencha nome, valor e data desejada da meta.');
      return;
    }
    await saveTravelGoal({
      currencyCode: selectedCurrency.code,
      name: goalName,
      targetForeignCents,
      targetDate: goalDate,
    });
    setGoalModalOpen(false);
    setGoalName('');
    setGoalAmount('');
    setGoalDate('');
    onNotify('Meta de viagem salva.');
  }

  async function handleSubmitProfile(e: React.FormEvent) {
    e.preventDefault();
    const scoreList = INVESTOR_PROFILE_QUESTIONS.map((q) => answers[q.id]);
    if (scoreList.some((v) => v === undefined)) {
      onNotify('Responda todas as 5 perguntas.');
      return;
    }
    const result = evaluateInvestorProfile(scoreList);
    await saveInvestorProfileResult(result, answers);
    onNotify('Perfil orientativo salvo (incluído no backup).');
  }

  async function handleClearProfile() {
    if (
      !window.confirm(
        'Deseja limpar todas as respostas e o resultado do questionário de perfil?',
      )
    ) {
      return;
    }
    await clearInvestorProfile();
    setAnswers({});
    onNotify('Questionário de perfil limpo.');
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <header className="page-header">
        <div>
          <span className="card-label">Estratégia pessoal, dividendos e moedas</span>
          <h1>Investimentos</h1>
        </div>
        <div style={{ textAlign: 'right' }}>
          <span className="card-label">
            Total na carteira {settings.includeTravelInStrategy ? '(c/ moedas)' : '(s/ moedas)'}
          </span>
          <div className="metric-value font-mono-num">{formatBRL(portfolioComparison.totalCents)}</div>
        </div>
      </header>

      <div className="subtabs" role="tablist">
        <button
          type="button"
          className={`subtab-btn ${subTab === 'strategy' ? 'active' : ''}`}
          onClick={() => setSubTab('strategy')}
        >
          Carteira & Estratégia
        </button>
        <button
          type="button"
          className={`subtab-btn ${subTab === 'dividends' ? 'active' : ''}`}
          onClick={() => setSubTab('dividends')}
        >
          Dividendos
        </button>
        <button
          type="button"
          className={`subtab-btn ${subTab === 'currencies' ? 'active' : ''}`}
          onClick={() => setSubTab('currencies')}
        >
          Moedas
        </button>
        <button
          type="button"
          className={`subtab-btn ${subTab === 'profile' ? 'active' : ''}`}
          onClick={() => setSubTab('profile')}
        >
          Perfil
        </button>
      </div>

      {/* ================= CARTEIRA & ESTRATÉGIA ================= */}
      {subTab === 'strategy' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {totalPendingDuplicates > 0 && (
            <section
              className="alert alert-warning"
              style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}
              role="alert"
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertTriangle size={18} style={{ flexShrink: 0 }} />
                <span>
                  Encontramos <strong>{totalPendingDuplicates}</strong> possível(is) ativo(s) duplicado(s) antes de unir no cadastro único.
                </span>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={openDuplicatesModal}
              >
                Revisar duplicados
              </button>
            </section>
          )}

          {/* Definição das 3 faixas 100% pelo usuário (sem presets) */}
          <section className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <div>
                <h2 className="card-title">Sua estratégia em 3 faixas</h2>
                <span className="card-label">
                  Defina você mesmo os percentuais de 0% a 100% (a soma precisa fechar 100%).
                </span>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!strategyValidation.isValid}
                  onClick={handleSaveStrategy}
                >
                  <CheckCircle2 size={15} />
                  <span>Salvar estratégia</span>
                </button>
                <HelpCardButton topicId="estrategia_faixas" label="Ajuda sobre a estratégia em 3 faixas" />
              </div>
            </div>

            <div className="grid-3">
              {BUCKET_ORDER.map((key) => {
                const bucket = draftBuckets.find((b) => b.key === key)!;
                const color = bucketColor(key);
                return (
                  <div
                    key={key}
                    className="card card-compact"
                    style={{
                      background: 'var(--surface-2)',
                      boxShadow: 'none',
                      borderTop: `3px solid ${color}`,
                    }}
                  >
                    <div className="form-stack" style={{ gap: 8 }}>
                      <div className="field">
                        <label>Nome da faixa</label>
                        <input
                          className="input"
                          value={bucket.name}
                          onChange={(e) => updateBucketField(key, 'name', e.target.value)}
                          onBlur={handleSaveBucketMetaBlur}
                        />
                      </div>
                      <div className="field">
                        <label>Alvo (%)</label>
                        <input
                          className="input input-money"
                          inputMode="decimal"
                          placeholder="0 a 100"
                          value={draftPercentInputs[key]}
                          onChange={(e) => updateBucketPercent(key, e.target.value)}
                          aria-label={`Percentual alvo ${bucket.name}`}
                        />
                      </div>
                      <div className="field">
                        <label>Descrição (opcional)</label>
                        <input
                          className="input"
                          placeholder="Ex.: liquidez, longo prazo..."
                          value={bucket.description}
                          onChange={(e) => updateBucketField(key, 'description', e.target.value)}
                          onBlur={handleSaveBucketMetaBlur}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div
              className={`alert mt-2 ${
                strategyValidation.isValid
                  ? 'alert-success'
                  : strategyValidation.hasOutOfRange || strategyValidation.remainingTo100 < 0
                    ? 'alert-danger'
                    : 'alert-warning'
              }`}
              role="status"
            >
              {strategyValidation.isValid ? <CheckCircle2 size={17} /> : <Info size={17} />}
              <span>
                <strong>Soma atual: {formatPercent(strategyValidation.sum, strategyValidation.sum % 1 === 0 ? 0 : 1)}</strong>{' '}
                — {strategyValidation.statusText}
              </span>
            </div>
          </section>

          {/* Reserva de Emergência (FORA da estratégia e sem somar em dobro com outras caixinhas) */}
          <section className="card" aria-label="Reserva de Emergência">
            <div className="card-header" style={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
              <div>
                <h2 className="card-title">Reserva de Emergência</h2>
                <span className="card-label">
                  <HelpTerm topicId="reserva_fora_estrategia">
                    Fora das porcentagens da estratégia
                  </HelpTerm>
                </span>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={openEmergencyModal}
                >
                  {emergencySummary.needsExpensesSetup ? 'Informar gastos' : 'Editar'}
                </button>
                <HelpCardButton
                  topicId="reserva_emergencia"
                  label="Ajuda sobre a Reserva de Emergência"
                />
              </div>
            </div>

            {emergencySummary.needsExpensesSetup ? (
              <div className="card card-compact form-stack" style={{ background: 'var(--surface-2)', boxShadow: 'none', gap: 10 }}>
                <div className="text-sm">
                  Para calcular sua <HelpTerm topicId="reserva_meta">meta</HelpTerm>, cadastre suas despesas fixas em{' '}
                  <strong>Lançamentos → Fixas</strong> ou informe seus{' '}
                  <HelpTerm topicId="reserva_gastos_essenciais">gastos essenciais</HelpTerm> mensais aqui.
                </div>
                {emergencyFund.currentAmountCents > 0 && (
                  <div className="text-xs text-muted">
                    <HelpTerm topicId="reserva_guardado">Guardado atualmente</HelpTerm>:{' '}
                    <strong className="font-mono-num">
                      {formatCurrency(emergencyFund.currentAmountCents, emergencySummary.symbol)}
                    </strong>
                    {emergencySummary.isForeign && !emergencySummary.missingRate
                      ? ` (≈ ${formatBRL(emergencySummary.currentBrlCents)})`
                      : ''}
                  </div>
                )}
                <div className="row-wrap" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={openEmergencyModal}
                  >
                    Informar gastos essenciais
                  </button>
                </div>
              </div>
            ) : (
              <div className="form-stack" style={{ gap: 12 }}>
                {/* Topo em destaque: META, GUARDADO, FALTA */}
                <div className="grid-3">
                  <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                    <span className="card-label">
                      <HelpTerm topicId="reserva_meta">META</HelpTerm>
                    </span>
                    <div className="metric-value font-mono-num" style={{ marginTop: 4 }}>
                      {formatBRL(emergencySummary.targetBrlCents)}
                    </div>
                    {emergencySummary.isForeign && !emergencySummary.missingRate && (
                      <div className="text-xs text-muted mt-1">
                        ≈ {formatCurrency(emergencySummary.targetNativeCents, emergencySummary.symbol)}
                      </div>
                    )}
                  </div>

                  <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                    <span className="card-label">
                      <HelpTerm topicId="reserva_guardado">GUARDADO</HelpTerm>
                    </span>
                    <div className="metric-value font-mono-num text-positive" style={{ marginTop: 4 }}>
                      {formatCurrency(emergencyFund.currentAmountCents, emergencySummary.symbol)}
                    </div>
                    {emergencySummary.isForeign && (
                      <div className="text-xs text-muted mt-1">
                        {emergencySummary.missingRate
                          ? 'Sem cotação salva em Moedas'
                          : `≈ ${formatBRL(emergencySummary.currentBrlCents)}${
                              emergencySummary.rateDate
                                ? ` (cot. ${formatDateBR(emergencySummary.rateDate)})`
                                : ''
                            }`}
                      </div>
                    )}
                  </div>

                  <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                    <span className="card-label">
                      <HelpTerm topicId="reserva_falta">FALTA</HelpTerm>
                    </span>
                    <div className="metric-value font-mono-num" style={{ marginTop: 4 }}>
                      {formatCurrency(emergencySummary.remainingNativeCents, emergencySummary.symbol)}
                    </div>
                    {emergencySummary.isForeign && !emergencySummary.missingRate && (
                      <div className="text-xs text-muted mt-1">
                        ≈ {formatBRL(emergencySummary.remainingBrlCents)}
                      </div>
                    )}
                  </div>
                </div>

                {/* Barra de progresso */}
                <GradientProgressBar
                  percent={emergencySummary.progressPercent}
                  metaLeftLabel="Progresso"
                  metaLeftValue={`${emergencySummary.progressPercent}%`}
                  metaCenterLabel="Meses da meta"
                  metaCenterValue={`${emergencySummary.targetMonths} meses`}
                  metaRightLabel="Guardado"
                  metaRightValue={formatBRL(emergencySummary.currentBrlCents)}
                />

                {/* Conta em 1 linha */}
                <div className="text-sm text-muted">
                  <HelpTerm topicId="reserva_gastos_essenciais">
                    <strong className="font-mono-num">
                      {formatBRL(emergencySummary.essentialMonthlyBrlCents)}
                    </strong>
                  </HelpTerm>{' '}
                  ×{' '}
                  <HelpTerm topicId="reserva_meses">
                    <strong>{emergencySummary.targetMonths}</strong>
                  </HelpTerm>{' '}
                  ={' '}
                  <strong className="font-mono-num text-positive">
                    {formatBRL(emergencySummary.targetBrlCents)}
                  </strong>{' '}
                  <span className="text-xs">
                    (
                    {emergencyFund.essentialExpenseSource === 'manual'
                      ? 'valor manual'
                      : emergencyFund.essentialExpenseSource === 'categories'
                        ? 'categorias essenciais'
                        : (
                          <HelpTerm topicId="reserva_fixas_extras">
                            {`fixas ${formatBRL(emergencySummary.essentialsBreakdown.fixedTotalCents)} + extras ${formatBRL(emergencySummary.essentialsBreakdown.extraTotalCents)}`}
                          </HelpTerm>
                        )}
                    )
                  </span>
                </div>

                {/* Campo simples: quanto vou guardar por mês -> prazo */}
                <div className="card card-compact form-stack" style={{ background: 'var(--surface-2)', boxShadow: 'none', gap: 8 }}>
                  <div className="field-row" style={{ alignItems: 'flex-end' }}>
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label htmlFor="ef-card-monthly-save">Quanto vou guardar por mês (R$)</label>
                      <input
                        id="ef-card-monthly-save"
                        className="input input-money"
                        inputMode="decimal"
                        placeholder="Ex.: 1500,00"
                        value={efMonthlySaveInput}
                        onChange={(e) => setEfMonthlySaveInput(e.target.value)}
                        onBlur={(e) => void persistMonthlySave(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void persistMonthlySave(efMonthlySaveInput);
                            (e.target as HTMLInputElement).blur();
                          }
                        }}
                      />
                    </div>
                    <div className="field" style={{ marginBottom: 0 }}>
                      <span className="card-label">
                        <HelpTerm topicId="reserva_prazo">Prazo</HelpTerm>
                      </span>
                      <div className="metric-value-sm font-mono-num" style={{ marginTop: 4 }}>
                        {efCardPlannedPreview.months === 0
                          ? 'Meta atingida!'
                          : efCardPlannedPreview.months !== null
                            ? `${efCardPlannedPreview.months} ${efCardPlannedPreview.months === 1 ? 'mês' : 'meses'}`
                            : '—'}
                      </div>
                      <div className="text-xs text-muted">
                        {efCardPlannedPreview.months !== null && efCardPlannedPreview.months > 0
                          ? `Previsão: ${formatMonthLabel(addMonths(getYearMonth(getTodayIso()), efCardPlannedPreview.months))}`
                          : efCardPlannedPreview.months === 0
                            ? '100% concluída'
                            : 'Informe um valor por mês'}
                      </div>
                    </div>
                  </div>

                  {emergencySummary.suggestedMonthlyContributionBrlCents !== null &&
                    emergencySummary.suggestedMonthlyContributionBrlCents > 0 && (
                      <div className="row-wrap" style={{ gap: 8 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => void handleUseSalarySuggestionOnCard()}
                        >
                          Usar sugestão pelo salário (
                          {formatBRL(emergencySummary.suggestedMonthlyContributionBrlCents)}/mês)
                        </button>
                      </div>
                    )}
                </div>

                {/* Avançado (recolhido por padrão) */}
                <div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-expanded={efShowAdvancedCard}
                    onClick={() => setEfShowAdvancedCard((v) => !v)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  >
                    {efShowAdvancedCard ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    Avançado
                  </button>

                  {efShowAdvancedCard && (
                    <div className="form-stack mt-2" style={{ gap: 10 }}>
                      <div className="alert alert-lilac" style={{ fontSize: 12 }}>
                        <span>
                          <HelpTerm topicId="reserva_cvm">{CVM_EMERGENCY_NOTE}</HelpTerm>
                        </span>
                      </div>

                      <div className="grid-4">
                        <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                          <span className="card-label">
                            <HelpTerm topicId="reserva_meses">Meses cobertos</HelpTerm>
                          </span>
                          <div className="metric-value-sm font-mono-num text-positive" style={{ marginTop: 4 }}>
                            {emergencySummary.monthsCovered !== null
                              ? `${String(emergencySummary.monthsCovered).replace('.', ',')} meses`
                              : '—'}
                          </div>
                        </div>

                        <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                          <span className="card-label">Onde está guardada</span>
                          <div className="metric-value-sm" style={{ marginTop: 4 }}>
                            {emergencyFund.storageLocation || 'Não informado'}
                          </div>
                        </div>

                        <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                          <span className="card-label">
                            <HelpTerm topicId="reserva_rendimento">Rendimento estimado</HelpTerm>
                          </span>
                          <div className="metric-value-sm font-mono-num" style={{ marginTop: 4 }}>
                            {formatCurrency(emergencySummary.estimatedMonthlyYieldNativeCents, emergencySummary.symbol)}/mês
                          </div>
                          <div className="text-xs text-muted mt-1">
                            {emergencyFund.yieldMode === 'cdi'
                              ? `${String(emergencyFund.yieldRatePercent).replace('.', ',')}% do CDI`
                              : `${String(emergencyFund.yieldRatePercent).replace('.', ',')}% a.a.`}
                          </div>
                        </div>

                        <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                          <span className="card-label">Prazo desejado</span>
                          <div className="metric-value-sm" style={{ marginTop: 4 }}>
                            {emergencyFund.targetDate ? formatDateBR(emergencyFund.targetDate) : 'Sem prazo'}
                          </div>
                          {emergencySummary.monthlyNeededNativeCents !== null &&
                            emergencySummary.monthsToGoal !== null && (
                              <div className="text-xs text-muted mt-1">
                                ~{formatCurrency(emergencySummary.monthlyNeededNativeCents, emergencySummary.symbol)}/mês
                              </div>
                            )}
                        </div>
                      </div>

                      {emergencySummary.salaryBase.effectiveMonthlySalaryCents > 0 && (
                        <div className="card card-compact form-stack" style={{ background: 'var(--surface-2)', boxShadow: 'none', gap: 6 }}>
                          <span className="card-label">
                            <HelpTerm topicId="reserva_sugestao_salario">
                              Referência opcional pelo salário
                            </HelpTerm>
                          </span>
                          <div className="text-xs">
                            Salário base:{' '}
                            <strong className="font-mono-num">
                              {formatBRL(emergencySummary.salaryBase.effectiveMonthlySalaryCents)}/mês
                            </strong>{' '}
                            · Sobra mensal:{' '}
                            <strong
                              className={`font-mono-num ${
                                (emergencySummary.monthlySurplusBrlCents ?? 0) > 0
                                  ? 'text-positive'
                                  : 'text-danger'
                              }`}
                            >
                              {emergencySummary.monthlySurplusBrlCents !== null
                                ? formatBRL(emergencySummary.monthlySurplusBrlCents)
                                : '—'}
                            </strong>{' '}
                            · Sugestão ({emergencySummary.suggestedSurplusPercent}% da sobra):{' '}
                            <strong className="font-mono-num">
                              {emergencySummary.suggestedMonthlyContributionBrlCents !== null
                                ? `${formatBRL(emergencySummary.suggestedMonthlyContributionBrlCents)}/mês`
                                : '—'}
                            </strong>
                          </div>
                          {emergencySummary.salaryBase.specialItems.length > 0 && (
                            <div className="text-xs text-muted">
                              {emergencySummary.salaryBase.specialItems.length} lançamento(s) de 13º/férias excluídos da média.
                            </div>
                          )}
                        </div>
                      )}

                      <div className="text-xs text-muted">
                        O rendimento ({formatPercent(emergencySummary.effectiveAnnualYieldPercent)} a.a.) é apenas estimativa; o valor guardado é atualizado manualmente por você. O salário <strong>não</strong> entra no cálculo da meta. Esta reserva fica <strong>fora das porcentagens da estratégia</strong> e <strong>não é somada às outras caixinhas do Início</strong>.
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Gráfico Estratégia vs. Carteira Real */}
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Estratégia vs. Carteira Real</h2>
                <span className="card-label">
                  Recalculado automaticamente a cada alteração • linha branca indica o % alvo
                </span>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                {settings.includeTravelInStrategy && (
                  <span className="badge badge-lilac">
                    Inclui moedas ({formatBRL(totalTravelValueBrlCents)})
                  </span>
                )}
                <HelpCardButton topicId="estrategia_vs_real" label="Ajuda sobre Estratégia vs. Carteira Real" />
              </div>
            </div>

            {!portfolioComparison.isStrategyValid ? (
              <div className="alert alert-warning">
                <Info size={16} />
                <span>
                  Preencha as 3 faixas acima somando 100% para comparar o real com a sua estratégia.
                </span>
              </div>
            ) : (
              <div className="form-stack">
                {portfolioComparison.rows.map((row) => (
                  <div
                    key={row.key}
                    className="card card-compact"
                    style={{ background: 'var(--surface-2)', boxShadow: 'none' }}
                  >
                    <div className="row-between">
                      <div>
                        <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="legend-dot" style={{ backgroundColor: bucketColor(row.key) }} />
                          {row.name}
                        </strong>
                        {row.description && (
                          <div className="text-xs text-muted">{row.description}</div>
                        )}
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <strong className="font-mono-num">{formatBRL(row.currentCents)}</strong>
                        <div className="text-xs text-muted font-mono-num">
                          Atual: <strong>{formatPercent(row.currentPercent)}</strong> • Alvo:{' '}
                          <strong>{formatPercent(row.targetPercent, 0)}</strong>
                        </div>
                      </div>
                    </div>

                    <div className="compare-track mt-2">
                      <div
                        className="compare-fill"
                        style={{
                          width: `${Math.min(100, row.currentPercent)}%`,
                          backgroundColor: bucketColor(row.key),
                        }}
                      />
                      <div
                        className="compare-target-pin"
                        style={{ left: `${Math.min(100, Math.max(0, row.targetPercent))}%` }}
                        title={`Alvo: ${row.targetPercent}%`}
                      />
                    </div>

                    <div className="row-between text-xs mt-1">
                      <span className="text-muted">
                        Meta em R$: {formatBRL(row.targetCents)}
                      </span>
                      <span
                        className={`font-mono-num ${
                          row.diffCents > 0
                            ? 'text-warning'
                            : row.diffCents < 0
                              ? 'text-positive'
                              : 'text-muted'
                        }`}
                      >
                        {row.diffCents === 0
                          ? 'Alinhada'
                          : row.diffCents > 0
                            ? `Acima em +${formatBRL(row.diffCents)}`
                            : `Faltam ${formatBRL(Math.abs(row.diffCents))}`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Simulador de Aporte (Alocação por faixa + Assistente de Ações) */}
          <section className="card" id="simulador-aporte">
            <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <h2 className="card-title">Simulador de Aporte</h2>
                <HelpCardButton topicId="simulador_aporte" label="Ajuda sobre o Simulador de Aporte" />
              </div>
              <div className="subtabs" role="tablist" aria-label="Seções do Simulador de Aporte">
                <button
                  type="button"
                  role="tab"
                  aria-selected={simSectionTab === 'allocation'}
                  className={`subtab-btn ${simSectionTab === 'allocation' ? 'active' : ''}`}
                  onClick={() => setSimSectionTab('allocation')}
                >
                  Alocação por faixa
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={simSectionTab === 'stocks'}
                  className={`subtab-btn ${simSectionTab === 'stocks' ? 'active' : ''}`}
                  onClick={() => setSimSectionTab('stocks')}
                >
                  Assistente de Ações
                </button>
              </div>
            </div>

            {simSectionTab === 'stocks' ? (
              <StockAssistantPanel
                assets={assets}
                buckets={draftBuckets}
                config={settings.stockAssistant}
                brapiToken={settings.brapiToken}
                pendingDuplicatesCount={totalPendingDuplicates}
                onOpenDuplicates={openDuplicatesModal}
                suggestedBudgetCents={(() => {
                  const activeSimRows =
                    simMode === 'manual'
                      ? manualSimulation.rows
                      : simMode === 'hybrid' && hybridProjection.steps.length > 0
                        ? hybridProjection.steps[0].rows
                        : autoSimulation.rows;
                  const riskRow = activeSimRows.find((r) => r.key === 'risk');
                  return riskRow && riskRow.suggestedCents > 0
                    ? riskRow.suggestedCents
                    : contributionCents;
                })()}
                onChangeMeta={async (meta) => {
                  const current = settings.stockAssistant ?? createDefaultStockAssistantConfig();
                  await updateSettings({
                    stockAssistant: {
                      ...current,
                      defaultMinYieldPercent: meta.defaultMinYieldPercent,
                      weights: meta.weights,
                    },
                  });
                }}
                onNotify={onNotify}
              />
            ) : !portfolioComparison.isStrategyValid ? (
              <div className="empty-state">
                Defina uma estratégia válida (soma = 100%) para simular aportes.
              </div>
            ) : (() => {
              const activeRows =
                simMode === 'manual'
                  ? [...manualSimulation.rows].sort(
                      (a, b) =>
                        contribPriorityOrder.indexOf(a.key) - contribPriorityOrder.indexOf(b.key),
                    )
                  : simMode === 'hybrid' && hybridProjection.steps.length > 0
                    ? hybridProjection.steps[0].rows
                    : autoSimulation.rows;

              const totalBefore = activeRows.reduce((s, r) => s + r.currentCents, 0);
              const totalContrib = activeRows.reduce((s, r) => s + r.suggestedCents, 0);
              const totalAfter = activeRows.reduce((s, r) => s + r.afterCents, 0);
              const maxBarPercent = Math.max(
                100,
                ...activeRows.map((r) => Math.max(r.currentPercent, r.afterPercent, r.targetPercent)),
              );

              return (
                <div className="form-stack">
                  {/* Controles compactos no topo */}
                  <div className="sim-controls-bar">
                    <div className="field">
                      <label htmlFor="sim-contribution-input">Aporte mensal (R$)</label>
                      <input
                        id="sim-contribution-input"
                        className="input input-money"
                        inputMode="decimal"
                        placeholder="Ex.: 2000,00"
                        value={contributionInput}
                        onChange={(e) => setContributionInput(e.target.value)}
                        onBlur={() => persistSimulatorConfig()}
                      />
                    </div>
                    <div className="field">
                      <label>Modo</label>
                      <div className="subtabs" role="tablist" aria-label="Modo do simulador">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={simMode === 'automatic'}
                          className={`subtab-btn ${simMode === 'automatic' ? 'active' : ''}`}
                          onClick={() => {
                            setSimMode('automatic');
                            persistSimulatorConfig({ mode: 'automatic' });
                          }}
                        >
                          Automático
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={simMode === 'manual'}
                          className={`subtab-btn ${simMode === 'manual' ? 'active' : ''}`}
                          onClick={() => {
                            setSimMode('manual');
                            persistSimulatorConfig({ mode: 'manual' });
                          }}
                        >
                          Manual
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={simMode === 'hybrid'}
                          className={`subtab-btn ${simMode === 'hybrid' ? 'active' : ''}`}
                          onClick={() => {
                            setSimMode('hybrid');
                            persistSimulatorConfig({ mode: 'hybrid' });
                          }}
                        >
                          Híbrido
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Parâmetros do modo Manual: meta em R$ + prioridade */}
                  {simMode === 'manual' && (
                    <div
                      className="card card-compact form-stack"
                      style={{ background: 'var(--surface-2)', boxShadow: 'none', gap: 6 }}
                    >
                      <span className="text-xs text-muted">
                        Defina a meta em R$ de cada faixa e ordene a prioridade (1º recebe primeiro):
                      </span>
                      {contribPriorityOrder.map((key, idx) => {
                        const bucketRow = portfolioComparison.rows.find((r) => r.key === key);
                        if (!bucketRow) return null;
                        return (
                          <div
                            key={key}
                            className="row-between"
                            style={{ gap: 8, flexWrap: 'wrap', padding: '4px 0' }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 150 }}>
                              <span className="badge badge-lilac">{idx + 1}º</span>
                              <span
                                className="legend-dot"
                                style={{ backgroundColor: bucketRow.color }}
                              />
                              <span style={{ fontSize: 13, fontWeight: 600 }}>{bucketRow.name}</span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <input
                                className="input input-money"
                                style={{ width: 130, padding: '6px 10px', fontSize: 12 }}
                                inputMode="decimal"
                                aria-label={`Meta em R$ para ${bucketRow.name}`}
                                placeholder="Meta R$"
                                value={manualTargetInputs[key]}
                                onChange={(e) =>
                                  setManualTargetInputs((prev) => ({
                                    ...prev,
                                    [key]: e.target.value,
                                  }))
                                }
                                onBlur={() => persistSimulatorConfig()}
                              />
                              <button
                                type="button"
                                className="btn btn-sm"
                                aria-label={`Subir prioridade de ${bucketRow.name}`}
                                disabled={idx === 0}
                                onClick={() => movePriorityBucket(idx, -1)}
                              >
                                <ArrowUp size={13} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                aria-label={`Descer prioridade de ${bucketRow.name}`}
                                disabled={idx === contribPriorityOrder.length - 1}
                                onClick={() => movePriorityBucket(idx, 1)}
                              >
                                <ArrowDown size={13} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Parâmetros do modo Híbrido */}
                  {simMode === 'hybrid' && (
                    <div
                      className="card card-compact form-stack"
                      style={{ background: 'var(--surface-2)', boxShadow: 'none', gap: 8 }}
                    >
                      <div className="grid-4" style={{ gap: 8 }}>
                        <div className="field">
                          <label htmlFor="hybrid-focus">Concentrar em</label>
                          <select
                            id="hybrid-focus"
                            className="select"
                            value={hybridFocusBucket}
                            onChange={(e) => {
                              const next = e.target.value as BucketKey;
                              setHybridFocusBucket(next);
                              persistSimulatorConfig({ hybridFocusBucket: next });
                            }}
                          >
                            {portfolioComparison.rows.map((r) => (
                              <option key={r.key} value={r.key}>
                                {r.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="field">
                          <label htmlFor="hybrid-months">Por quantos meses</label>
                          <input
                            id="hybrid-months"
                            className="input input-money"
                            type="number"
                            min={1}
                            max={24}
                            value={hybridMonthsInput}
                            onChange={(e) => setHybridMonthsInput(e.target.value)}
                            onBlur={() => persistSimulatorConfig()}
                          />
                        </div>

                        <div className="field">
                          <label htmlFor="hybrid-limit-type">Limite da faixa</label>
                          <select
                            id="hybrid-limit-type"
                            className="select"
                            value={hybridLimitType}
                            onChange={(e) => {
                              const next = e.target.value as HybridLimitType;
                              setHybridLimitType(next);
                              persistSimulatorConfig({ hybridLimitType: next });
                            }}
                          >
                            <option value="percent">% máx. da carteira</option>
                            <option value="amount">Valor máx. (R$)</option>
                          </select>
                        </div>

                        <div className="field">
                          <label htmlFor="hybrid-limit-val">
                            {hybridLimitType === 'percent' ? 'Limite (%)' : 'Limite (R$)'}
                          </label>
                          {hybridLimitType === 'percent' ? (
                            <input
                              id="hybrid-limit-val"
                              className="input input-money"
                              inputMode="decimal"
                              placeholder="Ex.: 35"
                              value={hybridLimitPercentInput}
                              onChange={(e) => setHybridLimitPercentInput(e.target.value)}
                              onBlur={() => persistSimulatorConfig()}
                            />
                          ) : (
                            <input
                              id="hybrid-limit-val"
                              className="input input-money"
                              inputMode="decimal"
                              placeholder="Ex.: 5000,00"
                              value={hybridLimitCentsInput}
                              onChange={(e) => setHybridLimitCentsInput(e.target.value)}
                              onBlur={() => persistSimulatorConfig()}
                            />
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Avisos e mensagens */}
                  {simMode === 'automatic' &&
                    autoSimulation.zeroTargetNotices.map((notice) => (
                      <div key={notice.key} className="alert alert-warning">
                        <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                        <span>{notice.message}</span>
                      </div>
                    ))}

                  {simMode === 'automatic' && autoSimulation.alignmentMessage && (
                    <div
                      className={`alert ${
                        autoSimulation.insufficientToAlign ? 'alert-lilac' : 'alert-success'
                      }`}
                    >
                      <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                      <span>
                        {autoSimulation.alignmentMessage}
                        {autoSimulation.insufficientToAlign &&
                        autoSimulation.minContributionToAlignCents !== null &&
                        autoSimulation.contributionCents > 0 ? (
                          <>
                            {' '}
                            Aporte aproximado para alinhar:{' '}
                            <strong className="font-mono-num">
                              {formatBRL(autoSimulation.minContributionToAlignCents)}
                            </strong>
                            .
                          </>
                        ) : null}
                      </span>
                    </div>
                  )}

                  {simMode === 'manual' && manualSimulation.message && (
                    <div className={`alert ${manualSimulation.overflowCents > 0 ? 'alert-success' : 'alert-lilac'}`}>
                      <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                      <span>
                        {manualSimulation.message}
                        {manualSimulation.overflowCents > 0 && (
                          <>
                            {' '}
                            Excedente:{' '}
                            <strong className="font-mono-num">
                              {formatBRL(manualSimulation.overflowCents)}
                            </strong>
                            .
                          </>
                        )}
                      </span>
                    </div>
                  )}

                  {simMode === 'hybrid' && hybridProjection.summaryMessage && (
                    <div className="alert alert-lilac">
                      <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                      <span>
                        {hybridProjection.summaryMessage}{' '}
                        {hybridProjection.steps.length > 0 && (
                          <>
                            A tabela abaixo mostra o <strong>Mês 1 ({hybridProjection.steps[0].phaseLabel})</strong>.
                          </>
                        )}
                      </span>
                    </div>
                  )}

                  {/* Tabela compacta: Faixa | Antes | Aporte | Depois | Alvo */}
                  <div className="sim-table-wrap">
                    <table className="sim-table">
                      <thead>
                        <tr>
                          <th>Faixa</th>
                          <th>Antes</th>
                          <th>Aporte</th>
                          <th>Depois</th>
                          <th>Alvo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeRows.map((row) => {
                          const priorityIdx = contribPriorityOrder.indexOf(row.key);
                          const manualRow =
                            simMode === 'manual'
                              ? manualSimulation.rows.find((m) => m.key === row.key)
                              : undefined;
                          const roundedDelta = Math.round(row.percentDelta * 10) / 10;
                          const deltaText =
                            roundedDelta > 0
                              ? `+${String(roundedDelta.toFixed(1)).replace('.', ',')} p.p.`
                              : roundedDelta < 0
                                ? `${String(roundedDelta.toFixed(1)).replace('.', ',')} p.p.`
                                : '0,0 p.p.';
                          return (
                            <tr key={row.key}>
                              <td>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                  {simMode === 'manual' && priorityIdx >= 0 && (
                                    <span className="badge badge-lilac">{priorityIdx + 1}º</span>
                                  )}
                                  <span
                                    className="legend-dot"
                                    style={{ backgroundColor: row.color }}
                                  />
                                  <strong>{row.name}</strong>
                                </span>
                              </td>
                              <td>
                                {formatBRL(row.currentCents)}{' '}
                                <span className="text-muted">({formatPercent(row.currentPercent)})</span>
                              </td>
                              <td className={row.suggestedCents > 0 ? 'text-positive' : 'text-muted'}>
                                <strong>{formatBRL(row.suggestedCents)}</strong>
                              </td>
                              <td>
                                <strong>{formatBRL(row.afterCents)}</strong>{' '}
                                <span className="text-muted">({formatPercent(row.afterPercent)})</span>
                                {totalContrib > 0 && (
                                  <div
                                    className={`text-xs ${
                                      roundedDelta > 0
                                        ? 'text-positive'
                                        : roundedDelta < 0
                                          ? 'text-warning'
                                          : 'text-muted'
                                    }`}
                                  >
                                    {deltaText}
                                  </div>
                                )}
                              </td>
                              <td>
                                {simMode === 'manual' && manualRow && manualRow.manualTargetCents > 0 ? (
                                  <>
                                    <strong>{formatBRL(manualRow.manualTargetCents)}</strong>
                                    <div className="text-xs text-muted">
                                      ({formatPercent(row.targetPercent, 0)})
                                    </div>
                                  </>
                                ) : (
                                  <span>{formatPercent(row.targetPercent, 0)}</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td>Total</td>
                          <td>{formatBRL(totalBefore)}</td>
                          <td className={totalContrib > 0 ? 'text-positive' : ''}>
                            {formatBRL(totalContrib)}
                          </td>
                          <td>{formatBRL(totalAfter)}</td>
                          <td>100%</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  {/* Barras comparativas */}
                  <div className="sim-bars" aria-label="Barras comparativas do simulador">
                    {activeRows.map((row) => {
                      const beforeW = Math.min(100, (row.currentPercent / maxBarPercent) * 100);
                      const afterW = Math.min(100, (row.afterPercent / maxBarPercent) * 100);
                      const targetLeft = Math.min(100, (row.targetPercent / maxBarPercent) * 100);
                      return (
                        <div key={row.key} className="sim-bar-row">
                          <div className="sim-bar-head">
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              <span
                                className="legend-dot"
                                style={{ backgroundColor: row.color }}
                              />
                              <strong>{row.name}</strong>
                            </span>
                            <span className="text-xs text-muted">
                              {formatPercent(row.currentPercent)} →{' '}
                              <strong style={{ color: 'var(--text)' }}>
                                {formatPercent(row.afterPercent)}
                              </strong>{' '}
                              (alvo {formatPercent(row.targetPercent, 0)})
                            </span>
                          </div>
                          <div className="sim-bar-track">
                            <div
                              className="sim-bar-after"
                              style={{ width: `${afterW}%`, backgroundColor: row.color }}
                            />
                            <div className="sim-bar-before" style={{ width: `${beforeW}%` }} />
                            <div
                              className="sim-bar-target-line"
                              style={{ left: `${targetLeft}%` }}
                              title={`Alvo: ${formatPercent(row.targetPercent, 0)}`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Projeção mês a mês (somente modo Híbrido) */}
                  {simMode === 'hybrid' && hybridProjection.steps.length > 0 && (
                    <div className="form-stack" style={{ gap: 6 }}>
                      <span className="card-label">Projeção mês a mês (Híbrido)</span>
                      <div className="sim-table-wrap">
                        <table className="sim-table">
                          <thead>
                            <tr>
                              <th>Mês</th>
                              <th>Fase</th>
                              {portfolioComparison.rows.map((r) => (
                                <th key={r.key}>{r.name}</th>
                              ))}
                              <th>Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            {hybridProjection.steps.map((step) => (
                              <tr key={step.monthIndex}>
                                <td>
                                  <strong>M{step.monthIndex}</strong>{' '}
                                  <span className="text-xs text-muted">{step.monthLabel}</span>
                                </td>
                                <td>
                                  <span className={`sim-phase-badge sim-phase-${step.phase}`}>
                                    {step.phaseLabel}
                                    {step.hitLimit ? ' (limite)' : ''}
                                  </span>
                                </td>
                                {portfolioComparison.rows.map((r) => (
                                  <td key={r.key}>
                                    <div className={step.allocations[r.key] > 0 ? 'text-positive' : 'text-muted'}>
                                      +{formatBRL(step.allocations[r.key])}
                                    </div>
                                    <div className="text-xs text-muted">
                                      {formatPercent(step.afterPercents[r.key])}
                                    </div>
                                  </td>
                                ))}
                                <td>
                                  <strong>{formatBRL(step.totalAfterCents)}</strong>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Ativos da carteira integrados dentro do card Simulador de Aporte */}
            {simSectionTab !== 'stocks' && (
              <div
                className="form-stack"
                style={{
                  marginTop: 18,
                  paddingTop: 16,
                  borderTop: '1px solid var(--border)',
                  gap: 12,
                }}
              >
                <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <h3 className="card-title" style={{ fontSize: 15 }}>
                      <HelpTerm topicId="ativos_carteira_unico">
                        Ativos da carteira ({portfolioAssets.length})
                      </HelpTerm>
                    </h3>
                    <span className="card-label">
                      Cadastro único — usado no simulador, assistente, níveis, gráficos e comparação
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => openCreateAsset('conservative', false)}
                  >
                    <Plus size={14} /> Novo ativo
                  </button>
                </div>

                <div className="grid-3">
                  {BUCKET_ORDER.map((key) => {
                    const bucket = draftBuckets.find((b) => b.key === key)!;
                    const bucketAssets = portfolioAssets.filter((a) => a.bucketKey === key);
                    const bucketSum = bucketAssets.reduce(
                      (s, a) => s + getEffectiveAssetValueCents(a),
                      0,
                    );
                    return (
                      <div
                        key={key}
                        className="card card-compact"
                        style={{ background: 'var(--surface-2)', boxShadow: 'none' }}
                      >
                        <div className="row-between mb-2">
                          <div>
                            <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span
                                className="legend-dot"
                                style={{ backgroundColor: bucketColor(key) }}
                              />
                              {bucket.name}
                            </strong>
                            <span className="text-xs text-muted font-mono-num">
                              {formatBRL(bucketSum)}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 28, height: 28 }}
                            onClick={() => openCreateAsset(key, false)}
                            aria-label={`Adicionar ativo em ${bucket.name}`}
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                        {bucketAssets.length === 0 ? (
                          <div className="text-xs text-muted">
                            Nenhum ativo na carteira nesta faixa.
                          </div>
                        ) : (
                          <div className="list-stack" style={{ gap: 6 }}>
                            {bucketAssets.map((a) => {
                              const effValue = getEffectiveAssetValueCents(a);
                              return (
                                <div
                                  key={a.id}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 8,
                                    padding: '8px 10px',
                                    borderRadius: 12,
                                    background: 'var(--bg-elevated)',
                                  }}
                                >
                                  <div
                                    style={{ minWidth: 0, cursor: 'pointer' }}
                                    onClick={() => openEditAsset(a)}
                                  >
                                    <div
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 6,
                                        flexWrap: 'wrap',
                                      }}
                                    >
                                      <span style={{ fontSize: 13, fontWeight: 600 }}>
                                        {a.name}
                                      </span>
                                      {a.ticker && (
                                        <span className="badge badge-green" style={{ fontSize: 10 }}>
                                          {a.ticker}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-xs text-muted">
                                      {a.assetType}
                                      {a.quantity !== undefined && a.unitPriceCents !== undefined
                                        ? ` • ${a.quantity} × ${formatBRL(a.unitPriceCents)}`
                                        : ''}
                                    </div>
                                  </div>
                                  <div className="row-wrap" style={{ gap: 6, flexWrap: 'nowrap' }}>
                                    <strong className="text-xs font-mono-num">
                                      {formatBRL(effValue)}
                                    </strong>
                                    <button
                                      type="button"
                                      className="icon-btn"
                                      style={{ width: 24, height: 24 }}
                                      onClick={async () => {
                                        if (window.confirm(`Remover "${a.name}"?`)) {
                                          await deleteInvestmentAsset(a.id);
                                          onNotify('Ativo removido.');
                                        }
                                      }}
                                      aria-label="Remover ativo"
                                    >
                                      <Trash2 size={12} className="text-danger" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Card principal dedicado: Observando (quantidade zero) */}
          <section className="card" aria-label="Observando">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <div>
                <h2 className="card-title">Observando ({observingAssets.length})</h2>
                <span className="card-label">
                  Ativos acompanhados (quantidade zero) — fora do total das faixas; entram no ranking após os da carteira
                </span>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => openCreateAsset('risk', true)}
                >
                  <Plus size={14} /> Observar ativo
                </button>
                <HelpCardButton topicId="observando_ativos" label="Ajuda sobre Observando" />
              </div>
            </div>

            {observingAssets.length === 0 ? (
              <div className="empty-state" style={{ padding: 14 }}>
                Nenhum ativo em observação ainda. Adicione um ativo com <strong>quantidade 0</strong> para acompanhar preço e preço-teto sem somar na carteira.
              </div>
            ) : (
              <div className="grid-3" style={{ gap: 10 }}>
                {observingAssets.map((a) => {
                  const bName = draftBuckets.find((b) => b.key === a.bucketKey)?.name ?? a.bucketKey;
                  const ev = a.stockData
                    ? evaluateStockItem(
                        assetToStockItem(a),
                        settings.stockAssistant?.defaultMinYieldPercent ?? 6,
                        0,
                      )
                    : null;
                  return (
                    <div
                      key={a.id}
                      className="card card-compact form-stack"
                      style={{ background: 'var(--surface-2)', boxShadow: 'none', gap: 8 }}
                    >
                      <div className="row-between" style={{ gap: 8, alignItems: 'flex-start' }}>
                        <div style={{ minWidth: 0, cursor: 'pointer' }} onClick={() => openEditAsset(a)}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: 14 }}>{a.name}</strong>
                            {a.ticker && (
                              <span className="badge badge-lilac" style={{ fontSize: 10 }}>
                                {a.ticker}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-muted">
                            {bName} • {a.assetType}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 24, height: 24, flexShrink: 0 }}
                          onClick={async () => {
                            if (window.confirm(`Remover "${a.name}"?`)) {
                              await deleteInvestmentAsset(a.id);
                              onNotify('Ativo removido.');
                            }
                          }}
                          aria-label="Remover ativo observado"
                        >
                          <Trash2 size={12} className="text-danger" />
                        </button>
                      </div>

                      <div className="row-between text-xs">
                        <span className="text-muted">Preço atual</span>
                        <strong className="font-mono-num">
                          {a.unitPriceCents && a.unitPriceCents > 0
                            ? formatBRL(a.unitPriceCents)
                            : 'Sem cotação'}
                        </strong>
                      </div>

                      {ev && ev.effectiveCeilingCents !== null && (
                        <div className="row-between text-xs">
                          <span className="text-muted">
                            Teto ({ev.ceilingSource === 'manual' ? 'Manual' : 'Bazin'})
                          </span>
                          <strong
                            className={`font-mono-num ${
                              ev.isAboveCeiling ? 'text-danger' : 'text-positive'
                            }`}
                          >
                            {formatBRL(ev.effectiveCeilingCents)}
                            {ev.marginToCeilingPercent !== null
                              ? ` (${formatPercent(ev.marginToCeilingPercent)})`
                              : ''}
                          </strong>
                        </div>
                      )}

                      <div className="row-wrap" style={{ gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => openMoveToPortfolio(a)}
                        >
                          Mover p/ Carteira
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => openEditAsset(a)}
                        >
                          Editar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ================= DIVIDENDOS ================= */}
      {subTab === 'dividends' && (
        <div className="grid-split">
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Dividendos por mês</h2>
                <span className="card-label">Total histórico recebido</span>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <span className="badge badge-green font-mono-num">
                  {formatBRL(dividends.reduce((s, d) => s + d.amountCents, 0))}
                </span>
                <HelpCardButton topicId="dividendos_recebidos" label="Ajuda sobre dividendos recebidos" />
              </div>
            </div>
            <CapsuleBarChart
              items={monthlyDividends.slice(-6).map((m) => ({
                label: formatMonthShort(m.month),
                valueLabel: formatBRL(m.totalCents),
                percent: Math.round((m.totalCents / maxDividendMonth) * 100),
                color: themeDividendsColor,
              }))}
              showLegend={false}
              emptyText="Registre seus dividendos para acompanhar a evolução mensal."
            />
          </section>

          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Registros de proventos</h2>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setDivModalOpen(true)}
              >
                <Plus size={15} /> Registrar
              </button>
            </div>
            {dividends.length === 0 ? (
              <div className="empty-state">Nenhum dividendo registrado ainda.</div>
            ) : (
              <div className="list-stack">
                {[...dividends]
                  .sort((a, b) => b.date.localeCompare(a.date))
                  .map((div) => (
                    <div key={div.id} className="list-item">
                      <div className="list-item-main">
                        <div className="list-item-title">{div.assetName}</div>
                        <div className="list-item-meta">
                          {formatDateBR(div.date)}
                          {div.notes ? ` • ${div.notes}` : ''}
                        </div>
                      </div>
                      <div className="list-item-end">
                        <strong className="font-mono-num text-positive">
                          {formatBRL(div.amountCents)}
                        </strong>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 28, height: 28 }}
                          onClick={async () => {
                            await deleteDividend(div.id);
                            onNotify('Dividendo excluído.');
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
      )}

      {/* ================= MOEDAS E VIAGEM ================= */}
      {subTab === 'currencies' && selectedCurrency && selectedCurrencySummary && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="card">
            <div className="row-between">
              <div className="row-wrap">
                {currencies.map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    className={`btn btn-sm ${selectedCurrency.code === c.code ? 'btn-primary' : ''}`}
                    onClick={() => setSelectedCode(c.code)}
                  >
                    <Coins size={14} />
                    <span>
                      {c.code} ({c.symbol})
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setAddCurrencyOpen(true)}
                >
                  <Plus size={14} /> Adicionar moeda
                </button>
              </div>
              <div className="row-wrap">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={fetchingRate}
                  onClick={handleFetchOnlineRate}
                >
                  <RefreshCw size={14} />
                  <span>{fetchingRate ? 'Buscando...' : 'Atualizar cotação'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setManualRateInput(formatRateForInput(selectedCurrency.currentRateMicros));
                    setManualRateDate(selectedCurrency.rateDate ?? getTodayIso());
                    setRateModalOpen(true);
                  }}
                >
                  Editar manual
                </button>
              </div>
            </div>

            <div className="text-xs text-muted mt-2">
              Cotação atual ({selectedCurrency.code}):{' '}
              <strong style={{ color: 'var(--text)' }}>
                {formatRate(selectedCurrency.currentRateMicros)}
              </strong>{' '}
              {selectedCurrency.rateDate
                ? `• data: ${formatDateBR(selectedCurrency.rateDate)} (${
                    selectedCurrency.rateSource === 'api' ? 'online' : 'manual'
                  })`
                : '• nenhuma cotação salva ainda (clique em Atualizar ou Editar manual)'}
            </div>

            <div className="grid-4 mt-3">
              <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                <span className="card-label">Total em {selectedCurrency.code}</span>
                <div className="metric-value font-mono-num" style={{ marginTop: 4 }}>
                  {formatCurrency(selectedCurrencySummary.totalForeignCents, selectedCurrency.symbol)}
                </div>
              </div>
              <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                <span className="card-label">Custo total (c/ IOF e spread)</span>
                <div className="metric-value font-mono-num" style={{ marginTop: 4 }}>
                  {formatBRL(selectedCurrencySummary.totalCostBrlCents)}
                </div>
              </div>
              <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                <span className="card-label">Preço médio efetivo</span>
                <div className="metric-value font-mono-num" style={{ marginTop: 4 }}>
                  {formatRate(selectedCurrencySummary.averageRateMicros)}
                </div>
              </div>
              <div className="card card-compact" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
                <span className="card-label">Valor atual em R$</span>
                <div className="metric-value font-mono-num" style={{ marginTop: 4 }}>
                  {formatBRL(selectedCurrencySummary.currentValueBrlCents)}
                </div>
                {selectedCurrencySummary.totalCostBrlCents > 0 && (
                  <div
                    className={`text-xs font-mono-num ${
                      selectedCurrencySummary.gainLossCents >= 0 ? 'text-positive' : 'text-danger'
                    }`}
                  >
                    {selectedCurrencySummary.gainLossCents >= 0 ? '+' : ''}
                    {formatBRL(selectedCurrencySummary.gainLossCents)} (
                    {formatPercent(selectedCurrencySummary.gainLossPercent)})
                  </div>
                )}
              </div>
            </div>

            <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
              <SwitchRow
                label="Incluir moedas / viagem na estratégia de investimentos"
                description="Por padrão fica fora do cálculo das 3 faixas."
                checked={settings.includeTravelInStrategy}
                onChange={async (checked) => {
                  await updateSettings({ includeTravelInStrategy: checked });
                  onNotify(
                    checked
                      ? 'Moedas incluídas no cálculo da estratégia.'
                      : 'Moedas mantidas fora da estratégia.',
                  );
                }}
                extra={
                  <div className="field mt-1" style={{ maxWidth: 240 }}>
                    <label>Somar em qual faixa?</label>
                    <select
                      className="select"
                      value={settings.travelStrategyBucket}
                      onChange={async (e) => {
                        await updateSettings({
                          travelStrategyBucket: e.target.value as BucketKey,
                        });
                      }}
                    >
                      {draftBuckets.map((b) => (
                        <option key={b.key} value={b.key}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                }
              />
            </div>
          </section>

          <div className="grid-split">
            {/* Meta de viagem */}
            <section className="card">
              <div className="card-header">
                <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Plane size={17} style={{ color: 'var(--accent-yellow)' }} />
                  Meta de viagem ({selectedCurrency.code})
                </h2>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => setGoalModalOpen(true)}
                  >
                    <Plus size={14} /> Meta
                  </button>
                  <HelpCardButton topicId="moedas_viagem" label="Ajuda sobre moedas e meta de viagem" />
                </div>
              </div>
              {selectedCurrencyGoals.length === 0 ? (
                <div className="empty-state">
                  Cadastre uma meta em {selectedCurrency.code} para ver o progresso e quanto juntar por mês.
                </div>
              ) : (
                <div className="list-stack">
                  {selectedCurrencyGoals.map((goal) => {
                    const prog = computeTravelGoalProgress(
                      goal,
                      selectedCurrencySummary.totalForeignCents,
                      selectedCurrency.currentRateMicros,
                    );
                    return (
                      <div
                        key={goal.id}
                        className="card card-compact"
                        style={{ background: 'var(--surface-2)', boxShadow: 'none' }}
                      >
                        <div className="row-between mb-2">
                          <div>
                            <strong>{goal.name}</strong>
                            <div className="text-xs text-muted">
                              Data desejada: {formatDateBR(goal.targetDate)} ({prog.monthsRemaining} mês(es))
                            </div>
                          </div>
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 28, height: 28 }}
                            onClick={async () => {
                              await deleteTravelGoal(goal.id);
                              onNotify('Meta removida.');
                            }}
                          >
                            <Trash2 size={13} className="text-danger" />
                          </button>
                        </div>

                        <GradientProgressBar
                          percent={prog.progressPercent}
                          metaLeftLabel="Meta"
                          metaLeftValue={formatCurrency(goal.targetForeignCents, selectedCurrency.symbol)}
                          metaCenterLabel="Guardado"
                          metaCenterValue={formatCurrency(prog.currentForeignCents, selectedCurrency.symbol)}
                          metaRightLabel="Falta"
                          metaRightValue={formatCurrency(prog.remainingForeignCents, selectedCurrency.symbol)}
                        />

                        {!prog.isReached ? (
                          <div className="alert alert-lilac mt-2" style={{ fontSize: 12 }}>
                            <span>
                              Juntar por mês:{' '}
                              <strong className="font-mono-num">
                                {formatCurrency(prog.monthlyNeededForeignCents, selectedCurrency.symbol)}
                              </strong>
                              {prog.monthlyNeededBrlCents > 0 && (
                                <>
                                  {' '}
                                  (aprox.{' '}
                                  <strong className="font-mono-num">
                                    {formatBRL(prog.monthlyNeededBrlCents)}
                                  </strong>
                                  )
                                </>
                              )}
                            </span>
                          </div>
                        ) : (
                          <div className="alert alert-success mt-2" style={{ fontSize: 12 }}>
                            Meta alcançada!
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Compras de moeda */}
            <section className="card">
              <div className="card-header">
                <h2 className="card-title">Compras de {selectedCurrency.code}</h2>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setPurchRate(formatRateForInput(selectedCurrency.currentRateMicros));
                    setPurchaseModalOpen(true);
                  }}
                >
                  <Plus size={14} /> Compra
                </button>
              </div>
              {selectedCurrencySummary.byLocation.length > 0 && (
                <div className="row-wrap mb-2">
                  {selectedCurrencySummary.byLocation.map((loc) => (
                    <span key={loc.location} className="badge badge-yellow">
                      {loc.location}: {formatCurrency(loc.foreignCents, selectedCurrency.symbol)}
                    </span>
                  ))}
                </div>
              )}
              {selectedCurrencyPurchases.length === 0 ? (
                <div className="empty-state">Nenhuma compra registrada em {selectedCurrency.code}.</div>
              ) : (
                <div className="list-stack">
                  {selectedCurrencyPurchases.map((p) => (
                    <div key={p.id} className="list-item">
                      <div className="list-item-main">
                        <div className="list-item-title">
                          <span className="font-mono-num">
                            {formatCurrency(p.foreignCents, selectedCurrency.symbol)}
                          </span>
                          <span className="badge">{p.storageLocation}</span>
                        </div>
                        <div className="list-item-meta">
                          {formatDateBR(p.date)} • cot. {formatRate(p.rateMicros)} • IOF{' '}
                          {formatBRL(p.iofCents)} • spread {formatBRL(p.spreadCents)}
                        </div>
                      </div>
                      <div className="list-item-end">
                        <strong className="font-mono-num">{formatBRL(p.totalCostBrlCents)}</strong>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 28, height: 28 }}
                          onClick={async () => {
                            await deleteCurrencyPurchase(p.id);
                            onNotify('Compra removida.');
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
        </div>
      )}

      {/* ================= PERFIL ORIENTATIVO ================= */}
      {subTab === 'profile' && (() => {
        const answeredCount = INVESTOR_PROFILE_QUESTIONS.filter(
          (q) => answers[q.id] !== undefined,
        ).length;
        const profileVisual = settings.investorProfileResult
          ? getInvestorProfileVisual(
              settings.investorProfileResult.score,
              settings.investorProfileResult.maxScore,
            )
          : null;

        return (
          <section className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <div>
                <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Compass size={17} style={{ color: 'var(--accent-lilac)' }} />
                  Questionário de perfil (orientativo)
                </h2>
                <span className="card-label">
                  Apenas orientativo — não define nem altera sua estratégia automaticamente.
                </span>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={Object.keys(answers).length === 0 && !settings.investorProfileResult}
                  onClick={() => void handleClearProfile()}
                >
                  <Trash2 size={14} />
                  <span>Limpar questionário</span>
                </button>
                <HelpCardButton topicId="perfil_investidor" label="Ajuda sobre o questionário de perfil" />
              </div>
            </div>

            <div className="alert alert-lilac mb-2">
              <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                Este questionário serve somente como reflexão pessoal. Ele <strong>não é recomendação financeira</strong> e você continua definindo livremente as porcentagens na aba <em>Carteira & Estratégia</em>.
              </span>
            </div>

            {settings.investorProfileResult && profileVisual && (
              <div
                className={`profile-result-card profile-tier-${profileVisual.tier} mb-2`}
                data-profile-tier={profileVisual.tier}
              >
                <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <span className="card-label">
                    Último resultado ({formatDateBR(settings.investorProfileResult.answeredAt)})
                  </span>
                  <div className="row-wrap" style={{ gap: 8 }}>
                    <span className="profile-tier-badge">{profileVisual.shortLabel}</span>
                    <span className="badge font-mono-num">
                      {settings.investorProfileResult.score}/{settings.investorProfileResult.maxScore} pts
                    </span>
                  </div>
                </div>

                <div
                  className="metric-value"
                  style={{ marginTop: 8, color: profileVisual.accentColor }}
                >
                  {settings.investorProfileResult.label}
                </div>
                <p className="text-sm mt-1" style={{ marginBottom: 0, color: 'var(--text-secondary)' }}>
                  {settings.investorProfileResult.summary}
                </p>

                <div className="profile-score-bar-wrap">
                  <div
                    className="profile-score-track"
                    role="progressbar"
                    aria-label="Pontuação do perfil de investidor"
                    aria-valuemin={profileVisual.minScore}
                    aria-valuemax={profileVisual.maxScore}
                    aria-valuenow={settings.investorProfileResult.score}
                  >
                    <div
                      className={`profile-score-seg is-conservative ${
                        profileVisual.tier === 'conservative' ? 'is-active' : ''
                      }`}
                    />
                    <div
                      className={`profile-score-seg is-moderate ${
                        profileVisual.tier === 'moderate' ? 'is-active' : ''
                      }`}
                    />
                    <div
                      className={`profile-score-seg is-aggressive ${
                        profileVisual.tier === 'aggressive' ? 'is-active' : ''
                      }`}
                    />
                    <div
                      className="profile-score-marker"
                      style={{ left: `${profileVisual.scorePercent}%` }}
                    />
                  </div>
                  <div className="profile-score-legend">
                    <span className={profileVisual.tier === 'conservative' ? 'is-active' : ''}>
                      Conservador (5–7 pts)
                    </span>
                    <span className={profileVisual.tier === 'moderate' ? 'is-active' : ''}>
                      Moderado (8–11 pts)
                    </span>
                    <span className={profileVisual.tier === 'aggressive' ? 'is-active' : ''}>
                      Arrojado (12–15 pts)
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className="row-between text-xs text-muted mb-2">
              <span>
                Respondidas:{' '}
                <strong style={{ color: 'var(--text)' }}>
                  {answeredCount} de {INVESTOR_PROFILE_QUESTIONS.length}
                </strong>
              </span>
            </div>

            <form className="form-stack" onSubmit={handleSubmitProfile}>
              {INVESTOR_PROFILE_QUESTIONS.map((q, idx) => (
                <div
                  key={q.id}
                  className="card card-compact"
                  style={{ background: 'var(--surface-2)', boxShadow: 'none' }}
                >
                  <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 10 }}>
                    {idx + 1}. {q.question}
                  </div>
                  <div className="form-stack" style={{ gap: 8 }}>
                    {q.options.map((opt) => {
                      const isSelected = answers[q.id] === opt.score;
                      return (
                        <label
                          key={opt.label}
                          className={`profile-option ${isSelected ? 'is-selected' : ''}`}
                          data-selected={isSelected ? 'true' : 'false'}
                        >
                          <span className="profile-option-main">
                            <input
                              type="radio"
                              name={q.id}
                              checked={isSelected}
                              onChange={() => {
                                const next = { ...answers, [q.id]: opt.score };
                                setAnswers(next);
                                void saveInvestorProfileAnswers(next);
                              }}
                            />
                            <span>{opt.label}</span>
                          </span>
                          {isSelected && (
                            <span className="profile-selected-tag">
                              <CheckCircle2 size={13} />
                              Marcada
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
              <button type="submit" className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>
                Ver resultado orientativo
              </button>
            </form>
          </section>
        );
      })()}

      {/* ================= MODAIS ================= */}
      <Modal
        open={assetModalOpen}
        title={editingAsset ? 'Editar ativo' : 'Novo ativo'}
        onClose={() => setAssetModalOpen(false)}
      >
        <form className="form-stack" onSubmit={handleSaveAsset}>
          <div className="field-row">
            <div className="field">
              <label>Faixa</label>
              <select
                className="select"
                value={assetBucket}
                onChange={(e) => setAssetBucket(e.target.value as BucketKey)}
              >
                {draftBuckets.map((b) => (
                  <option key={b.key} value={b.key}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Tipo</label>
              <select
                className="select"
                value={assetType}
                onChange={(e) => {
                  const nextType = e.target.value;
                  setAssetType(nextType);
                  if (!editingAsset) {
                    setAssetUseQtyMode(isQtyTypeDefault(nextType));
                  }
                }}
              >
                {DEFAULT_ASSET_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label>
                Código / Ticker (opcional)
              </label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="input"
                  placeholder="Ex.: BBAS3"
                  value={assetTicker}
                  onChange={(e) => setAssetTicker(e.target.value.toUpperCase())}
                />
                {assetTicker.trim() && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={assetLookupBusy}
                    onClick={() => {
                      assetAutoFetchedRef.current = assetTicker.trim().toUpperCase();
                      void runAssetModalLookup(assetTicker, true);
                    }}
                  >
                    {assetLookupBusy ? '...' : 'Buscar'}
                  </button>
                )}
              </div>
            </div>
            <div className="field">
              <label>
                Nome do ativo
                <span
                  className={`badge ${assetFieldOrigins.name === 'auto' ? 'badge-green' : ''}`}
                  style={{ fontSize: 10, marginLeft: 6 }}
                >
                  {assetFieldOrigins.name === 'auto' ? 'Automático' : 'Manual'}
                </span>
              </label>
              <input
                className="input"
                placeholder="Ex.: Tesouro Selic 2029 ou Banco do Brasil"
                value={assetName}
                onChange={(e) => {
                  setAssetName(e.target.value);
                  setAssetFieldOrigins((prev) => ({ ...prev, name: 'manual' }));
                }}
                required={!assetTicker.trim()}
              />
            </div>
          </div>

          {assetLookupMsg.kind !== 'idle' && (
            <div
              className={`alert ${
                assetLookupMsg.kind === 'success'
                  ? 'alert-success'
                  : assetLookupMsg.kind === 'loading'
                    ? 'alert-lilac'
                    : 'alert-warning'
              }`}
              style={{ fontSize: 12 }}
              role="status"
            >
              <span>{assetLookupMsg.text}</span>
            </div>
          )}

          <div className="field">
            <label>Como informar o valor</label>
            <div className="subtabs" style={{ marginBottom: 8 }}>
              <button
                type="button"
                className={`subtab-btn ${!assetUseQtyMode ? 'active' : ''}`}
                onClick={() => setAssetUseQtyMode(false)}
              >
                Valor manual total (R$)
              </button>
              <button
                type="button"
                className={`subtab-btn ${assetUseQtyMode ? 'active' : ''}`}
                onClick={() => setAssetUseQtyMode(true)}
              >
                Quantidade × Preço
              </button>
            </div>

            {assetUseQtyMode ? (
              <div className="field-row">
                <div className="field">
                  <label>
                    Quantidade
                    <span className="badge" style={{ fontSize: 10, marginLeft: 6 }}>
                      Manual
                    </span>
                  </label>
                  <input
                    className="input input-money"
                    type="number"
                    min={0}
                    step={1}
                    value={assetQty}
                    onChange={(e) => setAssetQty(e.target.value)}
                  />
                  <span className="text-xs text-muted">
                    0 = fica em <strong>Observando</strong>
                  </span>
                </div>
                <div className="field">
                  <label>
                    Preço unitário (R$)
                    <span
                      className={`badge ${assetFieldOrigins.price === 'auto' ? 'badge-green' : ''}`}
                      style={{ fontSize: 10, marginLeft: 6 }}
                    >
                      {assetFieldOrigins.price === 'auto' ? 'Automático' : 'Manual'}
                    </span>
                  </label>
                  <input
                    className="input input-money"
                    inputMode="decimal"
                    placeholder="Ex.: 25,00"
                    value={assetUnitPrice}
                    onChange={(e) => {
                      setAssetUnitPrice(e.target.value);
                      setAssetFieldOrigins((prev) => ({ ...prev, price: 'manual' }));
                    }}
                  />
                </div>
              </div>
            ) : (
              <div className="field">
                <label>Valor atual (R$)</label>
                <input
                  className="input input-money"
                  inputMode="decimal"
                  value={assetValue}
                  onChange={(e) => setAssetValue(e.target.value)}
                  required
                />
              </div>
            )}

            {assetUseQtyMode && (
              <div className="text-xs text-muted mt-1">
                Valor total calculado:{' '}
                <strong className="font-mono-num text-positive">
                  {formatBRL(
                    Math.max(0, Math.floor(Number(assetQty) || 0)) *
                      parseMoneyInputToCents(assetUnitPrice),
                  )}
                </strong>
              </div>
            )}
          </div>

          <div className="field">
            <label>Observações (opcional)</label>
            <input className="input" value={assetNotes} onChange={(e) => setAssetNotes(e.target.value)} />
          </div>
          {editingAsset?.stockData && (
            <div className="text-xs text-muted">
              Os dados de dividendos, preço-teto e indicadores deste ativo são preservados automaticamente.
            </div>
          )}
          <button type="submit" className="btn btn-primary mt-1">
            Salvar ativo
          </button>
        </form>
      </Modal>

      <Modal
        open={dupModalOpen}
        title="Revisar possíveis ativos duplicados"
        onClose={() => setDupModalOpen(false)}
      >
        <div className="form-stack" style={{ gap: 12 }}>
          <div className="alert alert-lilac" style={{ fontSize: 12 }}>
            <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              Nada é unido automaticamente sem sua confirmação. Escolha abaixo para cada par se deseja <strong>Unir em um só</strong> (recomendado quando for o mesmo ativo) ou <strong>Manter separados</strong>.
            </span>
          </div>

          {legacyDuplicateCandidates.map((cand) => {
            const choice = legacyDecisions[cand.legacyStock.id] ?? 'merge';
            const legacyTotal =
              Math.max(0, Math.floor(cand.legacyStock.quantity)) *
              Math.max(0, Math.round(cand.legacyStock.currentPriceCents));
            return (
              <div
                key={cand.legacyStock.id}
                className="card card-compact form-stack"
                style={{ background: 'var(--surface-2)', boxShadow: 'none', gap: 8 }}
              >
                <div className="row-between" style={{ flexWrap: 'wrap', gap: 6 }}>
                  <strong>{cand.reason}</strong>
                  <span className="badge badge-yellow">Carteira × Assistente</span>
                </div>
                <div className="grid-2 text-xs" style={{ gap: 8 }}>
                  <div className="card card-compact" style={{ background: 'var(--bg-elevated)', boxShadow: 'none' }}>
                    <span className="card-label">Na Carteira</span>
                    <div><strong>{cand.matchingAsset.name}</strong></div>
                    <div className="text-muted">
                      {cand.matchingAsset.assetType} •{' '}
                      {formatBRL(getEffectiveAssetValueCents(cand.matchingAsset))}
                    </div>
                  </div>
                  <div className="card card-compact" style={{ background: 'var(--bg-elevated)', boxShadow: 'none' }}>
                    <span className="card-label">No Assistente</span>
                    <div>
                      <strong>{cand.legacyStock.ticker}</strong>{' '}
                      {cand.legacyStock.name ? `(${cand.legacyStock.name})` : ''}
                    </div>
                    <div className="text-muted">
                      {cand.legacyStock.quantity} × {formatBRL(cand.legacyStock.currentPriceCents)} ={' '}
                      {formatBRL(legacyTotal)}
                    </div>
                  </div>
                </div>
                <div className="row-wrap" style={{ gap: 8 }}>
                  <button
                    type="button"
                    aria-pressed={choice === 'merge'}
                    className={`btn btn-sm ${choice === 'merge' ? 'btn-primary' : ''}`}
                    onClick={() =>
                      setLegacyDecisions((prev) => ({
                        ...prev,
                        [cand.legacyStock.id]: 'merge',
                      }))
                    }
                  >
                    Unir em um só
                  </button>
                  <button
                    type="button"
                    aria-pressed={choice === 'separate'}
                    className={`btn btn-sm ${choice === 'separate' ? 'btn-primary' : ''}`}
                    onClick={() =>
                      setLegacyDecisions((prev) => ({
                        ...prev,
                        [cand.legacyStock.id]: 'separate',
                      }))
                    }
                  >
                    Manter separados
                  </button>
                </div>
              </div>
            );
          })}

          {internalDuplicatePairs.map((pair) => {
            const choice = internalDecisions[pair.pairKey] ?? 'merge';
            return (
              <div
                key={pair.pairKey}
                className="card card-compact form-stack"
                style={{ background: 'var(--surface-2)', boxShadow: 'none', gap: 8 }}
              >
                <div className="row-between" style={{ flexWrap: 'wrap', gap: 6 }}>
                  <strong>{pair.reason}</strong>
                  <span className="badge badge-yellow">Duplicado na Carteira</span>
                </div>
                <div className="grid-2 text-xs" style={{ gap: 8 }}>
                  <div className="card card-compact" style={{ background: 'var(--bg-elevated)', boxShadow: 'none' }}>
                    <span className="card-label">Ativo 1 (principal)</span>
                    <div><strong>{pair.primary.name}</strong> {pair.primary.ticker ? `(${pair.primary.ticker})` : ''}</div>
                    <div className="text-muted">
                      {formatBRL(getEffectiveAssetValueCents(pair.primary))}
                    </div>
                  </div>
                  <div className="card card-compact" style={{ background: 'var(--bg-elevated)', boxShadow: 'none' }}>
                    <span className="card-label">Ativo 2</span>
                    <div><strong>{pair.duplicate.name}</strong> {pair.duplicate.ticker ? `(${pair.duplicate.ticker})` : ''}</div>
                    <div className="text-muted">
                      {formatBRL(getEffectiveAssetValueCents(pair.duplicate))}
                    </div>
                  </div>
                </div>
                <div className="row-wrap" style={{ gap: 8 }}>
                  <button
                    type="button"
                    aria-pressed={choice === 'merge'}
                    className={`btn btn-sm ${choice === 'merge' ? 'btn-primary' : ''}`}
                    onClick={() =>
                      setInternalDecisions((prev) => ({
                        ...prev,
                        [pair.pairKey]: 'merge',
                      }))
                    }
                  >
                    Unir em um só
                  </button>
                  <button
                    type="button"
                    aria-pressed={choice === 'separate'}
                    className={`btn btn-sm ${choice === 'separate' ? 'btn-primary' : ''}`}
                    onClick={() =>
                      setInternalDecisions((prev) => ({
                        ...prev,
                        [pair.pairKey]: 'separate',
                      }))
                    }
                  >
                    Manter separados
                  </button>
                </div>
              </div>
            );
          })}

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleApplyDuplicateDecisions()}
          >
            Aplicar escolhas
          </button>
        </div>
      </Modal>

      <Modal open={divModalOpen} title="Registrar dividendo" onClose={() => setDivModalOpen(false)}>
        <form className="form-stack" onSubmit={handleSaveDividend}>
          <div className="field">
            <label>Ativo</label>
            <input
              className="input"
              placeholder="Ex.: FII / Ação"
              value={divAssetName}
              onChange={(e) => setDivAssetName(e.target.value)}
              required
            />
          </div>
          <div className="field-row">
            <div className="field">
              <label>Data</label>
              <input
                className="input"
                type="date"
                value={divDate}
                onChange={(e) => setDivDate(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Valor recebido (R$)</label>
              <input
                className="input input-money"
                inputMode="decimal"
                value={divAmount}
                onChange={(e) => setDivAmount(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="field">
            <label>Observação (opcional)</label>
            <input className="input" value={divNotes} onChange={(e) => setDivNotes(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary mt-1">
            Salvar dividendo
          </button>
        </form>
      </Modal>

      <Modal
        open={rateModalOpen}
        title={`Cotação manual (${selectedCurrency?.code ?? ''})`}
        onClose={() => setRateModalOpen(false)}
      >
        <form className="form-stack" onSubmit={handleSaveManualRate}>
          <div className="field-row">
            <div className="field">
              <label>1 {selectedCurrency?.code} em R$</label>
              <input
                className="input input-money"
                inputMode="decimal"
                placeholder="Ex.: 6,1542"
                value={manualRateInput}
                onChange={(e) => setManualRateInput(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Data da cotação</label>
              <input
                className="input"
                type="date"
                value={manualRateDate}
                onChange={(e) => setManualRateDate(e.target.value)}
                required
              />
            </div>
          </div>
          <button type="submit" className="btn btn-primary mt-1">
            Salvar cotação
          </button>
        </form>
      </Modal>

      <Modal open={addCurrencyOpen} title="Adicionar moeda" onClose={() => setAddCurrencyOpen(false)}>
        <form className="form-stack" onSubmit={handleAddCurrency}>
          <div className="field-row">
            <div className="field">
              <label>Código ISO</label>
              <input
                className="input"
                placeholder="USD, GBP, CHF..."
                maxLength={5}
                value={newCurrCode}
                onChange={(e) => setNewCurrCode(e.target.value.toUpperCase())}
                required
              />
            </div>
            <div className="field">
              <label>Símbolo</label>
              <input
                className="input"
                placeholder="$, £..."
                maxLength={4}
                value={newCurrSymbol}
                onChange={(e) => setNewCurrSymbol(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="field">
            <label>Nome</label>
            <input
              className="input"
              placeholder="Ex.: Dólar Americano"
              value={newCurrName}
              onChange={(e) => setNewCurrName(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="btn btn-primary mt-1">
            Adicionar moeda
          </button>
        </form>
      </Modal>

      <Modal
        open={purchaseModalOpen}
        title={`Registrar compra (${selectedCurrency?.code ?? ''})`}
        onClose={() => setPurchaseModalOpen(false)}
      >
        <form className="form-stack" onSubmit={handleSavePurchase}>
          <div className="field-row">
            <div className="field">
              <label>Data</label>
              <input
                className="input"
                type="date"
                value={purchDate}
                onChange={(e) => setPurchDate(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Quantidade ({selectedCurrency?.symbol})</label>
              <input
                className="input input-money"
                inputMode="decimal"
                placeholder="Ex.: 200,00"
                value={purchForeign}
                onChange={(e) => setPurchForeign(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label>Cotação paga (R$)</label>
              <input
                className="input input-money"
                inputMode="decimal"
                placeholder="Ex.: 6,15"
                value={purchRate}
                onChange={(e) => setPurchRate(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Onde está guardado</label>
              <input
                className="input"
                placeholder="Ex.: Wise, Nomad, Espécie"
                value={purchLocation}
                onChange={(e) => setPurchLocation(e.target.value)}
              />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label>IOF (R$)</label>
              <input
                className="input input-money"
                inputMode="decimal"
                placeholder="0,00"
                value={purchIof}
                onChange={(e) => setPurchIof(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Spread / taxas (R$)</label>
              <input
                className="input input-money"
                inputMode="decimal"
                placeholder="0,00"
                value={purchSpread}
                onChange={(e) => setPurchSpread(e.target.value)}
              />
            </div>
          </div>
          <div className="field">
            <label>Observações (opcional)</label>
            <input className="input" value={purchNotes} onChange={(e) => setPurchNotes(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary mt-1">
            Salvar compra
          </button>
        </form>
      </Modal>

      <Modal
        open={goalModalOpen}
        title={`Nova meta de viagem (${selectedCurrency?.code ?? ''})`}
        onClose={() => setGoalModalOpen(false)}
      >
        <form className="form-stack" onSubmit={handleSaveGoal}>
          <div className="field">
            <label>Nome da viagem</label>
            <input
              className="input"
              placeholder="Ex.: Viagem Europa"
              value={goalName}
              onChange={(e) => setGoalName(e.target.value)}
              required
            />
          </div>
          <div className="field-row">
            <div className="field">
              <label>Valor alvo ({selectedCurrency?.symbol})</label>
              <input
                className="input input-money"
                inputMode="decimal"
                placeholder="Ex.: 2500,00"
                value={goalAmount}
                onChange={(e) => setGoalAmount(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Data desejada</label>
              <input
                className="input"
                type="date"
                value={goalDate}
                onChange={(e) => setGoalDate(e.target.value)}
                required
              />
            </div>
          </div>
          <button type="submit" className="btn btn-primary mt-1">
            Salvar meta
          </button>
        </form>
      </Modal>

      <Modal
        open={efModalOpen}
        title="Reserva de Emergência"
        onClose={() => setEfModalOpen(false)}
      >
        <form className="form-stack" onSubmit={handleSaveEmergencyFund}>
          <div className="field">
            <label htmlFor="ef-modal-current">Quanto já tenho guardado ({efCurrency})</label>
            <input
              id="ef-modal-current"
              className="input input-money"
              inputMode="decimal"
              placeholder="0,00"
              value={efCurrent}
              onChange={(e) => setEfCurrent(e.target.value)}
            />
          </div>

          <div className="field">
            <label>Gastos essenciais mensais (R$)</label>
            <div className="subtabs" style={{ marginBottom: 8 }}>
              <button
                type="button"
                className={`subtab-btn ${efSource === 'fixed_and_extras' ? 'active' : ''}`}
                onClick={() => setEfSource('fixed_and_extras')}
              >
                Fixas + extras
              </button>
              <button
                type="button"
                className={`subtab-btn ${efSource === 'manual' ? 'active' : ''}`}
                onClick={() => setEfSource('manual')}
              >
                Digitar total
              </button>
            </div>

            {efSource === 'fixed_and_extras' ? (
              <div className="form-stack" style={{ gap: 10 }}>
                <div
                  className="card card-compact form-stack"
                  style={{ background: 'var(--surface-2)', boxShadow: 'none', gap: 6 }}
                >
                  <span className="text-xs text-muted">
                    Despesas fixas cadastradas (puxadas sem duplicar):
                  </span>
                  {efDraftPreviewSummary.essentialsBreakdown.fixedItems.length === 0 ? (
                    <span className="text-xs text-muted">
                      Nenhuma despesa fixa ativa em <em>Lançamentos → Fixas</em> ainda. Você pode adicionar extras abaixo ou digitar o total.
                    </span>
                  ) : (
                    efDraftPreviewSummary.essentialsBreakdown.fixedItems.map(({ rule, included }) => (
                      <label
                        key={rule.id}
                        className="row-between text-xs"
                        style={{ cursor: 'pointer', gap: 8 }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <input
                            type="checkbox"
                            checked={included}
                            onChange={() => toggleEfFixedRule(rule.id)}
                          />
                          <span>
                            {rule.description} <span className="text-muted">({rule.category})</span>
                          </span>
                        </span>
                        <strong className={`font-mono-num ${!included ? 'text-muted' : ''}`}>
                          {formatBRL(rule.amountCents)}
                        </strong>
                      </label>
                    ))
                  )}
                </div>

                <div
                  className="card card-compact form-stack"
                  style={{ background: 'var(--surface-2)', boxShadow: 'none', gap: 8 }}
                >
                  <span className="text-xs text-muted">
                    Somar gastos extras essenciais (ex.: mercado, farmácia):
                  </span>
                  {efExtraItems.map((item) => (
                    <div key={item.id} className="row-between text-xs" style={{ gap: 8 }}>
                      <span>{item.name}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <strong className="font-mono-num">{formatBRL(item.amountCents)}</strong>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          aria-label={`Remover ${item.name}`}
                          onClick={() => handleRemoveEfExtraItem(item.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                  <div className="row-wrap" style={{ gap: 6 }}>
                    <input
                      className="input"
                      style={{ flex: '1 1 140px', padding: '6px 10px', fontSize: 12 }}
                      placeholder="Ex.: Mercado, Farmácia"
                      value={efNewExtraName}
                      onChange={(e) => setEfNewExtraName(e.target.value)}
                    />
                    <input
                      className="input input-money"
                      style={{ width: 120, padding: '6px 10px', fontSize: 12 }}
                      inputMode="decimal"
                      placeholder="Valor R$"
                      value={efNewExtraAmount}
                      onChange={(e) => setEfNewExtraAmount(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={handleAddEfExtraItem}
                    >
                      <Plus size={13} /> Adicionar
                    </button>
                  </div>
                </div>
              </div>
            ) : efSource === 'manual' ? (
              <div className="field">
                <label htmlFor="ef-modal-manual-monthly">Total mensal de gastos essenciais (R$)</label>
                <input
                  id="ef-modal-manual-monthly"
                  className="input input-money"
                  inputMode="decimal"
                  placeholder="Ex.: 2000,00"
                  value={efManualMonthly}
                  onChange={(e) => setEfManualMonthly(e.target.value)}
                />
              </div>
            ) : (
              <div className="text-xs text-muted">
                Usando modo legado por <strong>categorias</strong> (editável em <em>Avançado</em> abaixo).
              </div>
            )}
          </div>

          <div className="field">
            <label>Meses da reserva</label>
            <div className="row-wrap" style={{ gap: 8 }}>
              <button
                type="button"
                className={`btn btn-sm ${efMonthsPreset === '3' ? 'btn-primary' : ''}`}
                onClick={() => setEfMonthsPreset('3')}
              >
                3 meses
              </button>
              <button
                type="button"
                className={`btn btn-sm ${efMonthsPreset === '6' ? 'btn-primary' : ''}`}
                onClick={() => setEfMonthsPreset('6')}
              >
                6 meses
              </button>
              <button
                type="button"
                className={`btn btn-sm ${efMonthsPreset === '12' ? 'btn-primary' : ''}`}
                onClick={() => setEfMonthsPreset('12')}
              >
                12 meses
              </button>
              <button
                type="button"
                className={`btn btn-sm ${efMonthsPreset === 'custom' ? 'btn-primary' : ''}`}
                onClick={() => setEfMonthsPreset('custom')}
              >
                Outro
              </button>
            </div>
            {efMonthsPreset === 'custom' && (
              <div style={{ marginTop: 8, maxWidth: 180 }}>
                <input
                  className="input input-money"
                  type="number"
                  min={1}
                  max={60}
                  step={1}
                  aria-label="Número personalizado de meses"
                  placeholder="Ex.: 5"
                  value={efCustomMonths}
                  onChange={(e) => setEfCustomMonths(e.target.value)}
                />
              </div>
            )}
          </div>

          <div
            className="card card-compact"
            style={{ background: 'var(--surface-2)', boxShadow: 'none' }}
          >
            {efDraftPreviewSummary.essentialMonthlyBrlCents > 0 ? (
              <div className="text-sm">
                Meta:{' '}
                <strong className="font-mono-num">
                  {formatBRL(efDraftPreviewSummary.essentialMonthlyBrlCents)}
                </strong>{' '}
                × <strong>{efDraftTargetMonths}</strong> ={' '}
                <strong className="font-mono-num text-positive">
                  {formatBRL(efDraftPreviewSummary.targetBrlCents)}
                </strong>
                {efDraftPreviewSummary.isForeign && !efDraftPreviewSummary.missingRate && (
                  <div className="text-xs text-muted mt-1">
                    Equivalente: {formatCurrency(efDraftPreviewSummary.targetNativeCents, efDraftPreviewSummary.symbol)}
                  </div>
                )}
              </div>
            ) : (
              <div className="text-xs text-muted">
                Informe seus gastos essenciais acima para calcular a meta automaticamente.
              </div>
            )}
          </div>

          <div className="field">
            <label htmlFor="ef-modal-monthly-save">Quanto vou guardar por mês (R$)</label>
            <input
              id="ef-modal-monthly-save"
              className="input input-money"
              inputMode="decimal"
              placeholder="Ex.: 1500,00"
              value={efModalMonthlySave}
              onChange={(e) => setEfModalMonthlySave(e.target.value)}
            />
            <div className="text-xs text-muted mt-1">
              {efDraftPreviewSummary.plannedMonthsToComplete === 0
                ? 'Meta atingida!'
                : efDraftPreviewSummary.plannedMonthsToComplete !== null
                  ? `Prazo: ${efDraftPreviewSummary.plannedMonthsToComplete} ${
                      efDraftPreviewSummary.plannedMonthsToComplete === 1 ? 'mês' : 'meses'
                    }${
                      efDraftPreviewSummary.plannedCompletionMonth
                        ? ` (previsão: ${formatMonthLabel(efDraftPreviewSummary.plannedCompletionMonth)})`
                        : ''
                    }`
                  : 'Informe um valor mensal para ver o prazo.'}
            </div>
            {efDraftPreviewSummary.suggestedMonthlyContributionBrlCents !== null &&
              efDraftPreviewSummary.suggestedMonthlyContributionBrlCents > 0 && (
                <div style={{ marginTop: 6 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      setEfModalMonthlySave(
                        formatCentsForInput(
                          efDraftPreviewSummary.suggestedMonthlyContributionBrlCents ?? 0,
                        ),
                      )
                    }
                  >
                    Usar sugestão pelo salário (
                    {formatBRL(efDraftPreviewSummary.suggestedMonthlyContributionBrlCents)}/mês)
                  </button>
                </div>
              )}
          </div>

          {/* Avançado do modal (recolhido por padrão) */}
          <div>
            <button
              type="button"
              className="btn btn-sm"
              aria-expanded={efShowAdvancedModal}
              onClick={() => setEfShowAdvancedModal((v) => !v)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              {efShowAdvancedModal ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              Avançado
            </button>

            {efShowAdvancedModal && (
              <div className="form-stack mt-2" style={{ gap: 12 }}>
                <div className="alert alert-lilac" style={{ fontSize: 12 }}>
                  <span>{CVM_EMERGENCY_NOTE}</span>
                </div>

                <div className="field-row">
                  <div className="field">
                    <label>Moeda</label>
                    <select
                      className="select"
                      value={efCurrency}
                      onChange={(e) => setEfCurrency(e.target.value)}
                    >
                      <option value="BRL">BRL (R$)</option>
                      {currencies.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code} ({c.symbol})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Onde está guardada</label>
                    <input
                      className="input"
                      placeholder="Ex.: Tesouro Selic, Caixinha CDI"
                      value={efLocation}
                      onChange={(e) => setEfLocation(e.target.value)}
                    />
                  </div>
                </div>

                <div className="field-row">
                  <div className="field">
                    <label>Tipo de rendimento (estimativa)</label>
                    <select
                      className="select"
                      value={efYieldMode}
                      onChange={(e) => setEfYieldMode(e.target.value as EmergencyFundYieldMode)}
                    >
                      <option value="cdi">% do CDI</option>
                      <option value="annual">% ao ano</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>{efYieldMode === 'cdi' ? 'Percentual do CDI (%)' : 'Taxa ao ano (%)'}</label>
                    <input
                      className="input input-money"
                      inputMode="decimal"
                      placeholder={efYieldMode === 'cdi' ? '100' : '10,5'}
                      value={efYieldRate}
                      onChange={(e) => setEfYieldRate(e.target.value)}
                    />
                  </div>
                </div>

                <div className="field-row">
                  {efYieldMode === 'cdi' ? (
                    <div className="field">
                      <label>CDI anual de referência (%)</label>
                      <input
                        className="input input-money"
                        inputMode="decimal"
                        value={efCdiRef}
                        onChange={(e) => setEfCdiRef(e.target.value)}
                      />
                    </div>
                  ) : (
                    <div />
                  )}
                  <div className="field">
                    <label>Prazo desejado (opcional)</label>
                    <input
                      className="input"
                      type="date"
                      value={efTargetDate}
                      onChange={(e) => setEfTargetDate(e.target.value)}
                    />
                  </div>
                </div>

                <div className="field">
                  <label>Sugestão opcional pelo salário (não altera a meta)</label>
                  <div
                    className="card card-compact form-stack"
                    style={{ background: 'var(--surface-2)', boxShadow: 'none', gap: 8 }}
                  >
                    {efDraftPreviewSummary.salaryBase.source === 'transactions' ? (
                      <div className="text-xs">
                        Média de <strong>{efDraftPreviewSummary.salaryBase.monthsCount} mês(es)</strong> (sem 13º e férias):{' '}
                        <strong className="font-mono-num text-positive">
                          {formatBRL(efDraftPreviewSummary.salaryBase.averageMonthlyCents)}/mês
                        </strong>
                      </div>
                    ) : efDraftPreviewSummary.salaryBase.source === 'recurring_fallback' ? (
                      <div className="text-xs">
                        Receita fixa da categoria <strong>Salário</strong>:{' '}
                        <strong className="font-mono-num text-positive">
                          {formatBRL(efDraftPreviewSummary.salaryBase.averageMonthlyCents)}/mês
                        </strong>
                      </div>
                    ) : (
                      <div className="text-xs text-muted">
                        Nenhum lançamento na categoria <strong>Salário</strong> ainda.
                      </div>
                    )}

                    {efDraftPreviewSummary.salaryBase.regularItems.length > 0 && (
                      <div className="form-stack" style={{ gap: 4 }}>
                        <span className="text-xs text-muted">Incluídos na média:</span>
                        {efDraftPreviewSummary.salaryBase.regularItems.map(({ tx, excluded }) => (
                          <label
                            key={tx.id}
                            className="row-between text-xs"
                            style={{ cursor: 'pointer', gap: 8 }}
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <input
                                type="checkbox"
                                checked={!excluded}
                                onChange={() => toggleEfSalaryTx(tx.id)}
                              />
                              <span>
                                {tx.description} ({formatDateBR(tx.date)})
                              </span>
                            </span>
                            <strong className={`font-mono-num ${excluded ? 'text-muted' : ''}`}>
                              {formatBRL(tx.amountCents)}
                            </strong>
                          </label>
                        ))}
                      </div>
                    )}

                    {efDraftPreviewSummary.salaryBase.specialItems.length > 0 && (
                      <div className="form-stack" style={{ gap: 4, paddingTop: 6, borderTop: '1px solid var(--border)' }}>
                        <span className="text-xs text-muted">
                          Separados automaticamente (fora da média):
                        </span>
                        {efDraftPreviewSummary.salaryBase.specialItems.map(({ tx, tag }) => (
                          <div key={tx.id} className="row-between text-xs" style={{ gap: 8 }}>
                            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span className={`badge ${tag === 'thirteenth' ? 'badge-yellow' : 'badge-lilac'}`}>
                                {tag === 'thirteenth' ? '13º' : 'Férias'}
                              </span>
                              <span>
                                {tx.description} ({formatDateBR(tx.date)})
                              </span>
                            </span>
                            <span className="font-mono-num text-muted">{formatBRL(tx.amountCents)}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="field" style={{ maxWidth: 220, marginTop: 4 }}>
                      <label htmlFor="ef-salary-adjustment">Ajuste na média (R$, + ou −)</label>
                      <input
                        id="ef-salary-adjustment"
                        className="input input-money"
                        inputMode="decimal"
                        placeholder="Ex.: 200,00 ou -150,00"
                        value={efSalaryAdjustment}
                        onChange={(e) => setEfSalaryAdjustment(e.target.value)}
                      />
                    </div>

                    <div className="field">
                      <label>% da sobra sugerido</label>
                      <div className="row-wrap" style={{ gap: 6 }}>
                        {EMERGENCY_SURPLUS_PRESETS.map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            aria-pressed={efSurplusPct === pct}
                            className={`btn btn-sm ${efSurplusPct === pct ? 'btn-primary' : ''}`}
                            onClick={() => setEfSurplusPct(pct)}
                          >
                            {pct}%
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="field">
                  <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <label style={{ marginBottom: 0 }}>Modo alternativo por categorias (legado)</label>
                    <button
                      type="button"
                      className={`btn btn-sm ${efSource === 'categories' ? 'btn-primary' : ''}`}
                      onClick={() =>
                        setEfSource((s) => (s === 'categories' ? 'fixed_and_extras' : 'categories'))
                      }
                    >
                      {efSource === 'categories' ? 'Desativar categorias' : 'Usar categorias'}
                    </button>
                  </div>
                  {efSource === 'categories' && (
                    <div className="row-wrap mt-2" style={{ gap: 6 }}>
                      {efCategoryOptions.map((cat) => {
                        const selected = efCategories.includes(cat);
                        const amount = efCategoryAmountMap.get(cat) ?? 0;
                        return (
                          <button
                            key={cat}
                            type="button"
                            aria-pressed={selected}
                            className={`btn btn-sm ${selected ? 'btn-primary' : ''}`}
                            onClick={() => toggleEfCategory(cat)}
                          >
                            {cat}
                            {amount > 0 ? ` (${formatBRL(amount)})` : ''}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {efDraftPreviewSummary.essentialMonthlyBrlCents === 0 && (
                  <div className="field">
                    <label>Meta fixa opcional ({efCurrency})</label>
                    <input
                      className="input input-money"
                      inputMode="decimal"
                      placeholder="Ex.: 20000,00"
                      value={efTarget}
                      onChange={(e) => setEfTarget(e.target.value)}
                    />
                  </div>
                )}

                <div className="text-xs text-muted">
                  O rendimento é apenas estimativa. O salário <strong>não</strong> entra na meta. Esta reserva fica <strong>fora das porcentagens da estratégia</strong> e <strong>não é somada às outras caixinhas</strong>.
                </div>
              </div>
            )}
          </div>

          <button type="submit" className="btn btn-primary mt-1">
            Salvar Reserva de Emergência
          </button>
        </form>
      </Modal>
    </div>
  );
}
