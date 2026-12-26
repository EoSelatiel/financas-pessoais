import type {
  StockAnnualDividend,
  StockAssistantConfig,
  StockAssistantItem,
  StockRankingWeights,
} from './types';

export const DEFAULT_BAZIN_YIELD_PERCENT = 6;

export const DEFAULT_STOCK_WEIGHTS: StockRankingWeights = {
  margin: 35,
  yield: 30,
  levelCost: 20,
  concentration: 15,
};

export function createDefaultStockAssistantConfig(): StockAssistantConfig {
  return {
    defaultMinYieldPercent: DEFAULT_BAZIN_YIELD_PERCENT,
    weights: { ...DEFAULT_STOCK_WEIGHTS },
    items: [],
  };
}

/**
 * Ajusta os dividendos de anos <= upToYear dividindo pelo fator de desdobramento (ex.: 2 para 2:1).
 */
export function applySplitAdjustment(
  dividends: StockAnnualDividend[],
  splitFactor: number,
  upToYear: number,
): StockAnnualDividend[] {
  if (!Number.isFinite(splitFactor) || splitFactor <= 0) return dividends;
  return dividends.map((d) =>
    d.year <= upToYear
      ? { ...d, totalPerShareCents: Math.round(d.totalPerShareCents / splitFactor) }
      : { ...d },
  );
}

/**
 * Calcula quantas ações são necessárias para o nível N:
 * arredondar para cima ((N × preço) / dividendo por pagamento).
 * Retorna null ("não calculável") se preço ou dividendo por pagamento forem <= 0.
 */
export function computeSharesForLevel(
  level: number,
  priceCents: number,
  dividendPerPaymentCents: number,
): number | null {
  if (level <= 0) return 0;
  if (priceCents <= 0 || dividendPerPaymentCents <= 0) return null;
  // Usa tolerância mínima para evitar imprecisão de ponto flutuante em divisões exatas (ex.: 25 / 0.25)
  const raw = (level * priceCents) / dividendPerPaymentCents;
  return Math.ceil(raw - 1e-9);
}

/**
 * Calcula o nível atual dado o número de ações possuídas, garantido que:
 * sharesForLevel(n) <= quantity < sharesForLevel(n + 1).
 */
export function computeCurrentLevel(
  quantity: number,
  priceCents: number,
  dividendPerPaymentCents: number,
): number | null {
  if (priceCents <= 0 || dividendPerPaymentCents <= 0) return null;
  const qty = Math.max(0, Math.floor(quantity));
  if (qty === 0) return 0;

  let candidate = Math.floor((qty * dividendPerPaymentCents) / priceCents + 1e-9);
  while (candidate > 0) {
    const needed = computeSharesForLevel(candidate, priceCents, dividendPerPaymentCents);
    if (needed !== null && needed <= qty) break;
    candidate -= 1;
  }
  while (true) {
    const nextNeeded = computeSharesForLevel(candidate + 1, priceCents, dividendPerPaymentCents);
    if (nextNeeded === null || nextNeeded > qty) break;
    candidate += 1;
  }
  return candidate;
}

/**
 * Fórmula de Graham como segunda referência: sqrt(22.5 * LPA * VPA).
 * Só aplicável quando LPA > 0 e VPA > 0.
 */
export function computeGrahamFairPriceCents(
  lpaCents?: number,
  vpaCents?: number,
): number | null {
  if (
    lpaCents === undefined ||
    vpaCents === undefined ||
    !Number.isFinite(lpaCents) ||
    !Number.isFinite(vpaCents) ||
    lpaCents <= 0 ||
    vpaCents <= 0
  ) {
    return null;
  }
  const lpa = lpaCents / 100;
  const vpa = vpaCents / 100;
  return Math.round(Math.sqrt(22.5 * lpa * vpa) * 100);
}

export interface EvaluatedStockItem {
  item: StockAssistantItem;
  status: 'portfolio' | 'watching';
  inPortfolio: boolean;
  yearsCount: number;
  hasLessThanFiveYears: boolean;
  averageAnnualDividendCents: number;
  effectiveMinYieldPercent: number;
  bazinCeilingCents: number | null;
  effectiveCeilingCents: number | null;
  ceilingSource: 'manual' | 'bazin' | 'none';
  marginToCeilingPercent: number | null;
  isAboveCeiling: boolean;
  dividendYieldPercent: number;
  dividendPerPaymentCents: number;
  isLevelCalculable: boolean;
  currentLevel: number | null;
  targetLevel: number | null;
  sharesForTargetLevel: number | null;
  sharesMissingForTargetLevel: number | null;
  nextLevelCostCents: number | null;
  positionValueCents: number;
  portfolioWeightPercent: number;
  computedPvp: number | null;
  grahamPriceCents: number | null;
}

export function evaluateStockItem(
  item: StockAssistantItem,
  defaultMinYieldPercent: number = DEFAULT_BAZIN_YIELD_PERCENT,
  totalPortfolioCents: number = 0,
): EvaluatedStockItem {
  const validByYear = new Map<number, number>();
  for (const d of item.annualDividends) {
    if (Number.isFinite(d.year) && d.totalPerShareCents >= 0) {
      validByYear.set(d.year, Math.round(d.totalPerShareCents));
    }
  }
  const yearsCount = validByYear.size;
  const hasLessThanFiveYears = yearsCount < 5;
  const sumDividends = Array.from(validByYear.values()).reduce((s, v) => s + v, 0);
  const averageAnnualDividendCents =
    yearsCount > 0 ? Math.round(sumDividends / yearsCount) : 0;

  const effectiveMinYieldPercent =
    item.minYieldPercent && item.minYieldPercent > 0
      ? item.minYieldPercent
      : defaultMinYieldPercent > 0
        ? defaultMinYieldPercent
        : DEFAULT_BAZIN_YIELD_PERCENT;

  const bazinCeilingCents =
    averageAnnualDividendCents > 0
      ? Math.round(averageAnnualDividendCents / (effectiveMinYieldPercent / 100))
      : null;

  const hasManualCeiling = Boolean(item.manualCeilingCents && item.manualCeilingCents > 0);
  const effectiveCeilingCents = hasManualCeiling
    ? Math.round(item.manualCeilingCents!)
    : bazinCeilingCents;
  const ceilingSource: EvaluatedStockItem['ceilingSource'] = hasManualCeiling
    ? 'manual'
    : bazinCeilingCents !== null
      ? 'bazin'
      : 'none';

  const priceCents = Math.max(0, Math.round(item.currentPriceCents));
  const marginToCeilingPercent =
    effectiveCeilingCents !== null && effectiveCeilingCents > 0 && priceCents > 0
      ? ((effectiveCeilingCents - priceCents) / effectiveCeilingCents) * 100
      : null;
  const isAboveCeiling =
    effectiveCeilingCents !== null && priceCents > 0 && priceCents > effectiveCeilingCents;

  const ttmCents = Math.max(0, Math.round(item.ttmDividendPerShareCents));
  const paymentsPerYear = Math.max(0, Math.round(item.paymentsPerYear));
  const dividendYieldPercent =
    priceCents > 0 && ttmCents > 0 ? (ttmCents / priceCents) * 100 : 0;
  const dividendPerPaymentCents =
    paymentsPerYear > 0 && ttmCents > 0 ? ttmCents / paymentsPerYear : 0;

  const isLevelCalculable = priceCents > 0 && dividendPerPaymentCents > 0;
  const currentLevel = isLevelCalculable
    ? computeCurrentLevel(item.quantity, priceCents, dividendPerPaymentCents)
    : null;
  const targetLevel =
    currentLevel !== null
      ? item.targetLevelOverride && item.targetLevelOverride > currentLevel
        ? Math.round(item.targetLevelOverride)
        : currentLevel + 1
      : null;
  const sharesForTargetLevel =
    targetLevel !== null
      ? computeSharesForLevel(targetLevel, priceCents, dividendPerPaymentCents)
      : null;
  const sharesMissingForTargetLevel =
    sharesForTargetLevel !== null
      ? Math.max(0, sharesForTargetLevel - Math.max(0, Math.floor(item.quantity)))
      : null;
  const nextLevelCostCents =
    sharesMissingForTargetLevel !== null ? sharesMissingForTargetLevel * priceCents : null;

  const positionValueCents = Math.max(0, Math.floor(item.quantity)) * priceCents;
  const portfolioWeightPercent =
    totalPortfolioCents > 0 ? (positionValueCents / totalPortfolioCents) * 100 : 0;

  const computedPvp =
    item.pvp !== undefined && Number.isFinite(item.pvp)
      ? item.pvp
      : item.vpaCents && item.vpaCents > 0 && priceCents > 0
        ? Math.round((priceCents / item.vpaCents) * 100) / 100
        : null;
  const grahamPriceCents = computeGrahamFairPriceCents(item.lpaCents, item.vpaCents);
  const inPortfolio = Math.max(0, Math.floor(item.quantity)) > 0;
  const status: EvaluatedStockItem['status'] = inPortfolio ? 'portfolio' : 'watching';

  return {
    item,
    status,
    inPortfolio,
    yearsCount,
    hasLessThanFiveYears,
    averageAnnualDividendCents,
    effectiveMinYieldPercent,
    bazinCeilingCents,
    effectiveCeilingCents,
    ceilingSource,
    marginToCeilingPercent,
    isAboveCeiling,
    dividendYieldPercent,
    dividendPerPaymentCents,
    isLevelCalculable,
    currentLevel,
    targetLevel,
    sharesForTargetLevel,
    sharesMissingForTargetLevel,
    nextLevelCostCents,
    positionValueCents,
    portfolioWeightPercent,
    computedPvp,
    grahamPriceCents,
  };
}

export interface RankedStockEntry {
  rank: number;
  evaluated: EvaluatedStockItem;
  totalScore: number;
  marginScore: number;
  yieldScore: number;
  levelCostScore: number;
  concentrationScore: number;
  explanation: string;
}

export interface ExcludedStockEntry {
  evaluated: EvaluatedStockItem;
  reason: string;
}

export interface StockPurchaseSuggestion {
  stockId: string;
  ticker: string;
  name?: string;
  rank: number;
  priceCents: number;
  quantityToBuy: number;
  totalCostCents: number;
  note: string;
}

export interface StockPurchasePlan {
  budgetCents: number;
  items: StockPurchaseSuggestion[];
  totalSpentCents: number;
  leftoverCents: number;
}

export interface StockRankingResult {
  totalPortfolioCents: number;
  allEvaluated: EvaluatedStockItem[];
  portfolioEvaluated: EvaluatedStockItem[];
  watchingEvaluated: EvaluatedStockItem[];
  ranked: RankedStockEntry[];
  portfolioRanked: RankedStockEntry[];
  watchingRanked: RankedStockEntry[];
  excluded: ExcludedStockEntry[];
  purchasePlan: StockPurchasePlan;
}

function normalizeHighBetter(values: number[], value: number): number {
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (max === min) return 100;
  return ((value - min) / (max - min)) * 100;
}

function normalizeLowBetter(values: number[], value: number): number {
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (max === min) return 100;
  return ((max - value) / (max - min)) * 100;
}

function fmtPct(v: number): string {
  return `${v.toFixed(1).replace('.', ',')}%`;
}

function fmtBrlPlain(cents: number): string {
  return `R$ ${(cents / 100).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function rankStocksForMonth(
  config: StockAssistantConfig,
  rawBudgetCents: number,
): StockRankingResult {
  const budgetCents = Math.max(0, Math.round(rawBudgetCents));
  const totalPortfolioCents = config.items.reduce(
    (sum, item) => sum + Math.max(0, Math.floor(item.quantity)) * Math.max(0, Math.round(item.currentPriceCents)),
    0,
  );

  const allEvaluated = config.items.map((item) =>
    evaluateStockItem(item, config.defaultMinYieldPercent, totalPortfolioCents),
  );

  const eligible: EvaluatedStockItem[] = [];
  const excluded: ExcludedStockEntry[] = [];

  for (const ev of allEvaluated) {
    if (ev.item.currentPriceCents <= 0) {
      excluded.push({ evaluated: ev, reason: 'Sem cotação definida (informe via brapi.dev ou manual).' });
    } else if (ev.effectiveCeilingCents === null) {
      excluded.push({ evaluated: ev, reason: 'Sem preço-teto calculável (cadastre dividendos ou teto manual).' });
    } else if (ev.isAboveCeiling) {
      excluded.push({
        evaluated: ev,
        reason: `Acima do preço-teto (${fmtBrlPlain(ev.item.currentPriceCents)} > ${fmtBrlPlain(ev.effectiveCeilingCents)}).`,
      });
    } else {
      eligible.push(ev);
    }
  }

  const margins = eligible.map((e) => e.marginToCeilingPercent ?? 0);
  const yields = eligible.map((e) => e.dividendYieldPercent);
  const validCosts = eligible
    .map((e) => e.nextLevelCostCents)
    .filter((c): c is number => c !== null && c >= 0);
  const weights = eligible.map((e) => e.portfolioWeightPercent);

  const wMargin = Math.max(0, config.weights.margin);
  const wYield = Math.max(0, config.weights.yield);
  const wLevelCost = Math.max(0, config.weights.levelCost);
  const wConc = Math.max(0, config.weights.concentration);
  const wSum = wMargin + wYield + wLevelCost + wConc;

  const scored = eligible.map((ev) => {
    const marginScore = normalizeHighBetter(margins, ev.marginToCeilingPercent ?? 0);
    const yieldScore = normalizeHighBetter(yields, ev.dividendYieldPercent);
    const levelCostScore =
      ev.nextLevelCostCents !== null && validCosts.length > 0
        ? normalizeLowBetter(validCosts, ev.nextLevelCostCents)
        : 50;
    const concentrationScore = normalizeLowBetter(weights, ev.portfolioWeightPercent);

    const totalScore =
      wSum > 0
        ? (marginScore * wMargin +
            yieldScore * wYield +
            levelCostScore * wLevelCost +
            concentrationScore * wConc) /
          wSum
        : (marginScore + yieldScore + levelCostScore + concentrationScore) / 4;

    return {
      evaluated: ev,
      totalScore: Math.round(totalScore * 10) / 10,
      marginScore: Math.round(marginScore),
      yieldScore: Math.round(yieldScore),
      levelCostScore: Math.round(levelCostScore),
      concentrationScore: Math.round(concentrationScore),
    };
  });

  scored.sort(
    (a, b) =>
      (b.evaluated.inPortfolio ? 1 : 0) - (a.evaluated.inPortfolio ? 1 : 0) ||
      b.totalScore - a.totalScore ||
      (b.evaluated.marginToCeilingPercent ?? 0) - (a.evaluated.marginToCeilingPercent ?? 0) ||
      a.evaluated.item.ticker.localeCompare(b.evaluated.item.ticker),
  );

  const ranked: RankedStockEntry[] = scored.map((entry, idx) => {
    const ev = entry.evaluated;
    const costPart =
      ev.nextLevelCostCents !== null
        ? `próximo nível em ${fmtBrlPlain(ev.nextLevelCostCents)}`
        : 'próximo nível não calculável';
    const marginPart =
      ev.marginToCeilingPercent !== null ? fmtPct(ev.marginToCeilingPercent) : '—';
    const groupNote = ev.inPortfolio
      ? 'Carteira (priorizada por já estar na carteira)'
      : 'Observando (listada após os ativos elegíveis da carteira)';
    const explanation = `#${idx + 1} ${ev.item.ticker} — ${groupNote} (${entry.totalScore.toFixed(1).replace('.', ',')} pts): margem de ${marginPart} até o teto, yield de ${fmtPct(ev.dividendYieldPercent)}, ${costPart} e peso de ${fmtPct(ev.portfolioWeightPercent)} na carteira.`;

    return {
      rank: idx + 1,
      evaluated: ev,
      totalScore: entry.totalScore,
      marginScore: entry.marginScore,
      yieldScore: entry.yieldScore,
      levelCostScore: entry.levelCostScore,
      concentrationScore: entry.concentrationScore,
      explanation,
    };
  });

  const portfolioEvaluated = allEvaluated.filter((e) => e.inPortfolio);
  const watchingEvaluated = allEvaluated.filter((e) => !e.inPortfolio);
  const portfolioRanked = ranked.filter((r) => r.evaluated.inPortfolio);
  const watchingRanked = ranked.filter((r) => !r.evaluated.inPortfolio);

  // Sugestão de compras inteiras com o aporte seguindo o ranking
  let remaining = budgetCents;
  const qtyById = new Map<string, number>();
  const noteById = new Map<string, string>();

  // Passada 1: tenta completar o próximo nível das ações ranqueadas na ordem #1 -> #N
  for (const r of ranked) {
    const price = r.evaluated.item.currentPriceCents;
    const missing = r.evaluated.sharesMissingForTargetLevel ?? 0;
    if (price <= 0 || remaining < price || missing <= 0) continue;
    const canBuy = Math.floor(remaining / price);
    const buy = Math.min(missing, canBuy);
    if (buy > 0) {
      qtyById.set(r.evaluated.item.id, buy);
      noteById.set(
        r.evaluated.item.id,
        buy >= missing
          ? `Completa o nível ${r.evaluated.targetLevel}`
          : `Avança rumo ao nível ${r.evaluated.targetLevel}`,
      );
      remaining -= buy * price;
    }
  }

  // Passada 2: com o que ainda sobrar, aloca na melhor ranqueada que couber
  for (const r of ranked) {
    const price = r.evaluated.item.currentPriceCents;
    if (price <= 0 || remaining < price) continue;
    const extra = Math.floor(remaining / price);
    if (extra > 0) {
      const prev = qtyById.get(r.evaluated.item.id) ?? 0;
      qtyById.set(r.evaluated.item.id, prev + extra);
      if (!noteById.has(r.evaluated.item.id)) {
        noteById.set(r.evaluated.item.id, `Melhor pontuação disponível (#${r.rank})`);
      } else {
        noteById.set(r.evaluated.item.id, `${noteById.get(r.evaluated.item.id)} + sobra do aporte`);
      }
      remaining -= extra * price;
    }
  }

  const purchaseItems: StockPurchaseSuggestion[] = [];
  for (const r of ranked) {
    const qty = qtyById.get(r.evaluated.item.id) ?? 0;
    if (qty <= 0) continue;
    purchaseItems.push({
      stockId: r.evaluated.item.id,
      ticker: r.evaluated.item.ticker,
      name: r.evaluated.item.name,
      rank: r.rank,
      priceCents: r.evaluated.item.currentPriceCents,
      quantityToBuy: qty,
      totalCostCents: qty * r.evaluated.item.currentPriceCents,
      note: noteById.get(r.evaluated.item.id) ?? '',
    });
  }

  const totalSpentCents = purchaseItems.reduce((s, i) => s + i.totalCostCents, 0);

  return {
    totalPortfolioCents,
    allEvaluated,
    portfolioEvaluated,
    watchingEvaluated,
    ranked,
    portfolioRanked,
    watchingRanked,
    excluded,
    purchasePlan: {
      budgetCents,
      items: purchaseItems,
      totalSpentCents,
      leftoverCents: Math.max(0, budgetCents - totalSpentCents),
    },
  };
}

export type StockCompareSortKey =
  | 'ticker'
  | 'score'
  | 'price'
  | 'ceiling'
  | 'margin'
  | 'yield'
  | 'level'
  | 'nextLevelCost'
  | 'weight'
  | 'graham';

export type SortDirection = 'asc' | 'desc';

export interface ComparedStockRow {
  evaluated: EvaluatedStockItem;
  rank: number | null;
  totalScore: number | null;
  excludeReason: string | null;
}

export function buildComparedStockRows(ranking: StockRankingResult): ComparedStockRow[] {
  const rows: ComparedStockRow[] = ranking.ranked.map((r) => ({
    evaluated: r.evaluated,
    rank: r.rank,
    totalScore: r.totalScore,
    excludeReason: null,
  }));
  for (const ex of ranking.excluded) {
    rows.push({
      evaluated: ex.evaluated,
      rank: null,
      totalScore: null,
      excludeReason: ex.reason,
    });
  }
  return rows;
}

function getCompareSortValue(row: ComparedStockRow, key: StockCompareSortKey): number | string | null {
  const ev = row.evaluated;
  switch (key) {
    case 'ticker':
      return ev.item.ticker;
    case 'score':
      return row.totalScore;
    case 'price':
      return ev.item.currentPriceCents > 0 ? ev.item.currentPriceCents : null;
    case 'ceiling':
      return ev.effectiveCeilingCents;
    case 'margin':
      return ev.marginToCeilingPercent;
    case 'yield':
      return ev.dividendYieldPercent;
    case 'level':
      return ev.currentLevel;
    case 'nextLevelCost':
      return ev.nextLevelCostCents;
    case 'weight':
      return ev.portfolioWeightPercent;
    case 'graham':
      return ev.grahamPriceCents;
  }
}

/**
 * Ordena linhas da tabela "Comparar ações", mantendo valores nulos/não calculáveis sempre ao final.
 */
export function sortComparedStocks(
  rows: ComparedStockRow[],
  sortKey: StockCompareSortKey,
  direction: SortDirection,
): ComparedStockRow[] {
  const factor = direction === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = getCompareSortValue(a, sortKey);
    const vb = getCompareSortValue(b, sortKey);

    if (va === null && vb === null) {
      return a.evaluated.item.ticker.localeCompare(b.evaluated.item.ticker);
    }
    if (va === null) return 1;
    if (vb === null) return -1;

    if (typeof va === 'string' && typeof vb === 'string') {
      return va.localeCompare(vb) * factor;
    }

    const diff = (Number(va) - Number(vb)) * factor;
    if (diff !== 0) return diff;
    return a.evaluated.item.ticker.localeCompare(b.evaluated.item.ticker);
  });
}
