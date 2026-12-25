import type {
  BucketKey,
  DividendRecord,
  InvestmentAsset,
  InvestmentStrategy,
  InvestorProfileResult,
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
    totals.set(asset.bucketKey, (totals.get(asset.bucketKey) ?? 0) + Math.max(0, asset.valueCents));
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
  contributionCents: number;
  newTotalCents: number;
  rows: ContributionBucketResult[];
  insufficientToAlign: boolean;
  minContributionToAlignCents: number | null;
  alignmentMessage: string | null;
  zeroTargetNotices: ZeroTargetNotice[];
}

/**
 * Simulador de aporte sem vender:
 * - Distribui apenas nas faixas abaixo do alvo (NUNCA valores negativos).
 * - Soma exata do aporte via maior resto em centavos.
 * - Calcula como a carteira ficará depois.
 * - Avisa se o aporte não for suficiente para alinhar tudo.
 * - Explica que faixas com alvo 0% e saldo diminuem de % com novos aportes, mas nunca chegam a 0% sem vender.
 */
export function simulateContributionWithoutSelling(
  comparison: PortfolioComparison,
  rawContributionCents: number,
): ContributionSimulationResult {
  const contributionCents = Math.max(0, Math.round(rawContributionCents));

  if (!comparison.isStrategyValid) {
    return {
      canSimulate: false,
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

  // Calcula déficit positivo de cada faixa no novo patrimônio total
  const rawDeficits = comparison.rows.map((row) => {
    const ideal = (newTotalCents * row.targetPercent) / 100;
    return Math.max(0, ideal - row.currentCents);
  });

  const totalDeficit = rawDeficits.reduce((sum, d) => sum + d, 0);

  let suggested: number[] = comparison.rows.map(() => 0);

  if (contributionCents > 0 && totalDeficit > 0) {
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
  } else if (contributionCents > 0 && totalDeficit === 0) {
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

  const rows: ContributionBucketResult[] = comparison.rows.map((row, idx) => {
    const suggestedCents = Math.max(0, suggested[idx] ?? 0);
    const afterCents = row.currentCents + suggestedCents;
    const afterPercent = newTotalCents > 0 ? (afterCents / newTotalCents) * 100 : 0;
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
      afterTargetCents,
      afterDiffCents,
    };
  });

  // Verifica se há faixa com alvo 0% e saldo > 0
  const zeroTargetNotices: ZeroTargetNotice[] = rows
    .filter((r) => r.targetPercent === 0 && r.currentCents > 0)
    .map((r) => ({
      key: r.key,
      name: r.name,
      currentCents: r.currentCents,
      currentPercent: r.currentPercent,
      afterPercent: r.afterPercent,
      message: `A faixa "${r.name}" tem alvo 0%, mas possui saldo. Sem vender, o percentual dela diminui com novos aportes (${r.currentPercent.toFixed(1).replace('.', ',')}% → ${r.afterPercent.toFixed(1).replace('.', ',')}%), mas nunca chega a 0%.`,
    }));

  // Calcula se o aporte foi suficiente para alinhar todas as faixas com alvo > 0%
  const positiveRows = rows.filter((r) => r.targetPercent > 0);
  const maxPercentDeviation = positiveRows.reduce(
    (max, r) => Math.max(max, Math.abs(r.afterPercent - r.targetPercent)),
    0,
  );

  // Calcula o aporte mínimo para alinhar (apenas quando não há faixa 0% com saldo)
  let minContributionToAlignCents: number | null = null;
  if (zeroTargetNotices.length === 0) {
    const requiredTotal = comparison.rows
      .filter((r) => r.targetPercent > 0)
      .reduce((maxTotal, r) => Math.max(maxTotal, (r.currentCents * 100) / r.targetPercent), 0);
    minContributionToAlignCents = Math.max(0, Math.ceil(requiredTotal - comparison.totalCents));
  }

  const insufficientToAlign =
    zeroTargetNotices.length === 0 &&
    minContributionToAlignCents !== null &&
    contributionCents < minContributionToAlignCents &&
    maxPercentDeviation > 0.25;

  let alignmentMessage: string | null = null;
  if (zeroTargetNotices.length > 0 && contributionCents > 0) {
    alignmentMessage =
      'O aporte foi direcionado apenas às faixas com alvo acima de 0%. Como existe saldo em faixa com alvo 0%, o alinhamento completo só ocorre com realocação (venda).';
  } else if (insufficientToAlign && minContributionToAlignCents !== null) {
    alignmentMessage = `Esse aporte ainda não é suficiente para alinhar todas as faixas sem vender. O valor foi direcionado apenas às faixas mais defasadas.`;
  } else if (contributionCents > 0 && maxPercentDeviation <= 0.25 && zeroTargetNotices.length === 0) {
    alignmentMessage = 'Ótimo! Com esse aporte sua carteira fica alinhada à estratégia.';
  }

  return {
    canSimulate: true,
    contributionCents,
    newTotalCents,
    rows,
    insufficientToAlign,
    minContributionToAlignCents,
    alignmentMessage,
    zeroTargetNotices,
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
