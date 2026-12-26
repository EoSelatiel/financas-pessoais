import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applySplitAdjustment,
  buildComparedStockRows,
  computeCurrentLevel,
  computeGrahamFairPriceCents,
  computeSharesForLevel,
  createDefaultStockAssistantConfig,
  evaluateStockItem,
  rankStocksForMonth,
  sortComparedStocks,
} from '../domain/stocks';
import { fetchBrapiAssetProfile, fetchBrapiQuote } from '../services/brapiQuote';
import type { StockAssistantItem } from '../domain/types';

function makeStock(overrides: Partial<StockAssistantItem> & { id: string; ticker: string }): StockAssistantItem {
  return {
    quantity: 100,
    currentPriceCents: 2500,
    priceUpdatedAt: '2026-12-25T20:00:00.000Z',
    priceSource: 'manual',
    annualDividends: [
      { year: 2022, totalPerShareCents: 220 },
      { year: 2023, totalPerShareCents: 240 },
      { year: 2024, totalPerShareCents: 250 },
      { year: 2025, totalPerShareCents: 260 },
      { year: 2026, totalPerShareCents: 280 },
    ],
    ttmDividendPerShareCents: 280,
    paymentsPerYear: 8,
    updatedAt: '2026-12-25T20:00:00.000Z',
    ...overrides,
  };
}

describe('Assistente de Ações (Bazin, nível N, Graham, ranking e compras)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calcula Bazin (6% e custom), teto manual, aviso < 5 anos e desdobramento', () => {
    const bbas = makeStock({ id: '1', ticker: 'BBAS3', lpaCents: 600, vpaCents: 3000 });
    const ev = evaluateStockItem(bbas, 6, 250000);
    // Média = (220+240+250+260+280)/5 = 250 (R$ 2,50). Bazin 6% = 250 / 0.06 = 4167 (R$ 41,67)
    expect(ev.yearsCount).toBe(5);
    expect(ev.hasLessThanFiveYears).toBe(false);
    expect(ev.averageAnnualDividendCents).toBe(250);
    expect(ev.bazinCeilingCents).toBe(4167);
    expect(ev.effectiveCeilingCents).toBe(4167);
    expect(ev.ceilingSource).toBe('bazin');
    expect(ev.isAboveCeiling).toBe(false);
    // Graham = sqrt(22.5 * 6 * 30) = sqrt(4050) ≈ 63,64
    expect(ev.grahamPriceCents).toBe(6364);

    // Yield mínimo 8% + teto manual sobrescrevendo
    const customYield = evaluateStockItem(
      makeStock({ id: '2', ticker: 'TEST3', minYieldPercent: 8 }),
      6,
      250000,
    );
    expect(customYield.bazinCeilingCents).toBe(3125); // 250 / 0.08

    const manualCeiling = evaluateStockItem(
      makeStock({ id: '3', ticker: 'MAN3', manualCeilingCents: 3000 }),
      6,
      250000,
    );
    expect(manualCeiling.ceilingSource).toBe('manual');
    expect(manualCeiling.effectiveCeilingCents).toBe(3000);

    // Menos de 5 anos
    const shortHistory = evaluateStockItem(
      makeStock({
        id: '4',
        ticker: 'TAEE11',
        annualDividends: [
          { year: 2024, totalPerShareCents: 300 },
          { year: 2025, totalPerShareCents: 320 },
          { year: 2026, totalPerShareCents: 340 },
        ],
      }),
      6,
      250000,
    );
    expect(shortHistory.yearsCount).toBe(3);
    expect(shortHistory.hasLessThanFiveYears).toBe(true);

    // Desdobramento 2:1 em anos <= 2024
    const adjusted = applySplitAdjustment(
      [
        { year: 2023, totalPerShareCents: 400 },
        { year: 2024, totalPerShareCents: 500 },
        { year: 2025, totalPerShareCents: 260 },
      ],
      2,
      2024,
    );
    expect(adjusted).toEqual([
      { year: 2023, totalPerShareCents: 200 },
      { year: 2024, totalPerShareCents: 250 },
      { year: 2025, totalPerShareCents: 260 },
    ]);
  });

  it('calcula dividendo por pagamento, nível N exato e "não calculável" sem dividendo', () => {
    // preço R$ 25,00 (2500), TTM R$ 2,80 (280), 8 pag/ano -> div/pag = 35 centavos (R$ 0,35)
    // nível 1: ceil(2500 / 35) = ceil(71.428) = 72
    // nível 2: ceil(5000 / 35) = ceil(142.857) = 143
    expect(computeSharesForLevel(1, 2500, 35)).toBe(72);
    expect(computeSharesForLevel(2, 2500, 35)).toBe(143);
    expect(computeCurrentLevel(100, 2500, 35)).toBe(1);
    expect(computeCurrentLevel(143, 2500, 35)).toBe(2);

    const bbas = evaluateStockItem(makeStock({ id: '1', ticker: 'BBAS3', quantity: 100 }), 6, 250000);
    expect(bbas.isLevelCalculable).toBe(true);
    expect(bbas.dividendPerPaymentCents).toBeCloseTo(35, 5);
    expect(bbas.currentLevel).toBe(1);
    expect(bbas.targetLevel).toBe(2);
    expect(bbas.sharesMissingForTargetLevel).toBe(43);
    expect(bbas.nextLevelCostCents).toBe(43 * 2500);

    // Sem dividendo -> não calculável
    const noDiv = evaluateStockItem(
      makeStock({ id: '2', ticker: 'NODIV3', ttmDividendPerShareCents: 0, paymentsPerYear: 4 }),
      6,
      250000,
    );
    expect(noDiv.isLevelCalculable).toBe(false);
    expect(noDiv.currentLevel).toBeNull();
    expect(noDiv.nextLevelCostCents).toBeNull();
    expect(computeGrahamFairPriceCents(-100, 1000)).toBeNull();
    expect(computeGrahamFairPriceCents(100, undefined)).toBeNull();
  });

  it('exclui ações acima do teto, respeita pesos editáveis e sugere compras com sobra', () => {
    const config = createDefaultStockAssistantConfig();
    config.items = [
      makeStock({
        id: 'bbas',
        ticker: 'BBAS3',
        quantity: 100,
        currentPriceCents: 2500, // teto 4167 -> margem 40%
        ttmDividendPerShareCents: 250, // yield 10%
        paymentsPerYear: 8,
      }),
      makeStock({
        id: 'taee',
        ticker: 'TAEE11',
        quantity: 10,
        currentPriceCents: 3400, // teto 5333 -> margem 36.2%
        annualDividends: [
          { year: 2024, totalPerShareCents: 300 },
          { year: 2025, totalPerShareCents: 320 },
          { year: 2026, totalPerShareCents: 340 },
        ],
        ttmDividendPerShareCents: 408, // yield 12%
        paymentsPerYear: 4,
      }),
      makeStock({
        id: 'wege',
        ticker: 'WEGE3',
        quantity: 10,
        currentPriceCents: 5200, // teto 1000 -> acima do teto!
        annualDividends: [
          { year: 2022, totalPerShareCents: 60 },
          { year: 2023, totalPerShareCents: 60 },
          { year: 2024, totalPerShareCents: 60 },
          { year: 2025, totalPerShareCents: 60 },
          { year: 2026, totalPerShareCents: 60 },
        ],
        ttmDividendPerShareCents: 60,
        paymentsPerYear: 4,
      }),
    ];

    const res = rankStocksForMonth(config, 100000); // R$ 1.000
    expect(res.excluded).toHaveLength(1);
    expect(res.excluded[0].evaluated.item.ticker).toBe('WEGE3');
    expect(res.excluded[0].reason).toContain('Acima do preço-teto');
    expect(res.ranked).toHaveLength(2);
    expect(res.ranked[0].explanation).toContain('#1');
    expect(res.purchasePlan.totalSpentCents + res.purchasePlan.leftoverCents).toBe(100000);
    expect(res.purchasePlan.totalSpentCents).toBeGreaterThan(0);

    // Peso 100% em Yield coloca TAEE11 (12%) na frente de BBAS3 (10%)
    const yieldFocused = rankStocksForMonth(
      {
        ...config,
        weights: { margin: 0, yield: 100, levelCost: 0, concentration: 0 },
      },
      100000,
    );
    expect(yieldFocused.ranked[0].evaluated.item.ticker).toBe('TAEE11');

    // Peso 100% em Margem coloca BBAS3 (40%) na frente de TAEE11 (36,2%)
    const marginFocused = rankStocksForMonth(
      {
        ...config,
        weights: { margin: 100, yield: 0, levelCost: 0, concentration: 0 },
      },
      100000,
    );
    expect(marginFocused.ranked[0].evaluated.item.ticker).toBe('BBAS3');
  });

  it('trata ausência de token e falha de rede da brapi.dev sem travar', async () => {
    const noToken = await fetchBrapiQuote('BBAS3', '');
    expect(noToken.ok).toBe(false);
    expect(noToken.error).toContain('manual');

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const offline = await fetchBrapiQuote('BBAS3', 'token-teste');
    expect(offline.ok).toBe(false);
    expect(offline.error).toContain('manual');
  });

  it('ordena tabela de comparação mantendo nulos e excluídas sempre ao final', () => {
    const config = createDefaultStockAssistantConfig();
    config.items = [
      makeStock({
        id: 'bbas',
        ticker: 'BBAS3',
        currentPriceCents: 2500,
        ttmDividendPerShareCents: 250, // yield 10%
        paymentsPerYear: 8,
      }),
      makeStock({
        id: 'taee',
        ticker: 'TAEE11',
        currentPriceCents: 3400,
        ttmDividendPerShareCents: 408, // yield 12%
        paymentsPerYear: 4,
      }),
      makeStock({
        id: 'wege',
        ticker: 'WEGE3',
        currentPriceCents: 5200, // acima do teto -> fora do ranking (score null)
        annualDividends: [
          { year: 2022, totalPerShareCents: 60 },
          { year: 2023, totalPerShareCents: 60 },
          { year: 2024, totalPerShareCents: 60 },
          { year: 2025, totalPerShareCents: 60 },
          { year: 2026, totalPerShareCents: 60 },
        ],
        ttmDividendPerShareCents: 0, // sem dividendo -> nextLevelCost null
        paymentsPerYear: 4,
      }),
    ];

    const ranking = rankStocksForMonth(config, 100000);
    const rows = buildComparedStockRows(ranking);

    // score desc e asc: WEGE3 (score null) fica sempre por último
    const byScoreDesc = sortComparedStocks(rows, 'score', 'desc');
    expect(byScoreDesc[2].evaluated.item.ticker).toBe('WEGE3');
    const byScoreAsc = sortComparedStocks(rows, 'score', 'asc');
    expect(byScoreAsc[2].evaluated.item.ticker).toBe('WEGE3');

    // yield desc: TAEE11 (12%), BBAS3 (10%), WEGE3 (0%)
    const byYieldDesc = sortComparedStocks(rows, 'yield', 'desc');
    expect(byYieldDesc.map((r) => r.evaluated.item.ticker)).toEqual(['TAEE11', 'BBAS3', 'WEGE3']);

    // price asc: BBAS3 (25), TAEE11 (34), WEGE3 (52)
    const byPriceAsc = sortComparedStocks(rows, 'price', 'asc');
    expect(byPriceAsc.map((r) => r.evaluated.item.ticker)).toEqual(['BBAS3', 'TAEE11', 'WEGE3']);

    // nextLevelCost asc e desc: WEGE3 (null) sempre no fim
    const byCostAsc = sortComparedStocks(rows, 'nextLevelCost', 'asc');
    expect(byCostAsc[2].evaluated.item.ticker).toBe('WEGE3');
    const byCostDesc = sortComparedStocks(rows, 'nextLevelCost', 'desc');
    expect(byCostDesc[2].evaluated.item.ticker).toBe('WEGE3');

    // ticker asc
    const byTickerAsc = sortComparedStocks(rows, 'ticker', 'asc');
    expect(byTickerAsc.map((r) => r.evaluated.item.ticker)).toEqual(['BBAS3', 'TAEE11', 'WEGE3']);
  });

  it('fetchBrapiAssetProfile preenche só o que a API retorna, faz fallback de plano e nunca inventa dados', async () => {
    const fixedNow = new Date('2026-12-25T15:00:00.000Z');
    const yearsWindow = [2022, 2023, 2024, 2025, 2026];

    // 1) Resposta completa (com apenas 2 anos de dividendos reais — não inventa 2022/2023/2024!)
    const fetchFull = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        results: [
          {
            symbol: 'ITUB4',
            longName: 'Itaú Unibanco Holding S.A.',
            regularMarketPrice: 35.5,
            defaultKeyStatistics: {
              earningsPerShare: 4.1,
              bookValue: 20.5,
              priceToBook: 1.7317,
            },
            financialData: {
              returnOnEquity: 0.2145,
              debtToEquity: 45.2,
            },
            dividendsData: {
              cashDividends: [
                { cashAmount: 1.2, paymentDate: '2025-08-10T00:00:00.000Z' },
                { cashAmount: 0.8, paymentDate: '2026-03-10T00:00:00.000Z' },
                { cashAmount: 1.0, paymentDate: '2026-09-10T00:00:00.000Z' },
              ],
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchFull);

    const fullRes = await fetchBrapiAssetProfile('itub4', 'meu-token', {
      now: fixedNow,
      yearsWindow,
    });
    expect(fullRes.ok).toBe(true);
    expect(fullRes.usedBasicFallback).toBe(false);
    expect(fullRes.name).toBe('Itaú Unibanco Holding S.A.');
    expect(fullRes.priceCents).toBe(3550);
    expect(fullRes.lpaCents).toBe(410);
    expect(fullRes.vpaCents).toBe(2050);
    expect(fullRes.pvp).toBe(1.73);
    expect(fullRes.roePercent).toBe(21.45);
    expect(fullRes.debtIndicator).toBe('Dív./PL 45,2%');
    expect(fullRes.annualDividends).toEqual([
      { year: 2025, totalPerShareCents: 120 },
      { year: 2026, totalPerShareCents: 180 },
    ]);
    expect(fullRes.ttmDividendPerShareCents).toBe(180);
    expect(fullRes.paymentsPerYear).toBe(2);
    expect(fullRes.populatedFields).toEqual([
      'name',
      'price',
      'lpa',
      'vpa',
      'pvp',
      'roe',
      'debt',
      'annualDividends',
      'ttm',
      'paymentsPerYear',
    ]);
    expect(fullRes.planNote).toBeUndefined();

    // 2) Fallback de plano: 403 no endpoint completo -> 200 só com nome e preço
    const fetchFallback = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 403 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          results: [
            {
              symbol: 'PETR4',
              shortName: 'Petrobras PN',
              regularMarketPrice: 36.5,
            },
          ],
        }),
      });
    vi.stubGlobal('fetch', fetchFallback);

    const basicRes = await fetchBrapiAssetProfile('PETR4', 'meu-token', {
      now: fixedNow,
      yearsWindow,
    });
    expect(fetchFallback).toHaveBeenCalledTimes(2);
    expect(basicRes.ok).toBe(true);
    expect(basicRes.usedBasicFallback).toBe(true);
    expect(basicRes.name).toBe('Petrobras PN');
    expect(basicRes.priceCents).toBe(3650);
    expect(basicRes.lpaCents).toBeUndefined();
    expect(basicRes.vpaCents).toBeUndefined();
    expect(basicRes.pvp).toBeUndefined();
    expect(basicRes.roePercent).toBeUndefined();
    expect(basicRes.debtIndicator).toBeUndefined();
    expect(basicRes.annualDividends).toBeUndefined();
    expect(basicRes.ttmDividendPerShareCents).toBeUndefined();
    expect(basicRes.paymentsPerYear).toBeUndefined();
    expect(basicRes.populatedFields).toEqual(['name', 'price']);
    expect(basicRes.planNote).toContain('básicos');

    // 3) Sem token, 404 e falha de rede
    const noToken = await fetchBrapiAssetProfile('BBAS3', '');
    expect(noToken.ok).toBe(false);
    expect(noToken.populatedFields).toEqual([]);

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }));
    const notFound = await fetchBrapiAssetProfile('XXXX9', 'meu-token');
    expect(notFound.ok).toBe(false);
    expect(notFound.error).toContain('não encontrado');

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const offline = await fetchBrapiAssetProfile('BBAS3', 'meu-token');
    expect(offline.ok).toBe(false);
    expect(offline.error).toContain('manualmente');
  });
});
