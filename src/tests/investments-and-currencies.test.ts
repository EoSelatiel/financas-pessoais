import { describe, expect, it } from 'vitest';
import {
  computeCurrencySummary,
  computePurchaseTotalCostBrlCents,
  computeTravelGoalProgress,
} from '../domain/currencies';
import {
  computePortfolioComparison,
  createEmptyStrategy,
  evaluateInvestorProfile,
  getInvestorProfileVisual,
  simulateContributionWithoutSelling,
  simulateHybridProjection,
  simulateManualContribution,
  validateStrategyTargets,
} from '../domain/investments';
import type { CurrencyConfig, CurrencyPurchase, InvestmentAsset, InvestmentStrategy } from '../domain/types';

describe('carteira e estratégia (definida 100% pelo usuário)', () => {
  it('começa com os percentuais vazios (null) e sem modelos prontos', () => {
    const empty = createEmptyStrategy();
    expect(empty.buckets).toHaveLength(3);
    expect(empty.buckets.every((b) => b.targetPercent === null)).toBe(true);
    const validation = validateStrategyTargets(empty.buckets);
    expect(validation.isValid).toBe(false);
    expect(validation.hasEmptyFields).toBe(true);
  });

  it('aceita faixas entre 0% e 100% (ex.: 10/0/90 e 90/0/10) quando somam 100%', () => {
    const strat90 = createEmptyStrategy();
    strat90.buckets[0].targetPercent = 90;
    strat90.buckets[1].targetPercent = 0;
    strat90.buckets[2].targetPercent = 10;
    expect(validateStrategyTargets(strat90.buckets).isValid).toBe(true);

    const strat10 = createEmptyStrategy();
    strat10.buckets[0].targetPercent = 10;
    strat10.buckets[1].targetPercent = 0;
    strat10.buckets[2].targetPercent = 90;
    expect(validateStrategyTargets(strat10.buckets).isValid).toBe(true);
  });

  it('informa quanto falta ou sobra quando a soma não é 100%', () => {
    const strat = createEmptyStrategy();
    strat.buckets[0].targetPercent = 60;
    strat.buckets[1].targetPercent = 20;
    strat.buckets[2].targetPercent = 10;
    const vMissing = validateStrategyTargets(strat.buckets);
    expect(vMissing.isValid).toBe(false);
    expect(vMissing.remainingTo100).toBe(10);
    expect(vMissing.statusText).toContain('Faltam 10%');

    strat.buckets[2].targetPercent = 35;
    const vOver = validateStrategyTargets(strat.buckets);
    expect(vOver.isValid).toBe(false);
    expect(vOver.remainingTo100).toBe(-15);
    expect(vOver.statusText).toContain('sobram 15%');
  });

  it('simula aporte sem vender: nunca negativo, avisa se insuficiente e explica alvo 0% com saldo', () => {
    const strategy: InvestmentStrategy = {
      id: 'strategy',
      buckets: [
        { key: 'conservative', name: 'Conservador', description: '', targetPercent: 80 },
        { key: 'moderate', name: 'Médio', description: '', targetPercent: 0 },
        { key: 'risk', name: 'Risco', description: '', targetPercent: 20 },
      ],
      updatedAt: '2026-12-25',
    };
    const assets: InvestmentAsset[] = [
      { id: '1', bucketKey: 'conservative', name: 'Tesouro', assetType: 'Tesouro Direto', valueCents: 600000, updatedAt: '2026-12-25' },
      { id: '2', bucketKey: 'moderate', name: 'FII', assetType: 'FII', valueCents: 200000, updatedAt: '2026-12-25' },
      { id: '3', bucketKey: 'risk', name: 'ETF', assetType: 'ETF', valueCents: 200000, updatedAt: '2026-12-25' },
    ];

    const comp = computePortfolioComparison(strategy, assets);
    expect(comp.totalCents).toBe(1000000);
    expect(comp.zeroTargetWithBalance).toHaveLength(1);

    const sim = simulateContributionWithoutSelling(comp, 200000); // aporta R$ 2.000
    expect(sim.rows.every((r) => r.suggestedCents >= 0)).toBe(true);
    expect(sim.rows.reduce((s, r) => s + r.suggestedCents, 0)).toBe(200000);

    // Faixa com alvo 0% não recebe aporte e diminui de 20% para 16,67% (nunca zero)
    const modRow = sim.rows.find((r) => r.key === 'moderate')!;
    expect(modRow.suggestedCents).toBe(0);
    expect(modRow.afterPercent).toBeLessThan(modRow.currentPercent);
    expect(modRow.afterPercent).toBeGreaterThan(0);
    expect(sim.zeroTargetNotices).toHaveLength(1);
    expect(sim.zeroTargetNotices[0].message).toContain('nunca chega a 0%');
  });

  it('avisa quando o aporte não é suficiente para alinhar todas as faixas', () => {
    const strategy: InvestmentStrategy = {
      id: 'strategy',
      buckets: [
        { key: 'conservative', name: 'Conservador', description: '', targetPercent: 50 },
        { key: 'moderate', name: 'Médio', description: '', targetPercent: 30 },
        { key: 'risk', name: 'Risco', description: '', targetPercent: 20 },
      ],
      updatedAt: '2026-12-25',
    };
    const assets: InvestmentAsset[] = [
      { id: '1', bucketKey: 'conservative', name: 'CDB', assetType: 'CDB', valueCents: 900000, updatedAt: '2026-12-25' },
      { id: '2', bucketKey: 'risk', name: 'BTC', assetType: 'Cripto', valueCents: 100000, updatedAt: '2026-12-25' },
    ];
    const comp = computePortfolioComparison(strategy, assets);
    const sim = simulateContributionWithoutSelling(comp, 100000); // só R$ 1.000
    expect(sim.insufficientToAlign).toBe(true);
    expect(sim.minContributionToAlignCents).toBe(800000);
    expect(sim.rows.find((r) => r.key === 'conservative')!.suggestedCents).toBe(0);
  });

  it('simula aporte por prioridade completando a 1ª faixa antes da próxima', () => {
    const strategy: InvestmentStrategy = {
      id: 'strategy',
      buckets: [
        { key: 'conservative', name: 'Conservador', description: '', targetPercent: 50 },
        { key: 'moderate', name: 'Médio', description: '', targetPercent: 30 },
        { key: 'risk', name: 'Risco', description: '', targetPercent: 20 },
      ],
      updatedAt: '2026-12-25',
    };
    const assets: InvestmentAsset[] = [
      { id: '1', bucketKey: 'conservative', name: 'CDB', assetType: 'CDB', valueCents: 80000, updatedAt: '2026-12-25' },
      { id: '2', bucketKey: 'moderate', name: 'FII', assetType: 'FII', valueCents: 10000, updatedAt: '2026-12-25' },
      { id: '3', bucketKey: 'risk', name: 'ETF', assetType: 'ETF', valueCents: 10000, updatedAt: '2026-12-25' },
    ];
    const comp = computePortfolioComparison(strategy, assets); // total 1.000

    // Aporte 500 -> novo total 1.500 -> metas 750 / 450 / 300 -> déficits 0 / 350 / 200
    const simModFirst = simulateContributionWithoutSelling(comp, 50000, {
      mode: 'priority',
      priorityOrder: ['moderate', 'risk', 'conservative'],
    });
    expect(simModFirst.mode).toBe('priority');
    expect(simModFirst.rows.find((r) => r.key === 'moderate')!.suggestedCents).toBe(35000);
    expect(simModFirst.rows.find((r) => r.key === 'moderate')!.afterPercent).toBeCloseTo(30, 1);
    expect(simModFirst.rows.find((r) => r.key === 'risk')!.suggestedCents).toBe(15000);
    expect(simModFirst.rows.find((r) => r.key === 'risk')!.afterPercent).toBeCloseTo(16.67, 1);
    expect(simModFirst.rows.find((r) => r.key === 'conservative')!.suggestedCents).toBe(0);
    expect(simModFirst.rows.reduce((s, r) => s + r.suggestedCents, 0)).toBe(50000);

    // Invertendo para Risco primeiro
    const simRiskFirst = simulateContributionWithoutSelling(comp, 50000, {
      mode: 'priority',
      priorityOrder: ['risk', 'moderate', 'conservative'],
    });
    expect(simRiskFirst.rows.find((r) => r.key === 'risk')!.suggestedCents).toBe(20000);
    expect(simRiskFirst.rows.find((r) => r.key === 'risk')!.afterPercent).toBeCloseTo(20, 1);
    expect(simRiskFirst.rows.find((r) => r.key === 'moderate')!.suggestedCents).toBe(30000);
    expect(simRiskFirst.rows.find((r) => r.key === 'moderate')!.afterPercent).toBeCloseTo(26.67, 1);
    expect(simRiskFirst.rows.find((r) => r.key === 'conservative')!.suggestedCents).toBe(0);

    // Aporte pequeno (R$ 100) com Risco primeiro -> tudo vai para Risco
    const simSmall = simulateContributionWithoutSelling(comp, 10000, {
      mode: 'priority',
      priorityOrder: ['risk', 'moderate', 'conservative'],
    });
    expect(simSmall.rows.find((r) => r.key === 'risk')!.suggestedCents).toBe(10000);
    expect(simSmall.rows.find((r) => r.key === 'moderate')!.suggestedCents).toBe(0);
    expect(simSmall.rows.find((r) => r.key === 'conservative')!.suggestedCents).toBe(0);
    expect(simSmall.rows.every((r) => r.suggestedCents >= 0)).toBe(true);
  });

  it('simula aporte concentrado em uma única faixa e avisa se o alvo for 0%', () => {
    const strategy: InvestmentStrategy = {
      id: 'strategy',
      buckets: [
        { key: 'conservative', name: 'Conservador', description: '', targetPercent: 50 },
        { key: 'moderate', name: 'Médio', description: '', targetPercent: 30 },
        { key: 'risk', name: 'Risco', description: '', targetPercent: 20 },
      ],
      updatedAt: '2026-12-25',
    };
    const assets: InvestmentAsset[] = [
      { id: '1', bucketKey: 'conservative', name: 'CDB', assetType: 'CDB', valueCents: 80000, updatedAt: '2026-12-25' },
      { id: '2', bucketKey: 'moderate', name: 'FII', assetType: 'FII', valueCents: 10000, updatedAt: '2026-12-25' },
      { id: '3', bucketKey: 'risk', name: 'ETF', assetType: 'ETF', valueCents: 10000, updatedAt: '2026-12-25' },
    ];
    const comp = computePortfolioComparison(strategy, assets);

    const simSingle = simulateContributionWithoutSelling(comp, 50000, {
      mode: 'single',
      singleBucketKey: 'risk',
    });
    expect(simSingle.mode).toBe('single');
    expect(simSingle.insufficientToAlign).toBe(false);
    const riskRow = simSingle.rows.find((r) => r.key === 'risk')!;
    const consRow = simSingle.rows.find((r) => r.key === 'conservative')!;
    const modRow = simSingle.rows.find((r) => r.key === 'moderate')!;
    expect(riskRow.suggestedCents).toBe(50000);
    expect(riskRow.afterCents).toBe(60000);
    expect(riskRow.afterPercent).toBeCloseTo(40, 1);
    expect(riskRow.percentDelta).toBeCloseTo(30, 1);
    expect(consRow.suggestedCents).toBe(0);
    expect(consRow.afterPercent).toBeCloseTo(53.33, 1);
    expect(modRow.suggestedCents).toBe(0);
    expect(modRow.afterPercent).toBeCloseTo(6.67, 1);
    expect(simSingle.alignmentMessage).toContain('Risco');

    // Escolhendo faixa com alvo 0%
    const zeroStrategy: InvestmentStrategy = {
      id: 'strategy',
      buckets: [
        { key: 'conservative', name: 'Conservador', description: '', targetPercent: 80 },
        { key: 'moderate', name: 'Médio', description: '', targetPercent: 0 },
        { key: 'risk', name: 'Risco', description: '', targetPercent: 20 },
      ],
      updatedAt: '2026-12-25',
    };
    const compZero = computePortfolioComparison(zeroStrategy, assets);
    const simZeroSingle = simulateContributionWithoutSelling(compZero, 20000, {
      mode: 'single',
      singleBucketKey: 'moderate',
    });
    expect(simZeroSingle.rows.find((r) => r.key === 'moderate')!.suggestedCents).toBe(20000);
    expect(simZeroSingle.zeroTargetNotices.some((n) => n.key === 'moderate' && n.message.includes('aumenta'))).toBe(true);
    expect(simZeroSingle.alignmentMessage).toContain('alvo 0%');
  });
});

describe('moedas estrangeiras (EUR) e meta de viagem', () => {
  const eur: CurrencyConfig = {
    code: 'EUR',
    name: 'Euro',
    symbol: '€',
    currentRateMicros: 62000, // R$ 6,20
    rateDate: '2026-12-25',
    rateSource: 'manual',
    updatedAt: '2026-12-25',
  };

  it('calcula custo com IOF e spread, preço médio e valor atual em R$', () => {
    const cost1 = computePurchaseTotalCostBrlCents(50000, 60000, 3000, 5000); // 3000 + 30 + 50 = 3080
    expect(cost1).toBe(308000);

    const purchases: CurrencyPurchase[] = [
      {
        id: 'p1',
        currencyCode: 'EUR',
        date: '2026-10-01',
        foreignCents: 50000,
        rateMicros: 60000,
        iofCents: 3000,
        spreadCents: 5000,
        totalCostBrlCents: cost1,
        storageLocation: 'Wise',
      },
    ];
    const summary = computeCurrencySummary(eur, purchases);
    expect(summary.totalForeignCents).toBe(50000);
    expect(summary.totalCostBrlCents).toBe(308000);
    expect(summary.averageRateMicros).toBe(61600); // R$ 6,16 efetivo
    expect(summary.currentValueBrlCents).toBe(310000); // 500 * 6,20
    expect(summary.gainLossCents).toBe(2000);
  });

  it('calcula progresso da meta de viagem e aporte mensal em EUR e BRL', () => {
    const prog = computeTravelGoalProgress(
      {
        id: 'g1',
        currencyCode: 'EUR',
        name: 'Europa',
        targetForeignCents: 200000, // € 2.000
        targetDate: '2027-06-25', // 6 meses a partir de 2026-12-25
      },
      80000, // € 800
      62000,
      '2026-12-25',
    );
    expect(prog.progressPercent).toBe(40);
    expect(prog.remainingForeignCents).toBe(120000);
    expect(prog.monthsRemaining).toBe(6);
    expect(prog.monthlyNeededForeignCents).toBe(20000); // € 200/mês
    expect(prog.monthlyNeededBrlCents).toBe(124000); // R$ 1.240/mês
  });
});

describe('visual do perfil de investidor (cores e barra de pontuação)', () => {
  it('classifica corretamente Conservador (5–7), Moderado (8–11) e Arrojado (12–15)', () => {
    const c5 = getInvestorProfileVisual(5);
    expect(c5.tier).toBe('conservative');
    expect(c5.scorePercent).toBe(0);
    expect(c5.accentColor).toBe('var(--positive)');

    const c7 = getInvestorProfileVisual(7);
    expect(c7.tier).toBe('conservative');
    expect(c7.scorePercent).toBe(20);

    const m8 = getInvestorProfileVisual(8);
    expect(m8.tier).toBe('moderate');
    expect(m8.scorePercent).toBe(30);
    expect(m8.accentColor).toBe('var(--warning)');

    const m10 = getInvestorProfileVisual(10);
    expect(m10.tier).toBe('moderate');
    expect(m10.scorePercent).toBe(50);

    const a12 = getInvestorProfileVisual(12);
    expect(a12.tier).toBe('aggressive');
    expect(a12.scorePercent).toBe(70);
    expect(a12.accentColor).toBe('var(--accent-lilac)');

    const a15 = getInvestorProfileVisual(15);
    expect(a15.tier).toBe('aggressive');
    expect(a15.scorePercent).toBe(100);

    expect(evaluateInvestorProfile([1, 1, 1, 1, 1]).label).toBe('Tendência Conservadora');
    expect(evaluateInvestorProfile([2, 2, 2, 2, 2]).label).toBe('Tendência Moderada');
    expect(evaluateInvestorProfile([3, 3, 3, 3, 3]).label).toBe('Tendência Arrojada');
  });
});

describe('Simulador de Aporte (Manual e Híbrido)', () => {
  const strategy: InvestmentStrategy = {
    id: 'strategy',
    buckets: [
      { key: 'conservative', name: 'Conservador', description: '', targetPercent: 50 },
      { key: 'moderate', name: 'Médio', description: '', targetPercent: 30 },
      { key: 'risk', name: 'Risco', description: '', targetPercent: 20 },
    ],
    updatedAt: '2026-12-25',
  };

  it('modo Manual respeita metas em R$, ordem de prioridade e distribui excedente', () => {
    const assets: InvestmentAsset[] = [
      { id: '1', bucketKey: 'conservative', name: 'CDB', assetType: 'CDB', valueCents: 500000, updatedAt: '' },
      { id: '2', bucketKey: 'moderate', name: 'FII', assetType: 'FII', valueCents: 300000, updatedAt: '' },
      { id: '3', bucketKey: 'risk', name: 'ETF', assetType: 'ETF', valueCents: 200000, updatedAt: '' },
    ];
    const comp = computePortfolioComparison(strategy, assets);

    const res = simulateManualContribution(
      comp,
      200000, // R$ 2.000
      { conservative: 500000, moderate: 450000, risk: 350000 },
      ['risk', 'moderate', 'conservative'],
    );
    expect(res.overflowCents).toBe(0);
    expect(res.rows.find((r) => r.key === 'risk')!.suggestedCents).toBe(150000);
    expect(res.rows.find((r) => r.key === 'moderate')!.suggestedCents).toBe(50000);
    expect(res.rows.find((r) => r.key === 'conservative')!.suggestedCents).toBe(0);
    expect(res.rows.reduce((s, r) => s + r.suggestedCents, 0)).toBe(200000);

    // Excedente após bater todas as metas em R$
    const overflow = simulateManualContribution(
      comp,
      200000,
      { conservative: 500000, moderate: 350000, risk: 250000 },
      ['risk', 'moderate', 'conservative'],
    );
    expect(overflow.overflowCents).toBe(100000);
    expect(overflow.rows.reduce((s, r) => s + r.suggestedCents, 0)).toBe(200000);
  });

  it('modo Híbrido equilibra, concentra respeitando meses e limite (% e R$) e depois reequilibra', () => {
    // Desalinhada: 80/10/10
    const unbalanced: InvestmentAsset[] = [
      { id: '1', bucketKey: 'conservative', name: 'CDB', assetType: 'CDB', valueCents: 800000, updatedAt: '' },
      { id: '2', bucketKey: 'moderate', name: 'FII', assetType: 'FII', valueCents: 100000, updatedAt: '' },
      { id: '3', bucketKey: 'risk', name: 'ETF', assetType: 'ETF', valueCents: 100000, updatedAt: '' },
    ];
    const projUnbal = simulateHybridProjection(
      computePortfolioComparison(strategy, unbalanced),
      {
        monthlyContributionCents: 500000, // R$ 5.000/mês
        hybridFocusBucket: 'risk',
        hybridMonths: 2,
        hybridLimitType: 'percent',
        hybridLimitPercent: 35,
        hybridLimitCents: 0,
      },
      '2027-01',
    );
    expect(projUnbal.canSimulate).toBe(true);
    expect(projUnbal.steps[0].phase).toBe('balancing');
    expect(projUnbal.concentratingMonths).toBeGreaterThanOrEqual(1);
    expect(projUnbal.rebalancingMonths).toBeGreaterThanOrEqual(1);
    for (const step of projUnbal.steps) {
      const sum = step.allocations.conservative + step.allocations.moderate + step.allocations.risk;
      expect(sum).toBe(500000);
      expect(step.allocations.conservative).toBeGreaterThanOrEqual(0);
      expect(step.allocations.moderate).toBeGreaterThanOrEqual(0);
      expect(step.allocations.risk).toBeGreaterThanOrEqual(0);
      if (step.phase === 'concentrating') {
        expect(step.afterPercents.risk).toBeLessThanOrEqual(35.05);
      }
    }

    // Já equilibrada: 50/30/20 com limite em R$ 3.500 para Risco
    const balanced: InvestmentAsset[] = [
      { id: '1', bucketKey: 'conservative', name: 'CDB', assetType: 'CDB', valueCents: 500000, updatedAt: '' },
      { id: '2', bucketKey: 'moderate', name: 'FII', assetType: 'FII', valueCents: 300000, updatedAt: '' },
      { id: '3', bucketKey: 'risk', name: 'ETF', assetType: 'ETF', valueCents: 200000, updatedAt: '' },
    ];
    const projBal = simulateHybridProjection(
      computePortfolioComparison(strategy, balanced),
      {
        monthlyContributionCents: 200000, // R$ 2.000/mês
        hybridFocusBucket: 'risk',
        hybridMonths: 3,
        hybridLimitType: 'amount',
        hybridLimitPercent: 0,
        hybridLimitCents: 350000, // R$ 3.500
      },
      '2027-01',
    );
    expect(projBal.balancingMonths).toBe(0);
    expect(projBal.steps[0].phase).toBe('concentrating');
    expect(projBal.steps[0].allocations.risk).toBe(150000); // para no limite de R$ 3.500
    expect(projBal.steps[0].afterCents.risk).toBe(350000);
    expect(projBal.steps[0].hitLimit).toBe(true);
    expect(projBal.steps[1].phase).toBe('rebalancing');
  });
});
