import type {
  BucketKey,
  InvestmentAsset,
  StockAssistantItem,
} from './types';

function normalizeNameForCompare(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeAssetTicker(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  return cleaned.length > 0 ? cleaned : undefined;
}

export function extractTickerFromText(text: string): string | undefined {
  const match = text.toUpperCase().match(/\b([A-Z]{4}\d{1,2})\b/);
  return match ? match[1] : undefined;
}

/**
 * Calcula o valor efetivo do ativo em centavos.
 * Quando quantity e unitPriceCents estão definidos, usa quantity × unitPriceCents
 * (garantindo que Observando com quantity = 0 contribua 0 para a carteira e gráficos).
 */
export function getEffectiveAssetValueCents(asset: InvestmentAsset): number {
  if (asset.quantity !== undefined && asset.unitPriceCents !== undefined) {
    return Math.max(0, Math.floor(asset.quantity)) * Math.max(0, Math.round(asset.unitPriceCents));
  }
  return Math.max(0, Math.round(asset.valueCents));
}

export function isAssetObserving(asset: InvestmentAsset): boolean {
  if (asset.quantity !== undefined) {
    return Math.floor(asset.quantity) <= 0;
  }
  return getEffectiveAssetValueCents(asset) <= 0;
}

export function isAssetInPortfolio(asset: InvestmentAsset): boolean {
  return !isAssetObserving(asset);
}

export function isStockTrackableAsset(asset: InvestmentAsset): boolean {
  return Boolean(asset.stockData) || Boolean(normalizeAssetTicker(asset.ticker));
}

export function assetToStockItem(asset: InvestmentAsset): StockAssistantItem {
  const sd = asset.stockData;
  const ticker =
    normalizeAssetTicker(asset.ticker) ??
    extractTickerFromText(asset.name) ??
    asset.name.trim().toUpperCase();
  const quantity =
    asset.quantity !== undefined ? Math.max(0, Math.floor(asset.quantity)) : 0;
  const currentPriceCents =
    asset.unitPriceCents !== undefined
      ? Math.max(0, Math.round(asset.unitPriceCents))
      : quantity > 0
        ? Math.round(Math.max(0, asset.valueCents) / quantity)
        : 0;

  return {
    id: asset.id,
    ticker,
    name: asset.name,
    bucketKey: asset.bucketKey,
    assetType: asset.assetType,
    quantity,
    currentPriceCents,
    priceUpdatedAt: sd?.priceUpdatedAt ?? null,
    priceSource: sd?.priceSource ?? 'manual',
    annualDividends: sd?.annualDividends ? sd.annualDividends.map((d) => ({ ...d })) : [],
    ttmDividendPerShareCents: sd?.ttmDividendPerShareCents ?? 0,
    paymentsPerYear: sd?.paymentsPerYear ?? 4,
    minYieldPercent: sd?.minYieldPercent,
    manualCeilingCents: sd?.manualCeilingCents,
    targetLevelOverride: sd?.targetLevelOverride,
    lpaCents: sd?.lpaCents,
    vpaCents: sd?.vpaCents,
    pvp: sd?.pvp,
    roePercent: sd?.roePercent,
    debtIndicator: sd?.debtIndicator,
    fieldOrigins: sd?.fieldOrigins ? { ...sd.fieldOrigins } : undefined,
    notes: asset.notes,
    updatedAt: asset.updatedAt,
  };
}

export function stockItemToAsset(
  item: StockAssistantItem,
  bucketKey: BucketKey = item.bucketKey ?? 'risk',
  assetType: string = item.assetType ?? 'Ação',
): InvestmentAsset {
  const ticker = normalizeAssetTicker(item.ticker) ?? item.ticker.trim().toUpperCase();
  const quantity = Math.max(0, Math.floor(item.quantity));
  const unitPriceCents = Math.max(0, Math.round(item.currentPriceCents));
  const valueCents = quantity * unitPriceCents;

  return {
    id: item.id,
    bucketKey,
    name: item.name?.trim() || ticker,
    assetType,
    valueCents,
    ticker,
    quantity,
    unitPriceCents,
    stockData: {
      priceUpdatedAt: item.priceUpdatedAt,
      priceSource: item.priceSource,
      annualDividends: item.annualDividends.map((d) => ({ ...d })),
      ttmDividendPerShareCents: Math.max(0, Math.round(item.ttmDividendPerShareCents)),
      paymentsPerYear: Math.max(0, Math.round(item.paymentsPerYear)),
      minYieldPercent: item.minYieldPercent,
      manualCeilingCents: item.manualCeilingCents,
      targetLevelOverride: item.targetLevelOverride,
      lpaCents: item.lpaCents,
      vpaCents: item.vpaCents,
      pvp: item.pvp,
      roePercent: item.roePercent,
      debtIndicator: item.debtIndicator,
      fieldOrigins: item.fieldOrigins ? { ...item.fieldOrigins } : undefined,
    },
    notes: item.notes?.trim() || undefined,
    updatedAt: item.updatedAt || new Date().toISOString(),
  };
}

function getDuplicateReason(asset: InvestmentAsset, legacy: StockAssistantItem): string | null {
  const legacyTicker = normalizeAssetTicker(legacy.ticker);
  const assetTicker = normalizeAssetTicker(asset.ticker);

  if (legacyTicker && assetTicker && legacyTicker === assetTicker) {
    return `Mesmo código (${legacyTicker})`;
  }

  if (legacyTicker) {
    const escaped = legacyTicker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wordRegex = new RegExp(`\\b${escaped}\\b`, 'i');
    if (wordRegex.test(asset.name) || extractTickerFromText(asset.name) === legacyTicker) {
      return `Nome contém o código ${legacyTicker}`;
    }
  }

  const assetNorm = normalizeNameForCompare(asset.name);
  const legacyNorm = legacy.name ? normalizeNameForCompare(legacy.name) : '';
  if (
    assetNorm.length >= 4 &&
    legacyNorm.length >= 4 &&
    (assetNorm === legacyNorm ||
      assetNorm.includes(legacyNorm) ||
      legacyNorm.includes(assetNorm))
  ) {
    return `Nome semelhante ("${asset.name}" ↔ "${legacy.name}")`;
  }

  return null;
}

export interface LegacyDuplicateCandidate {
  legacyStock: StockAssistantItem;
  matchingAsset: InvestmentAsset;
  reason: string;
}

export interface LegacyClassificationResult {
  alreadyMigratedIds: string[];
  safeToAutoMigrate: StockAssistantItem[];
  duplicateCandidates: LegacyDuplicateCandidate[];
}

/**
 * Classifica os itens legados de `settings.stockAssistant.items` comparando com `investmentAssets`.
 * Nunca une duplicados silenciosamente: separa candidatos para revisão do usuário.
 */
export function classifyLegacyStockItems(
  assets: InvestmentAsset[],
  legacyItems: StockAssistantItem[],
): LegacyClassificationResult {
  const existingIds = new Set(assets.map((a) => a.id));
  const alreadyMigratedIds: string[] = [];
  const safeToAutoMigrate: StockAssistantItem[] = [];
  const duplicateCandidates: LegacyDuplicateCandidate[] = [];

  for (const legacy of legacyItems) {
    if (existingIds.has(legacy.id)) {
      alreadyMigratedIds.push(legacy.id);
      continue;
    }

    let matched: { asset: InvestmentAsset; reason: string } | null = null;
    for (const asset of assets) {
      const reason = getDuplicateReason(asset, legacy);
      if (reason) {
        matched = { asset, reason };
        break;
      }
    }

    if (matched) {
      duplicateCandidates.push({
        legacyStock: legacy,
        matchingAsset: matched.asset,
        reason: matched.reason,
      });
    } else {
      safeToAutoMigrate.push(legacy);
    }
  }

  return {
    alreadyMigratedIds,
    safeToAutoMigrate,
    duplicateCandidates,
  };
}

function combineNotes(a?: string, b?: string): string | undefined {
  const cleanA = a?.trim() ?? '';
  const cleanB = b?.trim() ?? '';
  if (!cleanA && !cleanB) return undefined;
  if (!cleanA) return cleanB;
  if (!cleanB) return cleanA;
  if (cleanA.toLowerCase().includes(cleanB.toLowerCase())) return cleanA;
  if (cleanB.toLowerCase().includes(cleanA.toLowerCase())) return cleanB;
  return `${cleanA} • ${cleanB}`;
}

/**
 * Une um item legado do Assistente em um ativo existente da carteira,
 * preservando id, faixa (bucketKey) e nome descritivo.
 */
export function mergeLegacyStockIntoAsset(
  existing: InvestmentAsset,
  legacy: StockAssistantItem,
): InvestmentAsset {
  const ticker = normalizeAssetTicker(legacy.ticker) ?? normalizeAssetTicker(existing.ticker);
  const quantity = Math.max(0, Math.floor(legacy.quantity));
  const unitPriceCents = Math.max(0, Math.round(legacy.currentPriceCents));

  let valueCents: number;
  if (quantity === 0) {
    valueCents = 0;
  } else if (unitPriceCents > 0) {
    valueCents = quantity * unitPriceCents;
  } else {
    valueCents = Math.max(0, Math.round(existing.valueCents));
  }

  const keepExistingName = existing.name.trim().length > 0;
  const assetType =
    existing.assetType && existing.assetType !== 'Outro'
      ? existing.assetType
      : legacy.assetType || 'Ação';

  return {
    ...existing,
    ticker,
    name: keepExistingName ? existing.name : legacy.name?.trim() || ticker || existing.name,
    assetType,
    quantity,
    unitPriceCents,
    valueCents,
    stockData: {
      priceUpdatedAt: legacy.priceUpdatedAt,
      priceSource: legacy.priceSource,
      annualDividends: legacy.annualDividends.map((d) => ({ ...d })),
      ttmDividendPerShareCents: Math.max(0, Math.round(legacy.ttmDividendPerShareCents)),
      paymentsPerYear: Math.max(0, Math.round(legacy.paymentsPerYear)),
      minYieldPercent: legacy.minYieldPercent,
      manualCeilingCents: legacy.manualCeilingCents,
      targetLevelOverride: legacy.targetLevelOverride,
      lpaCents: legacy.lpaCents,
      vpaCents: legacy.vpaCents,
      pvp: legacy.pvp,
      roePercent: legacy.roePercent,
      debtIndicator: legacy.debtIndicator,
      fieldOrigins: legacy.fieldOrigins ? { ...legacy.fieldOrigins } : undefined,
    },
    notes: combineNotes(existing.notes, legacy.notes),
    updatedAt: new Date().toISOString(),
  };
}

export interface AssetDuplicatePair {
  pairKey: string;
  primary: InvestmentAsset;
  duplicate: InvestmentAsset;
  reason: string;
}

/**
 * Encontra possíveis duplicados internos já dentro de `investmentAssets`.
 */
export function findInternalAssetDuplicates(assets: InvestmentAsset[]): AssetDuplicatePair[] {
  const pairs: AssetDuplicatePair[] = [];
  for (let i = 0; i < assets.length; i += 1) {
    for (let j = i + 1; j < assets.length; j += 1) {
      const a = assets[i];
      const b = assets[j];
      const tickerA = normalizeAssetTicker(a.ticker) ?? extractTickerFromText(a.name);
      const tickerB = normalizeAssetTicker(b.ticker) ?? extractTickerFromText(b.name);
      const normA = normalizeNameForCompare(a.name);
      const normB = normalizeNameForCompare(b.name);

      let reason: string | null = null;
      if (tickerA && tickerB && tickerA === tickerB) {
        reason = `Mesmo código (${tickerA})`;
      } else if (normA.length >= 4 && normB.length >= 4 && normA === normB) {
        reason = `Mesmo nome ("${a.name}")`;
      }

      if (reason) {
        // Prioriza o ativo que já tem stockData ou maior valor
        const aScore = (a.stockData ? 10 : 0) + (a.ticker ? 5 : 0) + (getEffectiveAssetValueCents(a) > 0 ? 1 : 0);
        const bScore = (b.stockData ? 10 : 0) + (b.ticker ? 5 : 0) + (getEffectiveAssetValueCents(b) > 0 ? 1 : 0);
        const primary = bScore > aScore ? b : a;
        const duplicate = bScore > aScore ? a : b;
        const sortedIds = [primary.id, duplicate.id].sort().join('::');
        pairs.push({
          pairKey: sortedIds,
          primary,
          duplicate,
          reason,
        });
      }
    }
  }
  return pairs;
}

/**
 * Une dois ativos internos preservando o id e faixa de `primary` e somando/combinando dados sem perda.
 */
export function mergeTwoAssets(
  primary: InvestmentAsset,
  duplicate: InvestmentAsset,
): InvestmentAsset {
  const ticker =
    normalizeAssetTicker(primary.ticker) ??
    normalizeAssetTicker(duplicate.ticker) ??
    extractTickerFromText(primary.name) ??
    extractTickerFromText(duplicate.name);

  const stockData = primary.stockData ?? duplicate.stockData;
  const hasQty = primary.quantity !== undefined || duplicate.quantity !== undefined;
  const quantity = hasQty
    ? Math.max(0, Math.floor(primary.quantity ?? 0)) + Math.max(0, Math.floor(duplicate.quantity ?? 0))
    : undefined;
  const unitPriceCents =
    primary.unitPriceCents && primary.unitPriceCents > 0
      ? primary.unitPriceCents
      : duplicate.unitPriceCents && duplicate.unitPriceCents > 0
        ? duplicate.unitPriceCents
        : primary.unitPriceCents ?? duplicate.unitPriceCents;

  let valueCents: number;
  if (quantity !== undefined && unitPriceCents !== undefined && unitPriceCents > 0) {
    valueCents = quantity * unitPriceCents;
  } else {
    valueCents = getEffectiveAssetValueCents(primary) + getEffectiveAssetValueCents(duplicate);
  }

  return {
    ...primary,
    ticker,
    assetType:
      primary.assetType && primary.assetType !== 'Outro'
        ? primary.assetType
        : duplicate.assetType || primary.assetType,
    quantity,
    unitPriceCents,
    valueCents,
    stockData: stockData ? { ...stockData, annualDividends: stockData.annualDividends.map((d) => ({ ...d })) } : undefined,
    notes: combineNotes(primary.notes, duplicate.notes),
    updatedAt: new Date().toISOString(),
  };
}
