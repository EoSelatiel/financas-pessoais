import { describe, expect, it } from 'vitest';
import {
  computeCurrencySummary,
  computePurchaseTotalCostBrlCents,
  computeTravelGoalProgress,
} from '../domain/currencies';
import {
  computePortfolioComparison,
  createEmptyStrategy,
  simulateContributionWithoutSelling,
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
