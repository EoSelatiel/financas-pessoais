import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  mergeInternalAssetPair,
  resolveLegacyDuplicates,
  runAssetUnificationMigration,
  saveDividend,
  saveInvestmentAsset,
} from '../db/actions';
import { DEFAULT_SETTINGS, ensureInitialData, FinancasDB } from '../db/database';
import {
  classifyLegacyStockItems,
  getEffectiveAssetValueCents,
  isAssetInPortfolio,
  isAssetObserving,
} from '../domain/assetUnification';
import { computeWidgetDataset } from '../domain/chartWidgets';
import { computePortfolioComparison, createEmptyStrategy } from '../domain/investments';
import { createDefaultStockAssistantConfig, rankStocksForMonth } from '../domain/stocks';
import type { InvestmentAsset, StockAssistantItem } from '../domain/types';

function makeLegacyStock(
  overrides: Partial<StockAssistantItem> & { id: string; ticker: string },
): StockAssistantItem {
  return {
    quantity: 100,
    currentPriceCents: 2500,
    priceUpdatedAt: '2026-12-25T20:00:00.000Z',
    priceSource: 'manual',
    annualDividends: [
      { year: 2022, totalPerShareCents: 250 },
      { year: 2023, totalPerShareCents: 250 },
      { year: 2024, totalPerShareCents: 250 },
      { year: 2025, totalPerShareCents: 250 },
      { year: 2026, totalPerShareCents: 250 },
    ],
    ttmDividendPerShareCents: 250,
    paymentsPerYear: 4,
    updatedAt: '2026-12-25T20:00:00.000Z',
    ...overrides,
  };
}

describe('Investimentos integrados (cadastro único, duplicados e Carteira vs Observando)', () => {
  let testDb: FinancasDB;

  beforeEach(async () => {
    testDb = new FinancasDB(`financas_unif_${Math.random().toString(36).slice(2)}`);
    await ensureInitialData(testDb);
  });

  it('usa quantidade × preço para valor efetivo e exclui Observando (qtd 0) da carteira e gráficos', () => {
    const observing: InvestmentAsset = {
      id: 'obs1',
      bucketKey: 'risk',
      name: 'TAEE11',
      assetType: 'Ação',
      ticker: 'TAEE11',
      quantity: 0,
      unitPriceCents: 3400,
      valueCents: 99999, // mesmo que stale, quantidade 0 deve valer 0
      updatedAt: '2026-12-25T00:00:00Z',
    };
    const holding: InvestmentAsset = {
      id: 'hold1',
      bucketKey: 'risk',
      name: 'Banco do Brasil',
      assetType: 'Ação',
      ticker: 'BBAS3',
      quantity: 100,
      unitPriceCents: 3000,
      valueCents: 250000, // valor desatualizado -> efetivo deve ser 100 × 3000 = 300000
      updatedAt: '2026-12-25T00:00:00Z',
    };

    expect(isAssetObserving(observing)).toBe(true);
    expect(isAssetInPortfolio(observing)).toBe(false);
    expect(getEffectiveAssetValueCents(observing)).toBe(0);

    expect(isAssetObserving(holding)).toBe(false);
    expect(isAssetInPortfolio(holding)).toBe(true);
    expect(getEffectiveAssetValueCents(holding)).toBe(300000);

    const strategy = createEmptyStrategy();
    strategy.buckets[0].targetPercent = 50;
    strategy.buckets[1].targetPercent = 0;
    strategy.buckets[2].targetPercent = 50;

    const comparison = computePortfolioComparison(strategy, [observing, holding]);
    expect(comparison.totalCents).toBe(300000);
    expect(comparison.rows.find((r) => r.key === 'risk')?.currentCents).toBe(300000);

    const chart = computeWidgetDataset(
      {
        id: 'w_inv',
        metric: 'investments',
        groupBy: 'bucket',
        period: 'current',
        chartType: 'donut',
        size: 'half',
      },
      {
        accounts: [],
        cards: [],
        cardStatements: [],
        transactions: [],
        recurringRules: [],
        assets: [observing, holding],
        strategy,
        dividends: [],
        selectedMonth: '2027-01',
        globalPreset: 'selected',
        todayIso: '2026-12-25',
      },
    );
    const riskPoint = chart.points.find((p) => p.label === 'Risco');
    expect(riskPoint?.valueCents).toBe(300000);
  });

  it('prioriza ativos da Carteira entre os elegíveis, lista Observando depois e nunca sugere acima do teto', () => {
    const config = createDefaultStockAssistantConfig();
    config.items = [
      // Observando com score MAIOR (yield 14%, margem alta)
      makeLegacyStock({
        id: 'obs_high',
        ticker: 'TAEE11',
        quantity: 0,
        currentPriceCents: 3000,
        annualDividends: [
          { year: 2022, totalPerShareCents: 400 },
          { year: 2023, totalPerShareCents: 400 },
          { year: 2024, totalPerShareCents: 400 },
          { year: 2025, totalPerShareCents: 400 },
          { year: 2026, totalPerShareCents: 400 },
        ],
        ttmDividendPerShareCents: 420,
      }),
      // Carteira com score MENOR (yield 8%, ainda abaixo do teto)
      makeLegacyStock({
        id: 'port_low',
        ticker: 'BBAS3',
        quantity: 100,
        currentPriceCents: 2500,
        annualDividends: [
          { year: 2022, totalPerShareCents: 200 },
          { year: 2023, totalPerShareCents: 200 },
          { year: 2024, totalPerShareCents: 200 },
          { year: 2025, totalPerShareCents: 200 },
          { year: 2026, totalPerShareCents: 200 },
        ],
        ttmDividendPerShareCents: 200,
      }),
      // Carteira ACIMA DO TETO -> nunca deve ser sugerida
      makeLegacyStock({
        id: 'port_over',
        ticker: 'WEGE3',
        quantity: 10,
        currentPriceCents: 5200,
        annualDividends: [
          { year: 2022, totalPerShareCents: 60 },
          { year: 2023, totalPerShareCents: 60 },
          { year: 2024, totalPerShareCents: 60 },
          { year: 2025, totalPerShareCents: 60 },
          { year: 2026, totalPerShareCents: 60 },
        ],
        ttmDividendPerShareCents: 60,
      }),
    ];

    const ranking = rankStocksForMonth(config, 100000);
    expect(ranking.ranked.map((r) => r.evaluated.item.ticker)).toEqual(['BBAS3', 'TAEE11']);
    expect(ranking.portfolioRanked.map((r) => r.evaluated.item.ticker)).toEqual(['BBAS3']);
    expect(ranking.watchingRanked.map((r) => r.evaluated.item.ticker)).toEqual(['TAEE11']);
    expect(ranking.excluded.map((e) => e.evaluated.item.ticker)).toEqual(['WEGE3']);
    expect(ranking.ranked[0].explanation).toContain('Carteira');
    expect(ranking.ranked[1].explanation).toContain('Observando');
    // Plano de compras deve priorizar BBAS3
    expect(ranking.purchasePlan.items[0]?.ticker).toBe('BBAS3');
  });

  it('migra itens seguros automaticamente, retém possíveis duplicados para revisão e resolve merge/separate', async () => {
    const existingBbasId = await saveInvestmentAsset(
      {
        bucketKey: 'risk',
        name: 'Banco do Brasil',
        assetType: 'Ação',
        valueCents: 250000,
      },
      testDb,
    );

    const legacyBbas = makeLegacyStock({
      id: 'leg_bbas',
      ticker: 'BBAS3',
      name: 'Banco do Brasil',
      quantity: 100,
      currentPriceCents: 2800,
    });
    const legacyTaee = makeLegacyStock({
      id: 'leg_taee',
      ticker: 'TAEE11',
      name: 'Taesa',
      quantity: 0,
      currentPriceCents: 3400,
    });

    await testDb.settings.put({
      ...DEFAULT_SETTINGS,
      stockAssistant: {
        ...createDefaultStockAssistantConfig(),
        items: [legacyBbas, legacyTaee],
      },
    });

    // Classificação pura
    const classified = classifyLegacyStockItems(
      await testDb.investmentAssets.toArray(),
      [legacyBbas, legacyTaee],
    );
    expect(classified.safeToAutoMigrate.map((i) => i.ticker)).toEqual(['TAEE11']);
    expect(classified.duplicateCandidates).toHaveLength(1);
    expect(classified.duplicateCandidates[0].legacyStock.ticker).toBe('BBAS3');

    // Executa migração
    const migRes = await runAssetUnificationMigration(testDb);
    expect(migRes.autoMigratedCount).toBe(1);
    expect(migRes.pendingDuplicateCount).toBe(1);

    // TAEE11 já está em investmentAssets; BBAS3 ficou pendente até confirmação
    const afterMigAssets = await testDb.investmentAssets.toArray();
    expect(afterMigAssets.map((a) => a.ticker ?? a.name).sort()).toEqual([
      'Banco do Brasil',
      'TAEE11',
    ]);
    const afterMigSettings = await testDb.settings.get('app');
    expect(afterMigSettings?.stockAssistant?.items.map((i) => i.ticker)).toEqual(['BBAS3']);

    // Resolve merge
    const res = await resolveLegacyDuplicates(
      [{ legacyStockId: 'leg_bbas', action: 'merge', targetAssetId: existingBbasId }],
      testDb,
    );
    expect(res).toEqual({ mergedCount: 1, separatedCount: 0 });

    const finalSettings = await testDb.settings.get('app');
    expect(finalSettings?.stockAssistant?.items).toEqual([]);

    const mergedBbas = await testDb.investmentAssets.get(existingBbasId);
    expect(mergedBbas?.ticker).toBe('BBAS3');
    expect(mergedBbas?.name).toBe('Banco do Brasil');
    expect(mergedBbas?.quantity).toBe(100);
    expect(mergedBbas?.unitPriceCents).toBe(2800);
    expect(mergedBbas?.valueCents).toBe(280000);
    expect(mergedBbas?.stockData?.annualDividends).toHaveLength(5);
  });

  it('une dois ativos internos e atualiza vínculo de dividendos', async () => {
    const id1 = await saveInvestmentAsset(
      {
        bucketKey: 'risk',
        name: 'Itaú',
        assetType: 'Ação',
        ticker: 'ITUB4',
        quantity: 50,
        unitPriceCents: 3000,
        valueCents: 150000,
      },
      testDb,
    );
    const id2 = await saveInvestmentAsset(
      {
        bucketKey: 'risk',
        name: 'ITUB4 Extra',
        assetType: 'Ação',
        ticker: 'ITUB4',
        quantity: 20,
        unitPriceCents: 3000,
        valueCents: 60000,
      },
      testDb,
    );
    const divId = await saveDividend(
      {
        assetId: id2,
        assetName: 'ITUB4 Extra',
        date: '2026-12-10',
        amountCents: 5000,
      },
      testDb,
    );

    const ok = await mergeInternalAssetPair(id1, id2, testDb);
    expect(ok).toBe(true);

    const all = await testDb.investmentAssets.toArray();
    expect(all).toHaveLength(1);
    expect(all[0].quantity).toBe(70);
    expect(all[0].valueCents).toBe(210000);

    const div = await testDb.dividends.get(divId);
    expect(div?.assetId).toBe(id1);
  });
});
