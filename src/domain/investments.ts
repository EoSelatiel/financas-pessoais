import { getEffectiveAssetValueCents } from './assetUnification';
import { addMonths, formatMonthShort, getNextMonth, getTodayIso } from './money';
import type {
  BucketKey,
  DividendRecord,
  HybridLimitType,
  InvestmentAsset,
  InvestmentStrategy,
  InvestorProfileResult,
  SimulatorConfig,
  StrategyBucket,
} from './types';

export const BUCKET_ORDER: BucketKey[] = ['conservative', 'moderate', 'risk'];

export const BUCKET_COLORS: Record<BucketKey, string> = {
  conservative: '#D5EBC8', // Verde menta suave
  moderate: '#F3F0B5', // Amarelo suave
  risk: '#D9CEF5', // Lilás suave
};

/**
 * Estratégia inicial: 3 faixas com nomes editáveis, descrições vazias e porcentagens VAZIAS (null).
 * Sem modelos prontos ou percentuais pré-definidos.
 */
export function createEmptyStrategy(): InvestmentStrategy {
  return {
    id: 'strategy',
    buckets: [
      {
        key: 'conservative',
        name: 'Conservador',
        description: '',
        targetPercent: null,
      },
      {
        key: 'moderate',
        name: 'Médio',
        description: '',
        targetPercent: null,
      },
      {
        key: 'risk',
        name: 'Risco',
        description: '',
        targetPercent: null,
      },
    ],
    updatedAt: new Date().toISOString(),
  };
}

export interface StrategyValidation {
  isValid: boolean;
  hasEmptyFields: boolean;
  hasOutOfRange: boolean;
  sum: number;
  remainingTo100: number; // positivo = falta, negativo = sobra
  statusText: string;
}

/**
 * Valida se todas as 3 faixas estão preenchidas (0 a 100) e somam exatamente 100%.
 */
export function validateStrategyTargets(buckets: StrategyBucket[]): StrategyValidation {
  const hasEmptyFields = buckets.some(
    (b) => b.targetPercent === null || Number.isNaN(b.targetPercent),
  );
  const hasOutOfRange = buckets.some(
    (b) =>
      b.targetPercent !== null &&
      !Number.isNaN(b.targetPercent) &&
      (b.targetPercent < 0 || b.targetPercent > 100),
  );

  const rawSum = buckets.reduce((acc, b) => {
    if (b.targetPercent === null || Number.isNaN(b.targetPercent)) return acc;
    return acc + b.targetPercent;
  }, 0);

  const sum = Math.round(rawSum * 100) / 100;
  const remainingTo100 = Math.round((100 - sum) * 100) / 100;

  if (hasOutOfRange) {
    return {
      isValid: false,
      hasEmptyFields,
      hasOutOfRange: true,
      sum,
      remainingTo100,
      statusText: 'Cada faixa deve estar entre 0% e 100%.',
    };
  }

  if (hasEmptyFields) {
    const missingText =
      remainingTo100 > 0
        ? `Faltam ${formatPct(remainingTo100)}% para fechar 100%.`
        : remainingTo100 < 0
          ? `Sobram ${formatPct(Math.abs(remainingTo100))}% acima de 100%.`
          : 'Preencha as 3 faixas (use 0 se não quiser alocar em uma faixa).';
    return {
      isValid: false,
      hasEmptyFields: true,
      hasOutOfRange: false,
      sum,
      remainingTo100,
      statusText: missingText,
    };
  }

  if (Math.abs(remainingTo100) > 0.001) {
    return {
      isValid: false,
      hasEmptyFields: false,
      hasOutOfRange: false,
      sum,
      remainingTo100,
      statusText:
        remainingTo100 > 0
          ? `Faltam ${formatPct(remainingTo100)}% para completar 100%.`
          : `Passou de 100% — sobram ${formatPct(Math.abs(remainingTo100))}%.`,
    };
  }

  return {
    isValid: true,
    hasEmptyFields: false,
    hasOutOfRange: false,
    sum: 100,
    remainingTo100: 0,
    statusText: 'Soma exata de 100%. Estratégia pronta para salvar.',
  };
}

function formatPct(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ',');
}

export interface BucketComparisonRow {
  key: BucketKey;
  name: string;
  description: string;
  color: string;
  currentCents: number;
  currentPercent: number;
  targetPercent: number;
  targetCents: number;
  diffCents: number; // currentCents - targetCents (positivo = acima do alvo, negativo = abaixo)
  includedTravelCents: number;
}

export interface PortfolioComparison {
  totalCents: number;
  isStrategyValid: boolean;
  validation: StrategyValidation;
  rows: BucketComparisonRow[];
  zeroTargetWithBalance: BucketComparisonRow[];
}

export interface TravelStrategyInclusion {
  include: boolean;
  bucketKey: BucketKey;
  valueCents: number;
}

export function computePortfolioComparison(
  strategy: InvestmentStrategy,
  assets: InvestmentAsset[],
  travelExtra?: TravelStrategyInclusion,
): PortfolioComparison {
  const validation = validateStrategyTargets(strategy.buckets);

  const byKey = new Map<BucketKey, StrategyBucket>(strategy.buckets.map((b) => [b.key, b]));
  const totals = new Map<BucketKey, number>();
  for (const key of BUCKET_ORDER) totals.set(key, 0);

  for (const asset of assets) {
    totals.set(
      asset.bucketKey,
      (totals.get(asset.bucketKey) ?? 0) + getEffectiveAssetValueCents(asset),
    );
  }

  let includedTravelCents = 0;
  if (travelExtra?.include && travelExtra.valueCents > 0) {
    includedTravelCents = Math.max(0, travelExtra.valueCents);
    totals.set(
      travelExtra.bucketKey,
      (totals.get(travelExtra.bucketKey) ?? 0) + includedTravelCents,
    );
  }

  const totalCents = Array.from(totals.values()).reduce((a, b) => a + b, 0);

  const rows: BucketComparisonRow[] = BUCKET_ORDER.map((key) => {
    const bucket = byKey.get(key) ?? {
      key,
      name: key,
      description: '',
      targetPercent: null,
    };
    const currentCents = totals.get(key) ?? 0;
    const currentPercent = totalCents > 0 ? (currentCents / totalCents) * 100 : 0;
    const targetPercent = bucket.targetPercent ?? 0;
    const targetCents = validation.isValid ? Math.round((totalCents * targetPercent) / 100) : 0;
    const diffCents = validation.isValid ? currentCents - targetCents : 0;

    return {
      key,
      name: bucket.name || key,
      description: bucket.description || '',
      color: BUCKET_COLORS[key],
      currentCents,
      currentPercent,
      targetPercent,
      targetCents,
      diffCents,
      includedTravelCents:
        travelExtra?.include && travelExtra.bucketKey === key ? includedTravelCents : 0,
    };
  });

  const zeroTargetWithBalance = validation.isValid
    ? rows.filter((r) => r.targetPercent === 0 && r.currentCents > 0)
    : [];

  return {
    totalCents,
    isStrategyValid: validation.isValid,
    validation,
    rows,
    zeroTargetWithBalance,
  };
}

export type ContributionStrategyMode = 'proportional' | 'priority' | 'single';

export interface ContributionSimulationOptions {
  mode?: ContributionStrategyMode;
  priorityOrder?: BucketKey[];
  singleBucketKey?: BucketKey;
}

export interface ContributionBucketResult {
  key: BucketKey;
  name: string;
  color: string;
  targetPercent: number;
  currentCents: number;
  currentPercent: number;
  suggestedCents: number; // SEMPRE >= 0
  afterCents: number;
  afterPercent: number;
  percentDelta: number; // afterPercent - currentPercent
  afterTargetCents: number;
  afterDiffCents: number;
}

export interface ZeroTargetNotice {
  key: BucketKey;
  name: string;
  currentCents: number;
  currentPercent: number;
  afterPercent: number;
  message: string;
}

export interface ContributionSimulationResult {
  canSimulate: boolean;
  mode: ContributionStrategyMode;
  contributionCents: number;
  newTotalCents: number;
  rows: ContributionBucketResult[];
  insufficientToAlign: boolean;
  minContributionToAlignCents: number | null;
  alignmentMessage: string | null;
  zeroTargetNotices: ZeroTargetNotice[];
}

function normalizePriorityOrder(priorityOrder?: BucketKey[]): BucketKey[] {
  const result: BucketKey[] = [];
  if (Array.isArray(priorityOrder)) {
    for (const key of priorityOrder) {
      if (BUCKET_ORDER.includes(key) && !result.includes(key)) {
        result.push(key);
      }
    }
  }
  for (const key of BUCKET_ORDER) {
    if (!result.includes(key)) {
      result.push(key);
    }
  }
  return result;
}

/**
 * Simulador de aporte sem vender:
 * - Suporta 3 modos:
 *   1) 'proportional': distribui apenas nas faixas abaixo do alvo (NUNCA valores negativos).
 *   2) 'priority': segue a ordem definida pelo usuário, completando o alvo da 1ª faixa antes de passar para a próxima.
 *   3) 'single': concentra 100% do aporte em uma faixa escolhida e mostra o efeito nas porcentagens.
 * - Soma exata do aporte em centavos.
 */
export function simulateContributionWithoutSelling(
  comparison: PortfolioComparison,
  rawContributionCents: number,
  options?: ContributionSimulationOptions,
): ContributionSimulationResult {
  const contributionCents = Math.max(0, Math.round(rawContributionCents));
  const mode: ContributionStrategyMode = options?.mode ?? 'proportional';

  if (!comparison.isStrategyValid) {
    return {
      canSimulate: false,
      mode,
      contributionCents,
      newTotalCents: comparison.totalCents,
      rows: [],
      insufficientToAlign: false,
      minContributionToAlignCents: null,
      alignmentMessage: null,
      zeroTargetNotices: [],
    };
  }

  const newTotalCents = comparison.totalCents + contributionCents;
  let suggested: number[] = comparison.rows.map(() => 0);
  const singleBucketKey: BucketKey =
    options?.singleBucketKey && BUCKET_ORDER.includes(options.singleBucketKey)
      ? options.singleBucketKey
      : (comparison.rows[0]?.key ?? 'conservative');
  const priorityOrder = normalizePriorityOrder(options?.priorityOrder);

  if (contributionCents > 0) {
    if (mode === 'single') {
      const targetIdx = comparison.rows.findIndex((r) => r.key === singleBucketKey);
      if (targetIdx >= 0) {
        suggested[targetIdx] = contributionCents;
      }
    } else if (mode === 'priority') {
      let remainingCents = contributionCents;
      for (const key of priorityOrder) {
        if (remainingCents <= 0) break;
        const idx = comparison.rows.findIndex((r) => r.key === key);
        if (idx < 0) continue;
        const row = comparison.rows[idx];
        const targetAtNewTotal = Math.round((newTotalCents * row.targetPercent) / 100);
        const deficit = Math.max(0, targetAtNewTotal - row.currentCents);
        const alloc = Math.min(remainingCents, deficit);
        suggested[idx] += alloc;
        remainingCents -= alloc;
      }
      if (remainingCents > 0) {
        const fallbackKey =
          priorityOrder.find((k) => {
            const row = comparison.rows.find((r) => r.key === k);
            return row && row.targetPercent > 0;
          }) ?? priorityOrder[0];
        const fallbackIdx = comparison.rows.findIndex((r) => r.key === fallbackKey);
        if (fallbackIdx >= 0) {
          suggested[fallbackIdx] += remainingCents;
        }
      }
    } else {
      // Calcula déficit positivo de cada faixa no novo patrimônio total
      const rawDeficits = comparison.rows.map((row) => {
        const ideal = (newTotalCents * row.targetPercent) / 100;
        return Math.max(0, ideal - row.currentCents);
      });

      const totalDeficit = rawDeficits.reduce((sum, d) => sum + d, 0);

      if (totalDeficit > 0) {
        const exactShares = rawDeficits.map((d) => (d / totalDeficit) * contributionCents);
        const floors = exactShares.map((s) => Math.floor(s));
        let remainder = contributionCents - floors.reduce((sum, v) => sum + v, 0);

        const indicesByFrac = exactShares
          .map((s, idx) => ({ idx, frac: s - floors[idx], deficit: rawDeficits[idx] }))
          .filter((item) => item.deficit > 0)
          .sort((a, b) => b.frac - a.frac || b.deficit - a.deficit);

        suggested = [...floors];
        let pointer = 0;
        while (remainder > 0 && indicesByFrac.length > 0) {
          suggested[indicesByFrac[pointer % indicesByFrac.length].idx] += 1;
          remainder -= 1;
          pointer += 1;
        }
      } else {
        // Carteira totalmente zerada ou já exata: distribui pela própria meta
        const exactShares = comparison.rows.map((r) => (contributionCents * r.targetPercent) / 100);
        const floors = exactShares.map((s) => Math.floor(s));
        let remainder = contributionCents - floors.reduce((sum, v) => sum + v, 0);
        const indices = exactShares
          .map((s, idx) => ({ idx, frac: s - floors[idx], target: comparison.rows[idx].targetPercent }))
          .filter((item) => item.target > 0)
          .sort((a, b) => b.frac - a.frac || b.target - a.target);
        suggested = [...floors];
        let pointer = 0;
        while (remainder > 0 && indices.length > 0) {
          suggested[indices[pointer % indices.length].idx] += 1;
          remainder -= 1;
          pointer += 1;
        }
      }
    }
  }

  const rows: ContributionBucketResult[] = comparison.rows.map((row, idx) => {
    const suggestedCents = Math.max(0, suggested[idx] ?? 0);
    const afterCents = row.currentCents + suggestedCents;
    const afterPercent = newTotalCents > 0 ? (afterCents / newTotalCents) * 100 : 0;
    const percentDelta = afterPercent - row.currentPercent;
    const afterTargetCents = Math.round((newTotalCents * row.targetPercent) / 100);
    const afterDiffCents = afterCents - afterTargetCents;

    return {
      key: row.key,
      name: row.name,
      color: row.color,
      targetPercent: row.targetPercent,
      currentCents: row.currentCents,
      currentPercent: row.currentPercent,
      suggestedCents,
      afterCents,
      afterPercent,
      percentDelta,
      afterTargetCents,
      afterDiffCents,
    };
  });

  // Verifica se há faixa com alvo 0% e saldo > 0 (ou que recebeu aporte no modo single)
  const zeroTargetNotices: ZeroTargetNotice[] = rows
    .filter((r) => r.targetPercent === 0 && (r.currentCents > 0 || r.suggestedCents > 0))
    .map((r) => {
      const isSingleSelected = mode === 'single' && r.key === singleBucketKey && r.suggestedCents > 0;
      return {
        key: r.key,
        name: r.name,
        currentCents: r.currentCents,
        currentPercent: r.currentPercent,
        afterPercent: r.afterPercent,
        message: isSingleSelected
          ? `A faixa "${r.name}" tem alvo 0%, mas foi escolhida para receber todo o aporte. O percentual dela aumenta (${r.currentPercent.toFixed(1).replace('.', ',')}% → ${r.afterPercent.toFixed(1).replace('.', ',')}%), afastando a carteira da estratégia.`
          : `A faixa "${r.name}" tem alvo 0%, mas possui saldo. Sem vender, o percentual dela diminui com novos aportes (${r.currentPercent.toFixed(1).replace('.', ',')}% → ${r.afterPercent.toFixed(1).replace('.', ',')}%), mas nunca chega a 0%.`,
      };
    });

  // Calcula se o aporte foi suficiente para alinhar todas as faixas com alvo > 0%
  const positiveRows = rows.filter((r) => r.targetPercent > 0);
  const maxPercentDeviation = positiveRows.reduce(
    (max, r) => Math.max(max, Math.abs(r.afterPercent - r.targetPercent)),
    0,
  );

  // Calcula o aporte mínimo para alinhar (apenas quando não há faixa 0% com saldo e não está em modo single)
  let minContributionToAlignCents: number | null = null;
  if (mode !== 'single' && zeroTargetNotices.length === 0) {
    const requiredTotal = comparison.rows
      .filter((r) => r.targetPercent > 0)
      .reduce((maxTotal, r) => Math.max(maxTotal, (r.currentCents * 100) / r.targetPercent), 0);
    minContributionToAlignCents = Math.max(0, Math.ceil(requiredTotal - comparison.totalCents));
  }

  const insufficientToAlign =
    mode !== 'single' &&
    zeroTargetNotices.length === 0 &&
    minContributionToAlignCents !== null &&
    contributionCents < minContributionToAlignCents &&
    maxPercentDeviation > 0.25;

  let alignmentMessage: string | null = null;
  if (contributionCents > 0) {
    if (mode === 'single') {
      const chosenRow = rows.find((r) => r.key === singleBucketKey);
      const chosenName = chosenRow?.name ?? singleBucketKey;
      alignmentMessage =
        chosenRow && chosenRow.targetPercent === 0
          ? `Todo o aporte será direcionado para "${chosenName}" (alvo 0%). Veja abaixo o efeito nas porcentagens de cada faixa.`
          : `Todo o aporte será direcionado para "${chosenName}". Veja abaixo o efeito nas porcentagens de cada faixa.`;
    } else if (mode === 'priority') {
      if (zeroTargetNotices.length > 0) {
        alignmentMessage =
          'O aporte seguiu sua ordem de prioridade apenas nas faixas com alvo acima de 0%. Como existe saldo em faixa com alvo 0%, o alinhamento completo só ocorre com realocação (venda).';
      } else if (maxPercentDeviation <= 0.25) {
        alignmentMessage = 'Ótimo! Seguindo sua ordem de prioridade, a carteira fica alinhada à estratégia.';
      } else {
        alignmentMessage =
          'O aporte seguiu sua ordem de prioridade, completando primeiro o alvo das faixas no topo.';
      }
    } else {
      if (zeroTargetNotices.length > 0) {
        alignmentMessage =
          'O aporte foi direcionado apenas às faixas com alvo acima de 0%. Como existe saldo em faixa com alvo 0%, o alinhamento completo só ocorre com realocação (venda).';
      } else if (insufficientToAlign && minContributionToAlignCents !== null) {
        alignmentMessage = `Esse aporte ainda não é suficiente para alinhar todas as faixas sem vender. O valor foi direcionado apenas às faixas mais defasadas.`;
      } else if (maxPercentDeviation <= 0.25) {
        alignmentMessage = 'Ótimo! Com esse aporte sua carteira fica alinhada à estratégia.';
      }
    }
  }

  return {
    canSimulate: true,
    mode,
    contributionCents,
    newTotalCents,
    rows,
    insufficientToAlign,
    minContributionToAlignCents,
    alignmentMessage,
    zeroTargetNotices,
  };
}

// ==========================================
// SIMULADOR DE APORTE (AUTOMÁTICO / MANUAL / HÍBRIDO)
// ==========================================
export function createDefaultSimulatorConfig(): SimulatorConfig {
  return {
    mode: 'automatic',
    monthlyContributionCents: 0,
    manualTargetsCents: {
      conservative: 0,
      moderate: 0,
      risk: 0,
    },
    manualPriorityOrder: [...BUCKET_ORDER],
    hybridFocusBucket: 'risk',
    hybridMonths: 3,
    hybridLimitType: 'percent',
    hybridLimitPercent: 30,
    hybridLimitCents: 0,
  };
}

export interface ManualContributionRow extends ContributionBucketResult {
  manualTargetCents: number;
  remainingToManualTargetCents: number;
}

export interface ManualContributionResult {
  canSimulate: boolean;
  totalBeforeCents: number;
  contributionCents: number;
  totalAfterCents: number;
  priorityOrder: BucketKey[];
  rows: ManualContributionRow[];
  overflowCents: number;
  message: string | null;
}

function distributeByTargetsCents(
  amountCents: number,
  targetPercents: number[],
): number[] {
  const safeAmount = Math.max(0, Math.round(amountCents));
  const out = targetPercents.map(() => 0);
  if (safeAmount === 0) return out;

  const totalPct = targetPercents.reduce((s, p) => s + Math.max(0, p), 0);
  if (totalPct <= 0) {
    out[0] = safeAmount;
    return out;
  }

  const exactShares = targetPercents.map((p) => (Math.max(0, p) / totalPct) * safeAmount);
  const floors = exactShares.map((s) => Math.floor(s));
  let remainder = safeAmount - floors.reduce((s, v) => s + v, 0);
  const order = exactShares
    .map((s, idx) => ({ idx, frac: s - floors[idx], pct: targetPercents[idx] }))
    .filter((x) => x.pct > 0)
    .sort((a, b) => b.frac - a.frac || b.pct - a.pct);

  const result = [...floors];
  let pointer = 0;
  while (remainder > 0 && order.length > 0) {
    result[order[pointer % order.length].idx] += 1;
    remainder -= 1;
    pointer += 1;
  }
  return result;
}

/**
 * Simulador Manual: preenche primeiro o que falta para a meta em R$ de cada faixa na ordem de prioridade.
 * Se sobrar aporte após bater todas as metas em R$, distribui o excedente pela estratégia.
 */
export function simulateManualContribution(
  comparison: PortfolioComparison,
  rawContributionCents: number,
  manualTargetsCents: Record<BucketKey, number>,
  rawPriorityOrder?: BucketKey[],
): ManualContributionResult {
  const contributionCents = Math.max(0, Math.round(rawContributionCents));
  const priorityOrder = normalizePriorityOrder(rawPriorityOrder);
  const totalBeforeCents = comparison.totalCents;
  const totalAfterCents = totalBeforeCents + contributionCents;

  if (!comparison.isStrategyValid) {
    return {
      canSimulate: false,
      totalBeforeCents,
      contributionCents,
      totalAfterCents,
      priorityOrder,
      rows: [],
      overflowCents: 0,
      message: null,
    };
  }

  const suggested = comparison.rows.map(() => 0);
  let remainingCents = contributionCents;

  if (remainingCents > 0) {
    for (const key of priorityOrder) {
      if (remainingCents <= 0) break;
      const idx = comparison.rows.findIndex((r) => r.key === key);
      if (idx < 0) continue;
      const row = comparison.rows[idx];
      const targetCents = Math.max(0, Math.round(manualTargetsCents[key] ?? 0));
      const deficit = Math.max(0, targetCents - row.currentCents);
      const alloc = Math.min(remainingCents, deficit);
      suggested[idx] += alloc;
      remainingCents -= alloc;
    }
  }

  const overflowCents = remainingCents;
  if (overflowCents > 0) {
    const extraShares = distributeByTargetsCents(
      overflowCents,
      comparison.rows.map((r) => r.targetPercent),
    );
    for (let i = 0; i < suggested.length; i += 1) {
      suggested[i] += extraShares[i];
    }
  }

  const rows: ManualContributionRow[] = comparison.rows.map((row, idx) => {
    const suggestedCents = Math.max(0, suggested[idx] ?? 0);
    const afterCents = row.currentCents + suggestedCents;
    const afterPercent = totalAfterCents > 0 ? (afterCents / totalAfterCents) * 100 : 0;
    const percentDelta = afterPercent - row.currentPercent;
    const afterTargetCents = Math.round((totalAfterCents * row.targetPercent) / 100);
    const afterDiffCents = afterCents - afterTargetCents;
    const manualTargetCents = Math.max(0, Math.round(manualTargetsCents[row.key] ?? 0));
    const remainingToManualTargetCents = Math.max(0, manualTargetCents - afterCents);

    return {
      key: row.key,
      name: row.name,
      color: row.color,
      targetPercent: row.targetPercent,
      currentCents: row.currentCents,
      currentPercent: row.currentPercent,
      suggestedCents,
      afterCents,
      afterPercent,
      percentDelta,
      afterTargetCents,
      afterDiffCents,
      manualTargetCents,
      remainingToManualTargetCents,
    };
  });

  const hasAnyManualTarget = priorityOrder.some(
    (k) => Math.max(0, Math.round(manualTargetsCents[k] ?? 0)) > 0,
  );
  let message: string | null = null;
  if (contributionCents > 0) {
    if (!hasAnyManualTarget) {
      message =
        'Nenhuma meta em R$ foi definida. O aporte foi distribuído automaticamente pelas porcentagens da estratégia.';
    } else if (overflowCents > 0) {
      message =
        'Todas as metas em R$ foram atingidas! O excedente foi distribuído pelas porcentagens da estratégia.';
    } else {
      message =
        'O aporte seguiu sua ordem de prioridade para preencher as metas em R$ de cada faixa.';
    }
  }

  return {
    canSimulate: true,
    totalBeforeCents,
    contributionCents,
    totalAfterCents,
    priorityOrder,
    rows,
    overflowCents,
    message,
  };
}

export type HybridPhase = 'balancing' | 'concentrating' | 'rebalancing';

export interface HybridMonthStep {
  monthIndex: number;
  month: string;
  monthLabel: string;
  phase: HybridPhase;
  phaseLabel: string;
  hitLimit: boolean;
  totalBeforeCents: number;
  totalAfterCents: number;
  allocations: Record<BucketKey, number>;
  afterCents: Record<BucketKey, number>;
  afterPercents: Record<BucketKey, number>;
  rows: ContributionBucketResult[];
}

export interface HybridProjectionResult {
  canSimulate: boolean;
  monthlyContributionCents: number;
  focusBucketKey: BucketKey;
  focusMonths: number;
  limitType: HybridLimitType;
  limitValue: number;
  balancingMonths: number;
  concentratingMonths: number;
  rebalancingMonths: number;
  limitReachedMonth: number | null;
  steps: HybridMonthStep[];
  summaryMessage: string | null;
}

function isPositiveTargetsAligned(
  balances: number[],
  targets: number[],
  tolerancePp = 0.5,
): boolean {
  const positiveIndices = targets
    .map((t, idx) => ({ t, idx }))
    .filter((item) => item.t > 0);
  if (positiveIndices.length === 0) return true;

  const positiveSum = positiveIndices.reduce((s, item) => s + balances[item.idx], 0);
  if (positiveSum <= 0) return false;

  const targetSum = positiveIndices.reduce((s, item) => s + item.t, 0);
  const maxDev = positiveIndices.reduce((max, item) => {
    const actualPct = (balances[item.idx] / positiveSum) * 100;
    const expectedPct = (item.t / targetSum) * 100;
    return Math.max(max, Math.abs(actualPct - expectedPct));
  }, 0);
  return maxDev <= tolerancePp;
}

function allocateDeficitCents(
  balances: number[],
  targets: number[],
  amountCents: number,
  excludeIdx?: number,
): number[] {
  const safeAmount = Math.max(0, Math.round(amountCents));
  const alloc = balances.map(() => 0);
  if (safeAmount <= 0) return alloc;

  const newTotal = balances.reduce((s, v) => s + v, 0) + safeAmount;
  const deficits = balances.map((b, idx) => {
    if (excludeIdx !== undefined && idx === excludeIdx) return 0;
    if (targets[idx] <= 0) return 0;
    const ideal = (newTotal * targets[idx]) / 100;
    return Math.max(0, ideal - b);
  });

  const totalDeficit = deficits.reduce((s, d) => s + d, 0);
  if (totalDeficit > 0) {
    const exactShares = deficits.map((d) => (d / totalDeficit) * safeAmount);
    const floors = exactShares.map((s) => Math.floor(s));
    let remainder = safeAmount - floors.reduce((s, v) => s + v, 0);
    const order = exactShares
      .map((s, idx) => ({ idx, frac: s - floors[idx], d: deficits[idx] }))
      .filter((item) => item.d > 0)
      .sort((a, b) => b.frac - a.frac || b.d - a.d);

    let ptr = 0;
    while (remainder > 0 && order.length > 0) {
      floors[order[ptr % order.length].idx] += 1;
      remainder -= 1;
      ptr += 1;
    }
    return floors;
  }

  // Fallback: distribui pelas metas (respeitando exclusão)
  const fallbackTargets = targets.map((t, idx) =>
    excludeIdx !== undefined && idx === excludeIdx ? 0 : t,
  );
  return distributeByTargetsCents(safeAmount, fallbackTargets);
}

/**
 * Simulador Híbrido mês a mês:
 * 1) Equilibra pelas porcentagens da estratégia (pula se já equilibrada).
 * 2) Concentra na faixa escolhida por até `hybridMonths` meses respeitando o limite (% ou R$).
 * 3) Reequilibra pelas porcentagens nos meses seguintes.
 */
export function simulateHybridProjection(
  comparison: PortfolioComparison,
  config: Pick<
    SimulatorConfig,
    | 'monthlyContributionCents'
    | 'hybridFocusBucket'
    | 'hybridMonths'
    | 'hybridLimitType'
    | 'hybridLimitPercent'
    | 'hybridLimitCents'
  >,
  startMonth: string = getNextMonth(getTodayIso()),
): HybridProjectionResult {
  const monthlyContributionCents = Math.max(0, Math.round(config.monthlyContributionCents));
  const focusBucketKey: BucketKey = BUCKET_ORDER.includes(config.hybridFocusBucket)
    ? config.hybridFocusBucket
    : 'risk';
  const focusMonths = Math.max(1, Math.min(24, Math.round(config.hybridMonths || 1)));
  const limitType: HybridLimitType = config.hybridLimitType === 'amount' ? 'amount' : 'percent';
  const limitValue =
    limitType === 'percent'
      ? Math.max(0, Math.min(100, config.hybridLimitPercent || 0))
      : Math.max(0, Math.round(config.hybridLimitCents || 0));

  if (!comparison.isStrategyValid || monthlyContributionCents <= 0) {
    return {
      canSimulate: false,
      monthlyContributionCents,
      focusBucketKey,
      focusMonths,
      limitType,
      limitValue,
      balancingMonths: 0,
      concentratingMonths: 0,
      rebalancingMonths: 0,
      limitReachedMonth: null,
      steps: [],
      summaryMessage: null,
    };
  }

  const targets = comparison.rows.map((r) => r.targetPercent);
  const focusIdx = Math.max(0, comparison.rows.findIndex((r) => r.key === focusBucketKey));
  const balances = comparison.rows.map((r) => r.currentCents);

  let phase: HybridPhase = isPositiveTargetsAligned(balances, targets)
    ? 'concentrating'
    : 'balancing';

  let concentratedMonthsDone = 0;
  let rebalanceMonthsDone = 0;
  let limitReachedMonth: number | null = null;
  const maxMonths = Math.min(36, Math.max(6, focusMonths + 12));
  const steps: HybridMonthStep[] = [];

  for (let m = 1; m <= maxMonths; m += 1) {
    const totalBefore = balances.reduce((s, v) => s + v, 0);
    const totalAfter = totalBefore + monthlyContributionCents;
    let monthAlloc = balances.map(() => 0);
    let hitLimit = false;
    const stepPhase = phase;

    if (stepPhase === 'balancing') {
      monthAlloc = allocateDeficitCents(balances, targets, monthlyContributionCents);
      const nextBalances = balances.map((b, i) => b + monthAlloc[i]);
      if (isPositiveTargetsAligned(nextBalances, targets)) {
        phase = 'concentrating';
      }
    } else if (stepPhase === 'concentrating') {
      const capCents =
        limitType === 'percent'
          ? Math.floor((totalAfter * limitValue) / 100)
          : limitValue;
      const room = Math.max(0, capCents - balances[focusIdx]);
      const focusAlloc = Math.min(monthlyContributionCents, room);
      const leftover = monthlyContributionCents - focusAlloc;

      monthAlloc[focusIdx] = focusAlloc;
      if (leftover > 0) {
        const restAlloc = allocateDeficitCents(balances, targets, leftover, focusIdx);
        for (let i = 0; i < monthAlloc.length; i += 1) {
          monthAlloc[i] += restAlloc[i];
        }
        hitLimit = true;
      } else if (balances[focusIdx] + focusAlloc >= capCents && capCents > 0) {
        hitLimit = true;
      }

      if (hitLimit && limitReachedMonth === null) {
        limitReachedMonth = m;
      }
      concentratedMonthsDone += 1;

      if (hitLimit || concentratedMonthsDone >= focusMonths) {
        phase = 'rebalancing';
      }
    } else {
      monthAlloc = allocateDeficitCents(balances, targets, monthlyContributionCents);
      rebalanceMonthsDone += 1;
    }

    const beforePercents = balances.map((b) => (totalBefore > 0 ? (b / totalBefore) * 100 : 0));
    const nextBalances = balances.map((b, i) => b + monthAlloc[i]);
    const nextPercents = nextBalances.map((b) => (totalAfter > 0 ? (b / totalAfter) * 100 : 0));

    const allocations = { conservative: 0, moderate: 0, risk: 0 } as Record<BucketKey, number>;
    const afterCentsMap = { conservative: 0, moderate: 0, risk: 0 } as Record<BucketKey, number>;
    const afterPercentsMap = { conservative: 0, moderate: 0, risk: 0 } as Record<BucketKey, number>;

    const rows: ContributionBucketResult[] = comparison.rows.map((row, idx) => {
      allocations[row.key] = monthAlloc[idx];
      afterCentsMap[row.key] = nextBalances[idx];
      afterPercentsMap[row.key] = nextPercents[idx];
      const afterTargetCents = Math.round((totalAfter * row.targetPercent) / 100);
      return {
        key: row.key,
        name: row.name,
        color: row.color,
        targetPercent: row.targetPercent,
        currentCents: balances[idx],
        currentPercent: beforePercents[idx],
        suggestedCents: monthAlloc[idx],
        afterCents: nextBalances[idx],
        afterPercent: nextPercents[idx],
        percentDelta: nextPercents[idx] - beforePercents[idx],
        afterTargetCents,
        afterDiffCents: nextBalances[idx] - afterTargetCents,
      };
    });

    for (let i = 0; i < balances.length; i += 1) {
      balances[i] = nextBalances[i];
    }

    const monthIso = addMonths(startMonth, m - 1);
    steps.push({
      monthIndex: m,
      month: monthIso,
      monthLabel: formatMonthShort(monthIso),
      phase: stepPhase,
      phaseLabel:
        stepPhase === 'balancing'
          ? 'Equilibrando'
          : stepPhase === 'concentrating'
            ? 'Concentrando'
            : 'Reequilibrando',
      hitLimit,
      totalBeforeCents: totalBefore,
      totalAfterCents: totalAfter,
      allocations,
      afterCents: afterCentsMap,
      afterPercents: afterPercentsMap,
      rows,
    });

    if (
      phase === 'rebalancing' &&
      rebalanceMonthsDone >= 3 &&
      (isPositiveTargetsAligned(balances, targets) || rebalanceMonthsDone >= 6)
    ) {
      break;
    }
  }

  const balancingMonths = steps.filter((s) => s.phase === 'balancing').length;
  const concentratingMonths = steps.filter((s) => s.phase === 'concentrating').length;
  const rebalancingMonths = steps.filter((s) => s.phase === 'rebalancing').length;
  const focusName = comparison.rows[focusIdx]?.name ?? focusBucketKey;
  const summaryMessage =
    limitReachedMonth !== null
      ? `Equilíbrio: ${balancingMonths} mês(es) • Concentração em ${focusName}: ${concentratingMonths} mês(es) (limite atingido no mês ${limitReachedMonth}) • Reequilíbrio: ${rebalancingMonths} mês(es).`
      : `Equilíbrio: ${balancingMonths} mês(es) • Concentração em ${focusName}: ${concentratingMonths} mês(es) • Reequilíbrio: ${rebalancingMonths} mês(es).`;

  return {
    canSimulate: true,
    monthlyContributionCents,
    focusBucketKey,
    focusMonths,
    limitType,
    limitValue,
    balancingMonths,
    concentratingMonths,
    rebalancingMonths,
    limitReachedMonth,
    steps,
    summaryMessage,
  };
}

export interface MonthlyDividendPoint {
  month: string; // YYYY-MM
  totalCents: number;
}

export function computeMonthlyDividends(dividends: DividendRecord[]): MonthlyDividendPoint[] {
  const map = new Map<string, number>();
  for (const div of dividends) {
    const month = div.month || div.date.slice(0, 7);
    map.set(month, (map.get(month) ?? 0) + Math.max(0, div.amountCents));
  }
  return Array.from(map.entries())
    .map(([month, totalCents]) => ({ month, totalCents }))
    .sort((a, b) => a.month.localeCompare(b.month));
}

export interface ProfileQuestion {
  id: string;
  question: string;
  options: { label: string; score: number }[];
}

export const INVESTOR_PROFILE_QUESTIONS: ProfileQuestion[] = [
  {
    id: 'horizon',
    question: 'Por quanto tempo pretende manter a maior parte do dinheiro investido?',
    options: [
      { label: 'Menos de 2 anos', score: 1 },
      { label: 'De 2 a 5 anos', score: 2 },
      { label: 'Mais de 5 anos', score: 3 },
    ],
  },
  {
    id: 'drop',
    question: 'Se uma parte dos investimentos caísse 20% em um mês, o que você faria?',
    options: [
      { label: 'Venderia para não perder mais', score: 1 },
      { label: 'Manteria e esperaria recuperar', score: 2 },
      { label: 'Aproveitaria para aportar mais', score: 3 },
    ],
  },
  {
    id: 'emergency',
    question: 'Você já possui reserva de emergência separada?',
    options: [
      { label: 'Ainda estou formando', score: 1 },
      { label: 'Tenho parte (3 a 5 meses)', score: 2 },
      { label: 'Sim, 6 meses ou mais', score: 3 },
    ],
  },
  {
    id: 'goal',
    question: 'Qual é sua prioridade principal ao investir?',
    options: [
      { label: 'Preservar o valor e ter liquidez', score: 1 },
      { label: 'Equilibrar segurança e crescimento', score: 2 },
      { label: 'Buscar maior retorno no longo prazo', score: 3 },
    ],
  },
  {
    id: 'experience',
    question: 'Como você avalia sua experiência com renda variável?',
    options: [
      { label: 'Nenhuma ou bem inicial', score: 1 },
      { label: 'Moderada (FIIs, ETFs ou ações)', score: 2 },
      { label: 'Ampla, já enfrentei quedas fortes', score: 3 },
    ],
  },
];

export type InvestorProfileTier = 'conservative' | 'moderate' | 'aggressive';

export interface InvestorProfileVisual {
  tier: InvestorProfileTier;
  shortLabel: string;
  rangeLabel: string;
  minScore: number;
  maxScore: number;
  scorePercent: number;
  accentColor: string;
}

export function getInvestorProfileVisual(
  score: number,
  maxScore: number = INVESTOR_PROFILE_QUESTIONS.length * 3,
): InvestorProfileVisual {
  const minScore = INVESTOR_PROFILE_QUESTIONS.length;
  const span = Math.max(1, maxScore - minScore);
  const ratio = Math.max(0, Math.min(1, (score - minScore) / span));
  const scorePercent = Math.round(ratio * 100);

  if (score <= 7) {
    return {
      tier: 'conservative',
      shortLabel: 'Conservador',
      rangeLabel: '5–7 pts',
      minScore,
      maxScore,
      scorePercent,
      accentColor: 'var(--positive)',
    };
  }
  if (score <= 11) {
    return {
      tier: 'moderate',
      shortLabel: 'Moderado',
      rangeLabel: '8–11 pts',
      minScore,
      maxScore,
      scorePercent,
      accentColor: 'var(--warning)',
    };
  }
  return {
    tier: 'aggressive',
    shortLabel: 'Arrojado',
    rangeLabel: '12–15 pts',
    minScore,
    maxScore,
    scorePercent,
    accentColor: 'var(--accent-lilac)',
  };
}

export function evaluateInvestorProfile(answers: number[]): InvestorProfileResult {
  const score = answers.reduce((acc, v) => acc + v, 0);
  const maxScore = INVESTOR_PROFILE_QUESTIONS.length * 3;

  if (score <= 7) {
    return {
      score,
      maxScore,
      label: 'Tendência Conservadora',
      summary:
        'Suas respostas indicam preferência por previsibilidade, liquidez e menor oscilação no curto prazo.',
      answeredAt: new Date().toISOString(),
    };
  }
  if (score <= 11) {
    return {
      score,
      maxScore,
      label: 'Tendência Moderada',
      summary:
        'Suas respostas equilibram proteção de capital com abertura a alguma oscilação em busca de crescimento.',
      answeredAt: new Date().toISOString(),
    };
  }
  return {
    score,
    maxScore,
    label: 'Tendência Arrojada',
    summary:
      'Suas respostas indicam maior conforto com volatilidade e foco em objetivos de longo prazo.',
    answeredAt: new Date().toISOString(),
  };
}
