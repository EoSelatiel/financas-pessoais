import {
  AlertTriangle,
  BarChart3,
  Info,
  Pencil,
  Plus,
  RefreshCw,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { HelpCardButton, HelpTerm } from './HelpTooltip';
import { Modal } from './Modal';
import { StockCompareModal } from './StockCompareModal';
import {
  bulkSaveInvestmentAssets,
  deleteInvestmentAsset,
  saveInvestmentAsset,
} from '../db/actions';
import {
  assetToStockItem,
  isStockTrackableAsset,
  stockItemToAsset,
} from '../domain/assetUnification';
import {
  formatBRL,
  formatCentsForInput,
  formatPercent,
  generateId,
  parseMoneyInputToCents,
} from '../domain/money';
import {
  applySplitAdjustment,
  createDefaultStockAssistantConfig,
  rankStocksForMonth,
  type RankedStockEntry,
} from '../domain/stocks';
import { fetchBrapiAssetProfile, fetchBrapiQuote } from '../services/brapiQuote';
import type {
  AssetFieldOrigin,
  AssetOriginFieldKey,
  BucketKey,
  InvestmentAsset,
  StockAnnualDividend,
  StockAssistantConfig,
  StockAssistantItem,
  StockRankingWeights,
  StrategyBucket,
} from '../domain/types';

const B3_TICKER_RE = /^[A-Z]{4}\d{1,2}$/;

const ORIGIN_FIELD_LABELS: Record<AssetOriginFieldKey, string> = {
  name: 'Nome',
  price: 'Preço',
  annualDividends: 'Dividendos anuais',
  ttm: 'Total 12m',
  paymentsPerYear: 'Pag./ano',
  lpa: 'LPA',
  vpa: 'VPA',
  pvp: 'P/VP',
  roe: 'ROE',
  debt: 'Dívida',
};

function FieldOriginBadge({ origin }: { origin: AssetFieldOrigin }) {
  return origin === 'auto' ? (
    <span className="badge badge-green" style={{ fontSize: 10, marginLeft: 6 }}>
      Automático
    </span>
  ) : (
    <span className="badge" style={{ fontSize: 10, marginLeft: 6, opacity: 0.85 }}>
      Manual
    </span>
  );
}

interface StockAssistantPanelProps {
  assets: InvestmentAsset[];
  buckets: StrategyBucket[];
  config: StockAssistantConfig | null | undefined;
  brapiToken?: string | null;
  suggestedBudgetCents: number;
  pendingDuplicatesCount?: number;
  onOpenDuplicates?: () => void;
  onChangeMeta: (meta: {
    defaultMinYieldPercent: number;
    weights: StockRankingWeights;
  }) => Promise<void>;
  onNotify: (msg: string) => void;
}

const STOCK_ASSET_TYPES = ['Ação', 'FII', 'ETF', 'BDR'] as const;

type StockFilterMode = 'all' | 'portfolio' | 'watching';

function getLastFiveYears(): number[] {
  const currentYear = new Date().getFullYear();
  return [currentYear - 4, currentYear - 3, currentYear - 2, currentYear - 1, currentYear];
}

function formatDateTimeBR(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

export function StockAssistantPanel({
  assets,
  buckets,
  config,
  brapiToken,
  suggestedBudgetCents,
  pendingDuplicatesCount = 0,
  onOpenDuplicates,
  onChangeMeta,
  onNotify,
}: StockAssistantPanelProps) {
  const safeConfig = useMemo(
    () => config ?? createDefaultStockAssistantConfig(),
    [config],
  );
  const yearsList = useMemo(() => getLastFiveYears(), []);

  // Fonte única de verdade: ativos rastreáveis diretamente de `db.investmentAssets`
  const stockItems = useMemo<StockAssistantItem[]>(
    () => assets.filter(isStockTrackableAsset).map(assetToStockItem),
    [assets],
  );

  const assetById = useMemo(
    () => new Map(assets.map((a) => [a.id, a])),
    [assets],
  );

  const bucketNameMap = useMemo(
    () => new Map(buckets.map((b) => [b.key, b.name])),
    [buckets],
  );

  const [tableFilter, setTableFilter] = useState<StockFilterMode>('all');

  const [budgetInput, setBudgetInput] = useState(() =>
    suggestedBudgetCents > 0 ? formatCentsForInput(suggestedBudgetCents) : '',
  );
  const [budgetEditedManually, setBudgetEditedManually] = useState(false);

  useEffect(() => {
    if (!budgetEditedManually) {
      setBudgetInput(suggestedBudgetCents > 0 ? formatCentsForInput(suggestedBudgetCents) : '');
    }
  }, [suggestedBudgetCents, budgetEditedManually]);

  const [defaultYieldInput, setDefaultYieldInput] = useState(() =>
    String(safeConfig.defaultMinYieldPercent).replace('.', ','),
  );
  const [weightInputs, setWeightInputs] = useState(() => ({
    margin: String(safeConfig.weights.margin),
    yield: String(safeConfig.weights.yield),
    levelCost: String(safeConfig.weights.levelCost),
    concentration: String(safeConfig.weights.concentration),
  }));

  useEffect(() => {
    setDefaultYieldInput(String(safeConfig.defaultMinYieldPercent).replace('.', ','));
    setWeightInputs({
      margin: String(safeConfig.weights.margin),
      yield: String(safeConfig.weights.yield),
      levelCost: String(safeConfig.weights.levelCost),
      concentration: String(safeConfig.weights.concentration),
    });
  }, [
    safeConfig.defaultMinYieldPercent,
    safeConfig.weights.margin,
    safeConfig.weights.yield,
    safeConfig.weights.levelCost,
    safeConfig.weights.concentration,
  ]);

  const [refreshingAll, setRefreshingAll] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);

  // Modal de nova / editar ação
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<StockAssistantItem | null>(null);
  const [formTicker, setFormTicker] = useState('');
  const [formName, setFormName] = useState('');
  const [formBucket, setFormBucket] = useState<BucketKey>('risk');
  const [formAssetType, setFormAssetType] = useState<string>('Ação');
  const [formQty, setFormQty] = useState('0');
  const [formPrice, setFormPrice] = useState('');
  const [formPriceSource, setFormPriceSource] = useState<'brapi' | 'manual'>('manual');
  const [formPriceUpdatedAt, setFormPriceUpdatedAt] = useState<string | null>(null);
  const [formFetchingQuote, setFormFetchingQuote] = useState(false);
  const [formYearDivs, setFormYearDivs] = useState<Record<number, string>>({});
  const [formSplitFactor, setFormSplitFactor] = useState('');
  const [formSplitUpToYear, setFormSplitUpToYear] = useState(() => String(yearsList[3]));
  const [formTtm, setFormTtm] = useState('');
  const [formPaymentsPerYear, setFormPaymentsPerYear] = useState('4');
  const [formMinYield, setFormMinYield] = useState('');
  const [formManualCeiling, setFormManualCeiling] = useState('');
  const [formTargetLevel, setFormTargetLevel] = useState('');
  const [formLpa, setFormLpa] = useState('');
  const [formVpa, setFormVpa] = useState('');
  const [formPvp, setFormPvp] = useState('');
  const [formRoe, setFormRoe] = useState('');
  const [formDebt, setFormDebt] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formFieldOrigins, setFormFieldOrigins] = useState<
    Partial<Record<AssetOriginFieldKey, AssetFieldOrigin>>
  >({});
  const [formLookupStatus, setFormLookupStatus] = useState<{
    kind: 'idle' | 'loading' | 'success' | 'warning' | 'error';
    message: string;
  }>({ kind: 'idle', message: '' });
  const manuallyTouchedRef = useRef<Set<AssetOriginFieldKey>>(new Set());
  const lastAutoFetchedTickerRef = useRef<string>('');
  const lookupAbortRef = useRef<AbortController | null>(null);

  function getFieldOrigin(key: AssetOriginFieldKey): AssetFieldOrigin {
    return formFieldOrigins[key] === 'auto' ? 'auto' : 'manual';
  }

  function markFieldManual(key: AssetOriginFieldKey) {
    manuallyTouchedRef.current.add(key);
    setFormFieldOrigins((prev) => (prev[key] === 'manual' ? prev : { ...prev, [key]: 'manual' }));
  }

  // Modal rápido de preço manual
  const [manualPriceItem, setManualPriceItem] = useState<StockAssistantItem | null>(null);
  const [quickPriceInput, setQuickPriceInput] = useState('');

  // Pop-up "Comparar ações"
  const [compareOpen, setCompareOpen] = useState(false);

  const budgetCents = parseMoneyInputToCents(budgetInput);

  const effectiveConfig = useMemo<StockAssistantConfig>(() => {
    const defYield = Number(defaultYieldInput.replace(',', '.'));
    return {
      defaultMinYieldPercent: Number.isFinite(defYield) && defYield > 0 ? defYield : 6,
      weights: {
        margin: Math.max(0, Number(weightInputs.margin.replace(',', '.')) || 0),
        yield: Math.max(0, Number(weightInputs.yield.replace(',', '.')) || 0),
        levelCost: Math.max(0, Number(weightInputs.levelCost.replace(',', '.')) || 0),
        concentration: Math.max(0, Number(weightInputs.concentration.replace(',', '.')) || 0),
      },
      items: stockItems,
    };
  }, [defaultYieldInput, weightInputs, stockItems]);

  const ranking = useMemo(
    () => rankStocksForMonth(effectiveConfig, budgetCents),
    [effectiveConfig, budgetCents],
  );

  const filteredTableEvaluated = useMemo(() => {
    if (tableFilter === 'portfolio') return ranking.portfolioEvaluated;
    if (tableFilter === 'watching') return ranking.watchingEvaluated;
    return ranking.allEvaluated;
  }, [ranking, tableFilter]);

  async function persistMeta() {
    await onChangeMeta({
      defaultMinYieldPercent: effectiveConfig.defaultMinYieldPercent,
      weights: effectiveConfig.weights,
    });
  }

  function openCreateModal() {
    setEditingItem(null);
    setFormTicker('');
    setFormName('');
    setFormBucket('risk');
    setFormAssetType('Ação');
    setFormQty('0');
    setFormPrice('');
    setFormPriceSource('manual');
    setFormPriceUpdatedAt(null);
    setFormYearDivs({});
    setFormSplitFactor('');
    setFormSplitUpToYear(String(yearsList[3]));
    setFormTtm('');
    setFormPaymentsPerYear('4');
    setFormMinYield('');
    setFormManualCeiling('');
    setFormTargetLevel('');
    setFormLpa('');
    setFormVpa('');
    setFormPvp('');
    setFormRoe('');
    setFormDebt('');
    setFormNotes('');
    setFormFieldOrigins({});
    setFormLookupStatus({ kind: 'idle', message: '' });
    manuallyTouchedRef.current = new Set();
    lastAutoFetchedTickerRef.current = '';
    setModalOpen(true);
  }

  function openEditModal(item: StockAssistantItem) {
    const divMap: Record<number, string> = {};
    for (const d of item.annualDividends) {
      divMap[d.year] = formatCentsForInput(d.totalPerShareCents);
    }
    const existing = assetById.get(item.id);
    setEditingItem(item);
    setFormTicker(item.ticker);
    setFormName(existing?.name ?? item.name ?? '');
    setFormBucket(existing?.bucketKey ?? item.bucketKey ?? 'risk');
    setFormAssetType(existing?.assetType ?? item.assetType ?? 'Ação');
    setFormQty(String(item.quantity));
    setFormPrice(item.currentPriceCents > 0 ? formatCentsForInput(item.currentPriceCents) : '');
    setFormPriceSource(item.priceSource);
    setFormPriceUpdatedAt(item.priceUpdatedAt);
    setFormYearDivs(divMap);
    setFormSplitFactor('');
    setFormSplitUpToYear(String(yearsList[3]));
    setFormTtm(item.ttmDividendPerShareCents > 0 ? formatCentsForInput(item.ttmDividendPerShareCents) : '');
    setFormPaymentsPerYear(item.paymentsPerYear > 0 ? String(item.paymentsPerYear) : '');
    setFormMinYield(
      item.minYieldPercent !== undefined ? String(item.minYieldPercent).replace('.', ',') : '',
    );
    setFormManualCeiling(
      item.manualCeilingCents !== undefined ? formatCentsForInput(item.manualCeilingCents) : '',
    );
    setFormTargetLevel(
      item.targetLevelOverride !== undefined ? String(item.targetLevelOverride) : '',
    );
    setFormLpa(item.lpaCents !== undefined ? formatCentsForInput(item.lpaCents) : '');
    setFormVpa(item.vpaCents !== undefined ? formatCentsForInput(item.vpaCents) : '');
    setFormPvp(item.pvp !== undefined ? String(item.pvp).replace('.', ',') : '');
    setFormRoe(item.roePercent !== undefined ? String(item.roePercent).replace('.', ',') : '');
    setFormDebt(item.debtIndicator ?? '');
    setFormNotes(existing?.notes ?? item.notes ?? '');
    setFormFieldOrigins(
      item.fieldOrigins
        ? { ...item.fieldOrigins }
        : item.priceSource === 'brapi'
          ? { price: 'auto' }
          : {},
    );
    setFormLookupStatus({ kind: 'idle', message: '' });
    manuallyTouchedRef.current = new Set();
    lastAutoFetchedTickerRef.current = item.ticker;
    setModalOpen(true);
  }

  async function runAssetProfileLookup(ticker: string, isManualTrigger: boolean) {
    const cleanTicker = ticker.trim().toUpperCase();
    if (!cleanTicker) {
      if (isManualTrigger) {
        onNotify('Informe o ticker da ação (ex.: BBAS3).');
      }
      return;
    }

    lookupAbortRef.current?.abort();
    const controller = new AbortController();
    lookupAbortRef.current = controller;

    setFormFetchingQuote(true);
    setFormLookupStatus({
      kind: 'loading',
      message: `Buscando dados de ${cleanTicker} na brapi.dev...`,
    });

    try {
      const res = await fetchBrapiAssetProfile(cleanTicker, brapiToken, {
        signal: controller.signal,
        yearsWindow: yearsList,
      });
      if (controller.signal.aborted) return;

      if (!res.ok) {
        setFormLookupStatus({
          kind: 'error',
          message: res.error ?? 'Não foi possível consultar a brapi.dev. Preencha manualmente.',
        });
        if (isManualTrigger && res.error) {
          onNotify(res.error);
        }
        return;
      }

      const canApply = (k: AssetOriginFieldKey) =>
        isManualTrigger || !manuallyTouchedRef.current.has(k);
      const nextOrigins: Partial<Record<AssetOriginFieldKey, AssetFieldOrigin>> = {};
      const appliedLabels: string[] = [];

      if (res.name && canApply('name')) {
        setFormName(res.name);
        nextOrigins.name = 'auto';
        appliedLabels.push(ORIGIN_FIELD_LABELS.name);
      }
      if (res.priceCents !== undefined && canApply('price')) {
        setFormPrice(formatCentsForInput(res.priceCents));
        setFormPriceSource('brapi');
        setFormPriceUpdatedAt(res.fetchedAt ?? new Date().toISOString());
        nextOrigins.price = 'auto';
        appliedLabels.push(ORIGIN_FIELD_LABELS.price);
      }
      if (res.annualDividends && res.annualDividends.length > 0 && canApply('annualDividends')) {
        const divMap: Record<number, string> = {};
        for (const d of res.annualDividends) {
          divMap[d.year] = formatCentsForInput(d.totalPerShareCents);
        }
        setFormYearDivs(divMap);
        nextOrigins.annualDividends = 'auto';
        appliedLabels.push(ORIGIN_FIELD_LABELS.annualDividends);
      }
      if (res.ttmDividendPerShareCents !== undefined && canApply('ttm')) {
        setFormTtm(formatCentsForInput(res.ttmDividendPerShareCents));
        nextOrigins.ttm = 'auto';
        appliedLabels.push(ORIGIN_FIELD_LABELS.ttm);
      }
      if (res.paymentsPerYear !== undefined && canApply('paymentsPerYear')) {
        setFormPaymentsPerYear(String(res.paymentsPerYear));
        nextOrigins.paymentsPerYear = 'auto';
        appliedLabels.push(ORIGIN_FIELD_LABELS.paymentsPerYear);
      }
      if (res.lpaCents !== undefined && canApply('lpa')) {
        setFormLpa(
          `${res.lpaCents < 0 ? '-' : ''}${formatCentsForInput(Math.abs(res.lpaCents))}`,
        );
        nextOrigins.lpa = 'auto';
        appliedLabels.push(ORIGIN_FIELD_LABELS.lpa);
      }
      if (res.vpaCents !== undefined && canApply('vpa')) {
        setFormVpa(
          `${res.vpaCents < 0 ? '-' : ''}${formatCentsForInput(Math.abs(res.vpaCents))}`,
        );
        nextOrigins.vpa = 'auto';
        appliedLabels.push(ORIGIN_FIELD_LABELS.vpa);
      }
      if (res.pvp !== undefined && canApply('pvp')) {
        setFormPvp(String(res.pvp).replace('.', ','));
        nextOrigins.pvp = 'auto';
        appliedLabels.push(ORIGIN_FIELD_LABELS.pvp);
      }
      if (res.roePercent !== undefined && canApply('roe')) {
        setFormRoe(String(res.roePercent).replace('.', ','));
        nextOrigins.roe = 'auto';
        appliedLabels.push(ORIGIN_FIELD_LABELS.roe);
      }
      if (res.debtIndicator && canApply('debt')) {
        setFormDebt(res.debtIndicator);
        nextOrigins.debt = 'auto';
        appliedLabels.push(ORIGIN_FIELD_LABELS.debt);
      }

      if (Object.keys(nextOrigins).length > 0) {
        setFormFieldOrigins((prev) => ({ ...prev, ...nextOrigins }));
      }

      const summary =
        appliedLabels.length > 0
          ? `Automático: ${appliedLabels.join(', ')}.`
          : 'Nenhum campo atualizado.';
      const fullMsg = res.planNote ? `${summary} ${res.planNote}` : summary;
      setFormLookupStatus({
        kind: res.planNote ? 'warning' : 'success',
        message: fullMsg,
      });
      if (isManualTrigger) {
        onNotify(fullMsg);
      }
    } finally {
      if (!controller.signal.aborted) {
        setFormFetchingQuote(false);
      }
    }
  }

  // Busca automática (debounced 550ms) ao digitar ticker B3 em "Nova ação"
  useEffect(() => {
    if (!modalOpen || editingItem) return;
    if (!brapiToken?.trim()) return;
    const clean = formTicker.trim().toUpperCase();
    if (!B3_TICKER_RE.test(clean)) return;
    if (lastAutoFetchedTickerRef.current === clean) return;

    const timer = window.setTimeout(() => {
      lastAutoFetchedTickerRef.current = clean;
      void runAssetProfileLookup(clean, false);
    }, 550);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalOpen, editingItem, formTicker, brapiToken]);

  async function handleFetchQuoteInModal() {
    lastAutoFetchedTickerRef.current = formTicker.trim().toUpperCase();
    await runAssetProfileLookup(formTicker, true);
  }

  function handleApplySplitInModal() {
    const factor = Number(formSplitFactor.replace(',', '.'));
    const upTo = Number(formSplitUpToYear);
    if (!Number.isFinite(factor) || factor <= 0 || factor === 1) {
      onNotify('Informe um fator de desdobramento válido (ex.: 2 para 2:1).');
      return;
    }
    const list: StockAnnualDividend[] = [];
    for (const y of yearsList) {
      const raw = formYearDivs[y]?.trim();
      if (!raw) continue;
      list.push({ year: y, totalPerShareCents: parseMoneyInputToCents(raw) });
    }
    const adjusted = applySplitAdjustment(list, factor, upTo);
    const nextMap: Record<number, string> = { ...formYearDivs };
    for (const d of adjusted) {
      nextMap[d.year] = formatCentsForInput(d.totalPerShareCents);
    }
    setFormYearDivs(nextMap);
    markFieldManual('annualDividends');
    onNotify(`Dividendos até ${upTo} ajustados pelo fator ${factor}.`);
  }

  async function handleSaveStock(e: React.FormEvent) {
    e.preventDefault();
    const ticker = formTicker.trim().toUpperCase();
    if (!ticker) {
      onNotify('Informe o ticker da ação (ex.: BBAS3).');
      return;
    }
    const annualDividends: StockAnnualDividend[] = [];
    for (const y of yearsList) {
      const raw = formYearDivs[y]?.trim();
      if (!raw) continue;
      annualDividends.push({
        year: y,
        totalPerShareCents: parseMoneyInputToCents(raw),
      });
    }

    const quantity = Math.max(0, Math.floor(Number(formQty) || 0));
    const priceCents = parseMoneyInputToCents(formPrice);
    const minYieldParsed = formMinYield.trim()
      ? Number(formMinYield.replace(',', '.'))
      : undefined;
    const pvpParsed = formPvp.trim() ? Number(formPvp.replace(',', '.')) : undefined;
    const roeParsed = formRoe.trim() ? Number(formRoe.replace(',', '.')) : undefined;
    const targetLevelParsed = formTargetLevel.trim()
      ? Math.max(1, Math.round(Number(formTargetLevel)))
      : undefined;
    const lpaTrim = formLpa.trim();
    const lpaCents = lpaTrim
      ? (lpaTrim.startsWith('-') ? -1 : 1) * Math.abs(parseMoneyInputToCents(lpaTrim))
      : undefined;
    const vpaTrim = formVpa.trim();
    const vpaCents = vpaTrim
      ? (vpaTrim.startsWith('-') ? -1 : 1) * Math.abs(parseMoneyInputToCents(vpaTrim))
      : undefined;

    const nowIso = new Date().toISOString();
    await saveInvestmentAsset({
      id: editingItem?.id ?? generateId('ast'),
      bucketKey: formBucket,
      name: formName.trim() || ticker,
      assetType: formAssetType,
      ticker,
      quantity,
      unitPriceCents: priceCents,
      valueCents: quantity * priceCents,
      stockData: {
        priceUpdatedAt: priceCents > 0 ? formPriceUpdatedAt ?? nowIso : null,
        priceSource: formPriceSource,
        annualDividends,
        ttmDividendPerShareCents: parseMoneyInputToCents(formTtm),
        paymentsPerYear: Math.max(0, Math.round(Number(formPaymentsPerYear) || 0)),
        minYieldPercent:
          minYieldParsed !== undefined && Number.isFinite(minYieldParsed) && minYieldParsed > 0
            ? minYieldParsed
            : undefined,
        manualCeilingCents: formManualCeiling.trim()
          ? parseMoneyInputToCents(formManualCeiling)
          : undefined,
        targetLevelOverride:
          targetLevelParsed !== undefined && Number.isFinite(targetLevelParsed)
            ? targetLevelParsed
            : undefined,
        lpaCents,
        vpaCents,
        pvp: pvpParsed !== undefined && Number.isFinite(pvpParsed) ? pvpParsed : undefined,
        roePercent: roeParsed !== undefined && Number.isFinite(roeParsed) ? roeParsed : undefined,
        debtIndicator: formDebt.trim() || undefined,
        fieldOrigins: { ...formFieldOrigins },
      },
      notes: formNotes.trim() || undefined,
    });

    setModalOpen(false);
    setEditingItem(null);
    onNotify(
      editingItem
        ? `${ticker} atualizada na carteira integrada.`
        : `${ticker} adicionada (${quantity > 0 ? 'Carteira' : 'Observando'}).`,
    );
  }

  async function handleDeleteStock(item: StockAssistantItem) {
    if (
      !window.confirm(
        `Remover "${item.ticker}" da carteira integrada? Ele sairá também dos ativos, gráficos e comparação.`,
      )
    ) {
      return;
    }
    await deleteInvestmentAsset(item.id);
    onNotify(`${item.ticker} removida da carteira.`);
  }

  async function handleRefreshSingleQuote(item: StockAssistantItem) {
    setRefreshingId(item.id);
    try {
      const res = await fetchBrapiQuote(item.ticker, brapiToken);
      if (!res.ok || !res.priceCents) {
        onNotify(res.error ?? `Falha ao atualizar ${item.ticker}. Use "Preço manual".`);
        return;
      }
      const nextItem: StockAssistantItem = {
        ...item,
        currentPriceCents: res.priceCents,
        priceSource: 'brapi',
        priceUpdatedAt: res.fetchedAt ?? new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const existing = assetById.get(item.id);
      await saveInvestmentAsset(
        stockItemToAsset(
          nextItem,
          existing?.bucketKey ?? item.bucketKey ?? 'risk',
          existing?.assetType ?? item.assetType ?? 'Ação',
        ),
      );
      onNotify(`${item.ticker} atualizada via brapi.dev: ${formatBRL(res.priceCents)}.`);
    } finally {
      setRefreshingId(null);
    }
  }

  async function handleRefreshAllQuotes() {
    if (stockItems.length === 0) return;
    if (!brapiToken?.trim()) {
      onNotify('Token da brapi.dev não configurado em Mais. Use "Preço manual" em cada ação.');
      return;
    }
    setRefreshingAll(true);
    try {
      let okCount = 0;
      let failCount = 0;
      const updatedAssets: InvestmentAsset[] = [];
      for (const item of stockItems) {
        const res = await fetchBrapiQuote(item.ticker, brapiToken);
        if (res.ok && res.priceCents) {
          okCount += 1;
          const existing = assetById.get(item.id);
          updatedAssets.push(
            stockItemToAsset(
              {
                ...item,
                currentPriceCents: res.priceCents,
                priceSource: 'brapi',
                priceUpdatedAt: res.fetchedAt ?? new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              existing?.bucketKey ?? item.bucketKey ?? 'risk',
              existing?.assetType ?? item.assetType ?? 'Ação',
            ),
          );
        } else {
          failCount += 1;
        }
      }
      if (updatedAssets.length > 0) {
        await bulkSaveInvestmentAssets(updatedAssets);
      }
      onNotify(
        failCount > 0
          ? `${okCount} atualizada(s), ${failCount} falha(s) — use "Preço manual" se a API estiver indisponível.`
          : `${okCount} cotação(ões) atualizada(s) via brapi.dev.`,
      );
    } finally {
      setRefreshingAll(false);
    }
  }

  async function handleSaveQuickManualPrice(e: React.FormEvent) {
    e.preventDefault();
    if (!manualPriceItem) return;
    const priceCents = parseMoneyInputToCents(quickPriceInput);
    if (priceCents <= 0) {
      onNotify('Informe um preço manual maior que zero.');
      return;
    }
    const nowIso = new Date().toISOString();
    const existing = assetById.get(manualPriceItem.id);
    const updatedItem: StockAssistantItem = {
      ...manualPriceItem,
      currentPriceCents: priceCents,
      priceSource: 'manual',
      priceUpdatedAt: nowIso,
      updatedAt: nowIso,
    };
    await saveInvestmentAsset(
      stockItemToAsset(
        updatedItem,
        existing?.bucketKey ?? manualPriceItem.bucketKey ?? 'risk',
        existing?.assetType ?? manualPriceItem.assetType ?? 'Ação',
      ),
    );
    onNotify(
      `Preço manual de ${manualPriceItem.ticker} salvo: ${formatBRL(priceCents)} (atualizado em toda a carteira).`,
    );
    setManualPriceItem(null);
  }

  function renderRankingCard(entry: RankedStockEntry) {
    const ev = entry.evaluated;
    return (
      <div
        key={ev.item.id}
        className="card card-compact form-stack"
        style={{ background: 'var(--surface-2)', boxShadow: 'none', gap: 6 }}
      >
        <div className="row-between" style={{ flexWrap: 'wrap', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="badge badge-lilac">#{entry.rank}</span>
            <strong style={{ fontSize: 14 }}>{ev.item.ticker}</strong>
            <span className={`badge ${ev.inPortfolio ? 'badge-green' : 'badge-lilac'}`}>
              {ev.inPortfolio ? 'Carteira' : 'Observando'}
            </span>
            {ev.item.name && ev.item.name !== ev.item.ticker && (
              <span className="text-xs text-muted">{ev.item.name}</span>
            )}
            <span className="badge badge-green font-mono-num">
              {entry.totalScore.toFixed(1).replace('.', ',')} pts
            </span>
            {ev.hasLessThanFiveYears && (
              <span className="badge badge-yellow">
                &lt; 5 anos ({ev.yearsCount}/5)
              </span>
            )}
          </div>
          <span className="font-mono-num text-xs">
            <strong>{formatBRL(ev.item.currentPriceCents)}</strong> / teto{' '}
            <strong>{ev.effectiveCeilingCents ? formatBRL(ev.effectiveCeilingCents) : '—'}</strong>{' '}
            ({ev.ceilingSource === 'manual' ? 'Manual' : 'Bazin'})
          </span>
        </div>

        <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          {entry.explanation}
        </div>

        <div className="grid-4 text-xs" style={{ gap: 6 }}>
          <span>
            <HelpTerm topicId="margem_teto">Margem</HelpTerm>:{' '}
            <strong className="font-mono-num text-positive">
              {ev.marginToCeilingPercent !== null
                ? formatPercent(ev.marginToCeilingPercent)
                : '—'}
            </strong>
          </span>
          <span>
            <HelpTerm topicId="dividend_yield_12m">Yield (12m)</HelpTerm>:{' '}
            <strong className="font-mono-num">
              {formatPercent(ev.dividendYieldPercent)}
            </strong>
          </span>
          <span>
            <HelpTerm topicId="nivel_dividendos">Nível</HelpTerm>:{' '}
            <strong className="font-mono-num">
              {ev.isLevelCalculable
                ? `${ev.currentLevel} → ${ev.targetLevel} (faltam ${ev.sharesMissingForTargetLevel})`
                : 'não calculável'}
            </strong>
          </span>
          <span>
            Custo próx. nível:{' '}
            <strong className="font-mono-num">
              {ev.nextLevelCostCents !== null
                ? formatBRL(ev.nextLevelCostCents)
                : 'não calculável'}
            </strong>
          </span>
        </div>

        <div className="row-wrap text-xs text-muted" style={{ gap: 10 }}>
          <span>Peso: <strong>{formatPercent(ev.portfolioWeightPercent)}</strong></span>
          <span>
            Div./pag.:{' '}
            <strong className="font-mono-num">
              {ev.dividendPerPaymentCents > 0
                ? formatBRL(Math.round(ev.dividendPerPaymentCents))
                : 'não calculável'}
            </strong>
          </span>
          <span>
            <HelpTerm topicId="graham_ref">Graham (2ª ref.)</HelpTerm>:{' '}
            <strong className="font-mono-num">
              {ev.grahamPriceCents !== null
                ? formatBRL(ev.grahamPriceCents)
                : 'Não aplicável'}
            </strong>
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="form-stack">
      <div className="alert alert-lilac" style={{ fontSize: 12 }}>
        <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
        <span>
          <strong>Cadastro único integrado:</strong> alterar uma ação aqui atualiza automaticamente a carteira, o simulador, os gráficos e a comparação. <strong>Apoio à decisão</strong> — não constitui recomendação de investimento.
        </span>
      </div>

      {pendingDuplicatesCount > 0 && onOpenDuplicates && (
        <div className="alert alert-warning" style={{ fontSize: 12, justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <AlertTriangle size={15} />
            <strong>{pendingDuplicatesCount}</strong> possível(is) ativo(s) duplicado(s) aguardando sua revisão antes de unir.
          </span>
          <button type="button" className="btn btn-sm btn-primary" onClick={onOpenDuplicates}>
            Revisar duplicados
          </button>
        </div>
      )}

      {/* Controles principais */}
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div className="row-wrap" style={{ gap: 8, alignItems: 'flex-end' }}>
          <div className="field" style={{ width: 160 }}>
            <label htmlFor="stk-budget">Aporte p/ ações (R$)</label>
            <input
              id="stk-budget"
              className="input input-money"
              inputMode="decimal"
              placeholder="Ex.: 1000,00"
              value={budgetInput}
              onChange={(e) => {
                setBudgetEditedManually(true);
                setBudgetInput(e.target.value);
              }}
            />
          </div>
          <div className="field" style={{ width: 125 }}>
            <label htmlFor="stk-default-yield">
              <HelpTerm topicId="bazin_teto">Bazin mín. (%)</HelpTerm>
            </label>
            <input
              id="stk-default-yield"
              className="input input-money"
              inputMode="decimal"
              value={defaultYieldInput}
              onChange={(e) => setDefaultYieldInput(e.target.value)}
              onBlur={() => void persistMeta()}
            />
          </div>
        </div>

        <div className="row-wrap" style={{ gap: 6 }}>
          <button
            type="button"
            className="btn btn-sm"
            disabled={stockItems.length === 0}
            onClick={() => setCompareOpen(true)}
          >
            <BarChart3 size={14} />
            <span>Comparar ações</span>
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={refreshingAll || stockItems.length === 0}
            onClick={() => void handleRefreshAllQuotes()}
          >
            <RefreshCw size={14} />
            <span>{refreshingAll ? 'Atualizando...' : 'Atualizar cotações'}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={openCreateModal}
          >
            <Plus size={14} />
            <span>Nova ação</span>
          </button>
          <HelpCardButton topicId="assistente_acoes" label="Ajuda sobre o Assistente de Ações" />
        </div>
      </div>

      {/* Pesos editáveis do Ranking */}
      <div
        className="card card-compact form-stack"
        style={{ background: 'var(--surface-2)', boxShadow: 'none', gap: 6 }}
      >
        <span className="text-xs text-muted">
          <HelpTerm topicId="ranking_mes">Pesos do Ranking do mês</HelpTerm> (editáveis • ativos da Carteira têm prioridade sobre Observando):
        </span>
        <div className="grid-4" style={{ gap: 8 }}>
          <div className="field">
            <label htmlFor="w-margin">Margem (%)</label>
            <input
              id="w-margin"
              className="input input-money"
              inputMode="decimal"
              value={weightInputs.margin}
              onChange={(e) => setWeightInputs((p) => ({ ...p, margin: e.target.value }))}
              onBlur={() => void persistMeta()}
            />
          </div>
          <div className="field">
            <label htmlFor="w-yield">Yield (%)</label>
            <input
              id="w-yield"
              className="input input-money"
              inputMode="decimal"
              value={weightInputs.yield}
              onChange={(e) => setWeightInputs((p) => ({ ...p, yield: e.target.value }))}
              onBlur={() => void persistMeta()}
            />
          </div>
          <div className="field">
            <label htmlFor="w-level">Custo nível (%)</label>
            <input
              id="w-level"
              className="input input-money"
              inputMode="decimal"
              value={weightInputs.levelCost}
              onChange={(e) => setWeightInputs((p) => ({ ...p, levelCost: e.target.value }))}
              onBlur={() => void persistMeta()}
            />
          </div>
          <div className="field">
            <label htmlFor="w-conc">Concentração (%)</label>
            <input
              id="w-conc"
              className="input input-money"
              inputMode="decimal"
              value={weightInputs.concentration}
              onChange={(e) => setWeightInputs((p) => ({ ...p, concentration: e.target.value }))}
              onBlur={() => void persistMeta()}
            />
          </div>
        </div>
      </div>

      {stockItems.length === 0 ? (
        <div className="empty-state">
          Nenhuma ação cadastrada ainda. Clique em <strong>+ Nova ação</strong> para registrar no cadastro único da carteira (quantidade &gt; 0 entra na <strong>Carteira</strong>; quantidade 0 vai para <strong>Observando</strong>).
        </div>
      ) : (
        <>
          {/* Ranking do mês separado em Carteira (prioridade 1) e Observando (prioridade 2) */}
          <div className="form-stack" style={{ gap: 10 }}>
            <div className="row-between" style={{ flexWrap: 'wrap', gap: 6 }}>
              <span className="card-label">
                Ranking do mês ({ranking.ranked.length} elegível(is) • ações na carteira{' '}
                {formatBRL(ranking.totalPortfolioCents)})
              </span>
            </div>

            {ranking.ranked.length === 0 ? (
              <div className="alert alert-warning" style={{ fontSize: 12 }}>
                <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>
                  Nenhuma ação elegível no ranking (todas estão acima do preço-teto, sem cotação ou sem preço-teto).
                </span>
              </div>
            ) : (
              <>
                {ranking.portfolioRanked.length > 0 && (
                  <div className="form-stack" style={{ gap: 6 }}>
                    <span className="text-xs" style={{ fontWeight: 600, color: 'var(--positive)' }}>
                      Na carteira — prioridade 1 ({ranking.portfolioRanked.length})
                    </span>
                    <div className="list-stack" style={{ gap: 8 }}>
                      {ranking.portfolioRanked.map(renderRankingCard)}
                    </div>
                  </div>
                )}

                {ranking.watchingRanked.length > 0 && (
                  <div className="form-stack" style={{ gap: 6 }}>
                    <span className="text-xs" style={{ fontWeight: 600, color: 'var(--accent-lilac)' }}>
                      Observando (qtd. zero) — prioridade 2 ({ranking.watchingRanked.length})
                    </span>
                    <div className="list-stack" style={{ gap: 8 }}>
                      {ranking.watchingRanked.map(renderRankingCard)}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Fora do ranking */}
          {ranking.excluded.length > 0 && (
            <div className="card card-compact form-stack" style={{ background: 'var(--surface-2)', boxShadow: 'none', gap: 4 }}>
              <span className="text-xs text-muted">
                Fora do ranking — nunca sugeridas ({ranking.excluded.length}):
              </span>
              {ranking.excluded.map((ex) => (
                <div key={ex.evaluated.item.id} className="text-xs" style={{ color: 'var(--warning)' }}>
                  • <strong>{ex.evaluated.item.ticker}</strong>{' '}
                  <span className="text-muted">({ex.evaluated.inPortfolio ? 'Carteira' : 'Observando'})</span>:{' '}
                  {ex.reason}
                </div>
              ))}
            </div>
          )}

          {/* Sugestão de compras com o aporte */}
          {budgetCents > 0 && ranking.ranked.length > 0 && (
            <div
              className="card card-compact form-stack"
              style={{
                background: 'rgba(134, 239, 172, 0.08)',
                borderColor: 'rgba(134, 239, 172, 0.3)',
                boxShadow: 'none',
                gap: 6,
              }}
            >
              <div className="row-between" style={{ flexWrap: 'wrap', gap: 6 }}>
                <strong style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <ShoppingCart size={15} className="text-positive" />
                  Sugestão de compras com {formatBRL(budgetCents)}
                </strong>
                <span className="text-xs font-mono-num">
                  Total: <strong>{formatBRL(ranking.purchasePlan.totalSpentCents)}</strong> • Sobra:{' '}
                  <strong className="text-positive">
                    {formatBRL(ranking.purchasePlan.leftoverCents)}
                  </strong>
                </span>
              </div>

              {ranking.purchasePlan.items.length === 0 ? (
                <div className="text-xs text-muted">
                  O aporte informado não é suficiente para comprar 1 ação inteira das ações ranqueadas. Sobra: {formatBRL(ranking.purchasePlan.leftoverCents)}.
                </div>
              ) : (
                <div className="form-stack" style={{ gap: 4 }}>
                  {ranking.purchasePlan.items.map((p) => (
                    <div key={p.stockId} className="row-between text-xs" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <span>
                        <span className="badge badge-lilac" style={{ marginRight: 6 }}>#{p.rank}</span>
                        <strong>{p.quantityToBuy}× {p.ticker}</strong>{' '}
                        <span className="text-muted">({formatBRL(p.priceCents)} cada) — {p.note}</span>
                      </span>
                      <strong className="font-mono-num text-positive">
                        {formatBRL(p.totalCostCents)}
                      </strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Lista completa de ações cadastradas (com filtro Carteira / Observando) */}
          <div className="form-stack" style={{ gap: 8 }}>
            <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
              <span className="card-label">Ações cadastradas ({stockItems.length})</span>
              <div className="subtabs" role="tablist" aria-label="Filtrar ações cadastradas">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tableFilter === 'all'}
                  className={`subtab-btn ${tableFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setTableFilter('all')}
                >
                  Todos ({ranking.allEvaluated.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tableFilter === 'portfolio'}
                  className={`subtab-btn ${tableFilter === 'portfolio' ? 'active' : ''}`}
                  onClick={() => setTableFilter('portfolio')}
                >
                  Carteira ({ranking.portfolioEvaluated.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tableFilter === 'watching'}
                  className={`subtab-btn ${tableFilter === 'watching' ? 'active' : ''}`}
                  onClick={() => setTableFilter('watching')}
                >
                  Observando ({ranking.watchingEvaluated.length})
                </button>
              </div>
            </div>

            {filteredTableEvaluated.length === 0 ? (
              <div className="empty-state" style={{ padding: 12 }}>
                Nenhuma ação neste filtro.
              </div>
            ) : (
              <div className="sim-table-wrap">
                <table className="sim-table">
                  <thead>
                    <tr>
                      <th>Ação</th>
                      <th>Qtd / Peso</th>
                      <th>Preço / Data</th>
                      <th>Teto / Margem</th>
                      <th>Nível / Graham</th>
                      <th>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTableEvaluated.map((ev) => {
                      const bKey = assetById.get(ev.item.id)?.bucketKey ?? ev.item.bucketKey ?? 'risk';
                      const bName = bucketNameMap.get(bKey) ?? bKey;
                      return (
                        <tr key={ev.item.id}>
                          <td>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <strong>{ev.item.ticker}</strong>
                              <span className={`badge ${ev.inPortfolio ? 'badge-green' : 'badge-lilac'}`}>
                                {ev.inPortfolio ? 'Carteira' : 'Observando'}
                              </span>
                            </div>
                            <div className="text-xs text-muted">
                              {bName} • {ev.yearsCount}/5 anos div.
                              {ev.item.roePercent !== undefined ? ` • ROE ${formatPercent(ev.item.roePercent)}` : ''}
                              {ev.computedPvp !== null ? ` • P/VP ${String(ev.computedPvp.toFixed(2)).replace('.', ',')}` : ''}
                              {ev.item.debtIndicator ? ` • Dív. ${ev.item.debtIndicator}` : ''}
                            </div>
                          </td>
                          <td>
                            <strong>{ev.item.quantity}</strong>
                            <div className="text-xs text-muted">
                              {ev.inPortfolio ? formatPercent(ev.portfolioWeightPercent) : 'Fora do total'}
                            </div>
                          </td>
                          <td>
                            <strong>
                              {ev.item.currentPriceCents > 0 ? formatBRL(ev.item.currentPriceCents) : '—'}
                            </strong>
                            <div className="text-xs text-muted">
                              {ev.item.priceSource === 'brapi' ? 'brapi.dev' : 'Manual'} •{' '}
                              {formatDateTimeBR(ev.item.priceUpdatedAt)}
                            </div>
                          </td>
                          <td>
                            <strong>
                              {ev.effectiveCeilingCents ? formatBRL(ev.effectiveCeilingCents) : '—'}
                            </strong>
                            <div
                              className={`text-xs ${
                                ev.isAboveCeiling
                                  ? 'text-danger'
                                  : ev.marginToCeilingPercent !== null
                                    ? 'text-positive'
                                    : 'text-muted'
                              }`}
                            >
                              {ev.marginToCeilingPercent !== null
                                ? `${formatPercent(ev.marginToCeilingPercent)} (${ev.ceilingSource === 'manual' ? 'Manual' : 'Bazin'})`
                                : 'Sem teto'}
                            </div>
                          </td>
                          <td>
                            {ev.isLevelCalculable
                              ? `Nv. ${ev.currentLevel} → ${ev.targetLevel} (falta ${ev.sharesMissingForTargetLevel})`
                              : 'não calculável'}
                            <div className="text-xs text-muted">
                              Graham:{' '}
                              {ev.grahamPriceCents !== null
                                ? formatBRL(ev.grahamPriceCents)
                                : 'N/A'}
                            </div>
                          </td>
                          <td>
                            <div style={{ display: 'inline-flex', gap: 4 }}>
                              <button
                                type="button"
                                className="btn btn-sm"
                                title="Digitar preço manual"
                                onClick={() => {
                                  setManualPriceItem(ev.item);
                                  setQuickPriceInput(
                                    ev.item.currentPriceCents > 0
                                      ? formatCentsForInput(ev.item.currentPriceCents)
                                      : '',
                                  );
                                }}
                              >
                                Preço manual
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                title="Atualizar cotação na brapi.dev"
                                disabled={refreshingId === ev.item.id}
                                onClick={() => void handleRefreshSingleQuote(ev.item)}
                              >
                                <RefreshCw size={12} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                aria-label={`Editar ${ev.item.ticker}`}
                                onClick={() => openEditModal(ev.item)}
                              >
                                <Pencil size={12} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-danger"
                                aria-label={`Excluir ${ev.item.ticker}`}
                                onClick={() => void handleDeleteStock(ev.item)}
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Modal Nova / Editar Ação */}
      <Modal
        open={modalOpen}
        title={editingItem ? `Editar ${editingItem.ticker}` : 'Nova ação'}
        onClose={() => {
          lookupAbortRef.current?.abort();
          setModalOpen(false);
          setEditingItem(null);
        }}
      >
        <form className="form-stack" onSubmit={(e) => void handleSaveStock(e)}>
          <div className="field-row">
            <div className="field">
              <label htmlFor="sf-ticker">Ticker</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  id="sf-ticker"
                  className="input"
                  placeholder="Ex.: BBAS3"
                  value={formTicker}
                  onChange={(e) => setFormTicker(e.target.value.toUpperCase())}
                  required
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={formFetchingQuote}
                  onClick={() => void handleFetchQuoteInModal()}
                >
                  {formFetchingQuote ? 'Buscando...' : 'Buscar na brapi'}
                </button>
              </div>
              {!brapiToken?.trim() && (
                <span className="text-xs text-muted">
                  Sem token da brapi.dev em <em>Mais</em>: todos os campos abaixo ficam em modo <strong>Manual</strong>.
                </span>
              )}
            </div>
            <div className="field">
              <label htmlFor="sf-name">
                Nome (opcional)
                <FieldOriginBadge origin={getFieldOrigin('name')} />
              </label>
              <input
                id="sf-name"
                className="input"
                placeholder="Ex.: Banco do Brasil"
                value={formName}
                onChange={(e) => {
                  setFormName(e.target.value);
                  markFieldManual('name');
                }}
              />
            </div>
          </div>

          {formLookupStatus.kind !== 'idle' && (
            <div
              className={`alert ${
                formLookupStatus.kind === 'success'
                  ? 'alert-success'
                  : formLookupStatus.kind === 'warning'
                    ? 'alert-warning'
                    : formLookupStatus.kind === 'error'
                      ? 'alert-warning'
                      : 'alert-lilac'
              }`}
              style={{ fontSize: 12 }}
              role="status"
            >
              <span>{formLookupStatus.message}</span>
            </div>
          )}

          <div className="field-row">
            <div className="field">
              <label htmlFor="sf-bucket">Faixa na carteira</label>
              <select
                id="sf-bucket"
                className="select"
                value={formBucket}
                onChange={(e) => setFormBucket(e.target.value as BucketKey)}
              >
                {buckets.map((b) => (
                  <option key={b.key} value={b.key}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="sf-type">Tipo</label>
              <select
                id="sf-type"
                className="select"
                value={formAssetType}
                onChange={(e) => setFormAssetType(e.target.value)}
              >
                {STOCK_ASSET_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="sf-qty">
                Quantidade que tenho
                <FieldOriginBadge origin="manual" />
              </label>
              <input
                id="sf-qty"
                className="input input-money"
                type="number"
                min={0}
                step={1}
                value={formQty}
                onChange={(e) => setFormQty(e.target.value)}
              />
              <span className="text-xs text-muted">
                Quantidade 0 classifica em <strong>Observando</strong> (fora do total da carteira).
              </span>
            </div>
            <div className="field">
              <label htmlFor="sf-price">
                Preço atual (R$)
                <FieldOriginBadge origin={getFieldOrigin('price')} />
              </label>
              <input
                id="sf-price"
                className="input input-money"
                inputMode="decimal"
                placeholder="Manual ou API"
                value={formPrice}
                onChange={(e) => {
                  setFormPrice(e.target.value);
                  setFormPriceSource('manual');
                  setFormPriceUpdatedAt(new Date().toISOString());
                  markFieldManual('price');
                }}
              />
              <span className="text-xs text-muted">
                Nenhum dado ausente é inventado. Se a brapi.dev falhar, digite manualmente.
              </span>
            </div>
          </div>

          {/* Dividendos dos últimos 5 anos */}
          <div
            className="card card-compact form-stack"
            style={{ background: 'var(--surface-2)', boxShadow: 'none', gap: 8 }}
          >
            <span className="text-xs text-muted" style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap' }}>
              Dividendos + JCP por ação nos últimos 5 anos (ajustados por desdobramentos):
              <FieldOriginBadge origin={getFieldOrigin('annualDividends')} />
            </span>
            <div className="grid-3" style={{ gap: 6 }}>
              {yearsList.map((y) => (
                <div key={y} className="field">
                  <label htmlFor={`sf-div-${y}`}>{y} (R$)</label>
                  <input
                    id={`sf-div-${y}`}
                    className="input input-money"
                    inputMode="decimal"
                    placeholder="Sem dado"
                    value={formYearDivs[y] ?? ''}
                    onChange={(e) => {
                      setFormYearDivs((prev) => ({ ...prev, [y]: e.target.value }));
                      markFieldManual('annualDividends');
                    }}
                  />
                </div>
              ))}
            </div>
            <div className="row-wrap" style={{ gap: 6, alignItems: 'flex-end' }}>
              <div className="field" style={{ width: 110 }}>
                <label>Fator desdob.</label>
                <input
                  className="input input-money"
                  inputMode="decimal"
                  placeholder="Ex.: 2"
                  value={formSplitFactor}
                  onChange={(e) => setFormSplitFactor(e.target.value)}
                />
              </div>
              <div className="field" style={{ width: 110 }}>
                <label>Até o ano</label>
                <select
                  className="select"
                  value={formSplitUpToYear}
                  onChange={(e) => setFormSplitUpToYear(e.target.value)}
                >
                  {yearsList.map((y) => (
                    <option key={y} value={String(y)}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleApplySplitInModal}
              >
                Ajustar desdobramento
              </button>
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="sf-ttm">
                Total últimos 12m (R$/ação)
                <FieldOriginBadge origin={getFieldOrigin('ttm')} />
              </label>
              <input
                id="sf-ttm"
                className="input input-money"
                inputMode="decimal"
                placeholder="Manual se ausente"
                value={formTtm}
                onChange={(e) => {
                  setFormTtm(e.target.value);
                  markFieldManual('ttm');
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="sf-ppy">
                Pagamentos por ano
                <FieldOriginBadge origin={getFieldOrigin('paymentsPerYear')} />
              </label>
              <input
                id="sf-ppy"
                className="input input-money"
                type="number"
                min={0}
                max={24}
                placeholder="Ex.: 4"
                value={formPaymentsPerYear}
                onChange={(e) => {
                  setFormPaymentsPerYear(e.target.value);
                  markFieldManual('paymentsPerYear');
                }}
              />
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="sf-yield">
                Yield mínimo Bazin (%, opcional)
                <FieldOriginBadge origin="manual" />
              </label>
              <input
                id="sf-yield"
                className="input input-money"
                inputMode="decimal"
                placeholder={`Padrão: ${defaultYieldInput}%`}
                value={formMinYield}
                onChange={(e) => setFormMinYield(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="sf-ceiling">
                Preço-teto manual (R$, opcional)
                <FieldOriginBadge origin="manual" />
              </label>
              <input
                id="sf-ceiling"
                className="input input-money"
                inputMode="decimal"
                placeholder="Sobrepõe Bazin"
                value={formManualCeiling}
                onChange={(e) => setFormManualCeiling(e.target.value)}
              />
            </div>
          </div>

          <div className="field" style={{ maxWidth: 260 }}>
            <label htmlFor="sf-target-lvl">
              Nível-alvo (opcional)
              <FieldOriginBadge origin="manual" />
            </label>
            <input
              id="sf-target-lvl"
              className="input input-money"
              type="number"
              min={1}
              placeholder="Padrão: atual + 1"
              value={formTargetLevel}
              onChange={(e) => setFormTargetLevel(e.target.value)}
            />
          </div>

          {/* Indicadores opcionais */}
          <div
            className="card card-compact form-stack"
            style={{ background: 'var(--surface-2)', boxShadow: 'none', gap: 6 }}
          >
            <span className="text-xs text-muted">
              Indicadores opcionais (Graham é apenas 2ª referência quando LPA e VPA &gt; 0):
            </span>
            <div className="grid-3" style={{ gap: 6 }}>
              <div className="field">
                <label htmlFor="sf-lpa">
                  LPA (R$)
                  <FieldOriginBadge origin={getFieldOrigin('lpa')} />
                </label>
                <input
                  id="sf-lpa"
                  className="input input-money"
                  inputMode="decimal"
                  value={formLpa}
                  onChange={(e) => {
                    setFormLpa(e.target.value);
                    markFieldManual('lpa');
                  }}
                />
              </div>
              <div className="field">
                <label htmlFor="sf-vpa">
                  VPA (R$)
                  <FieldOriginBadge origin={getFieldOrigin('vpa')} />
                </label>
                <input
                  id="sf-vpa"
                  className="input input-money"
                  inputMode="decimal"
                  value={formVpa}
                  onChange={(e) => {
                    setFormVpa(e.target.value);
                    markFieldManual('vpa');
                  }}
                />
              </div>
              <div className="field">
                <label htmlFor="sf-pvp">
                  P/VP
                  <FieldOriginBadge origin={getFieldOrigin('pvp')} />
                </label>
                <input
                  id="sf-pvp"
                  className="input input-money"
                  inputMode="decimal"
                  placeholder="Auto se VPA"
                  value={formPvp}
                  onChange={(e) => {
                    setFormPvp(e.target.value);
                    markFieldManual('pvp');
                  }}
                />
              </div>
              <div className="field">
                <label htmlFor="sf-roe">
                  ROE (%)
                  <FieldOriginBadge origin={getFieldOrigin('roe')} />
                </label>
                <input
                  id="sf-roe"
                  className="input input-money"
                  inputMode="decimal"
                  value={formRoe}
                  onChange={(e) => {
                    setFormRoe(e.target.value);
                    markFieldManual('roe');
                  }}
                />
              </div>
              <div className="field">
                <label htmlFor="sf-debt">
                  Dívida
                  <FieldOriginBadge origin={getFieldOrigin('debt')} />
                </label>
                <input
                  id="sf-debt"
                  className="input"
                  placeholder="Ex.: 1,2x EBITDA"
                  value={formDebt}
                  onChange={(e) => {
                    setFormDebt(e.target.value);
                    markFieldManual('debt');
                  }}
                />
              </div>
            </div>
          </div>

          <div className="field">
            <label htmlFor="sf-notes">
              Observações (opcional)
              <FieldOriginBadge origin="manual" />
            </label>
            <input
              id="sf-notes"
              className="input"
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
            />
          </div>

          <button type="submit" className="btn btn-primary mt-1">
            Salvar ação
          </button>
        </form>
      </Modal>

      {/* Modal rápido de Preço Manual */}
      <Modal
        open={Boolean(manualPriceItem)}
        title={`Preço manual — ${manualPriceItem?.ticker ?? ''}`}
        onClose={() => setManualPriceItem(null)}
      >
        <form className="form-stack" onSubmit={(e) => void handleSaveQuickManualPrice(e)}>
          <div className="field">
            <label htmlFor="quick-price-input">Novo preço atual (R$)</label>
            <input
              id="quick-price-input"
              className="input input-money"
              inputMode="decimal"
              placeholder="Ex.: 25,40"
              value={quickPriceInput}
              onChange={(e) => setQuickPriceInput(e.target.value)}
              required
            />
          </div>
          <div className="text-xs text-muted">
            Útil sempre que a brapi.dev estiver fora do ar, offline ou sem token. Registra data e hora atuais como origem <strong>Manual</strong> e atualiza o valor em toda a carteira.
          </div>
          <button type="submit" className="btn btn-primary">
            Salvar preço manual
          </button>
        </form>
      </Modal>

      {/* Pop-up "Comparar ações" (tela inteira no celular) */}
      <StockCompareModal
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        ranking={ranking}
        defaultMinYieldPercent={effectiveConfig.defaultMinYieldPercent}
      />
    </div>
  );
}
