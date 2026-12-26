import type { AssetOriginFieldKey, StockAnnualDividend } from '../domain/types';

export interface BrapiQuoteResult {
  ok: boolean;
  ticker: string;
  priceCents?: number;
  shortName?: string;
  fetchedAt?: string;
  error?: string;
}

export interface BrapiAssetLookupResult {
  ok: boolean;
  ticker: string;
  name?: string;
  priceCents?: number;
  annualDividends?: StockAnnualDividend[];
  ttmDividendPerShareCents?: number;
  paymentsPerYear?: number;
  lpaCents?: number;
  vpaCents?: number;
  pvp?: number;
  roePercent?: number;
  debtIndicator?: string;
  populatedFields: AssetOriginFieldKey[];
  usedBasicFallback: boolean;
  planNote?: string;
  fetchedAt?: string;
  error?: string;
}

export interface FetchBrapiAssetProfileOptions {
  signal?: AbortSignal;
  yearsWindow?: number[];
  now?: Date;
}

interface RawBrapiCashDividend {
  cashAmount?: unknown;
  rate?: unknown;
  paymentDate?: unknown;
  date?: unknown;
  approvedOn?: unknown;
}

interface RawBrapiQuoteItem {
  symbol?: unknown;
  shortName?: unknown;
  longName?: unknown;
  regularMarketPrice?: unknown;
  earningsPerShare?: unknown;
  defaultKeyStatistics?: {
    earningsPerShare?: unknown;
    trailingEps?: unknown;
    bookValue?: unknown;
    priceToBook?: unknown;
  };
  financialData?: {
    returnOnEquity?: unknown;
    debtToEquity?: unknown;
  };
  dividendsData?: {
    cashDividends?: unknown;
  };
}

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function getDefaultYearsWindow(now: Date): number[] {
  const y = now.getFullYear();
  return [y - 4, y - 3, y - 2, y - 1, y];
}

function parseDividendDate(raw: RawBrapiCashDividend): Date | null {
  const candidates = [raw.paymentDate, raw.date, raw.approvedOn];
  for (const c of candidates) {
    if (typeof c !== 'string' || !c.trim()) continue;
    const dt = new Date(c);
    if (!Number.isNaN(dt.getTime())) return dt;
  }
  return null;
}

function extractAssetProfileFromItem(
  ticker: string,
  item: RawBrapiQuoteItem,
  yearsWindow: number[],
  now: Date,
  usedBasicFallback: boolean,
): BrapiAssetLookupResult {
  const populatedFields: AssetOriginFieldKey[] = [];

  const longName = typeof item.longName === 'string' ? item.longName.trim() : '';
  const shortName = typeof item.shortName === 'string' ? item.shortName.trim() : '';
  const name = longName || shortName || undefined;
  if (name) populatedFields.push('name');

  const rawPrice = asFiniteNumber(item.regularMarketPrice);
  const priceCents = rawPrice !== undefined && rawPrice > 0 ? Math.round(rawPrice * 100) : undefined;
  if (priceCents !== undefined) populatedFields.push('price');

  // Indicadores fundamentalistas (somente quando efetivamente retornados)
  const rawLpa =
    asFiniteNumber(item.defaultKeyStatistics?.earningsPerShare) ??
    asFiniteNumber(item.defaultKeyStatistics?.trailingEps) ??
    asFiniteNumber(item.earningsPerShare);
  const lpaCents = rawLpa !== undefined ? Math.round(rawLpa * 100) : undefined;
  if (lpaCents !== undefined) populatedFields.push('lpa');

  const rawVpa = asFiniteNumber(item.defaultKeyStatistics?.bookValue);
  const vpaCents = rawVpa !== undefined ? Math.round(rawVpa * 100) : undefined;
  if (vpaCents !== undefined) populatedFields.push('vpa');

  const rawPvp = asFiniteNumber(item.defaultKeyStatistics?.priceToBook);
  const pvp = rawPvp !== undefined && rawPvp > 0 ? Math.round(rawPvp * 100) / 100 : undefined;
  if (pvp !== undefined) populatedFields.push('pvp');

  const rawRoe = asFiniteNumber(item.financialData?.returnOnEquity);
  const roePercent = rawRoe !== undefined ? Math.round(rawRoe * 10000) / 100 : undefined;
  if (roePercent !== undefined) populatedFields.push('roe');

  const rawDebt = asFiniteNumber(item.financialData?.debtToEquity);
  const debtIndicator =
    rawDebt !== undefined ? `Dív./PL ${rawDebt.toFixed(1).replace('.', ',')}%` : undefined;
  if (debtIndicator !== undefined) populatedFields.push('debt');

  // Dividendos reais (NUNCA preencher anos ausentes com 0 nem inventar pagamentos/ano)
  let annualDividends: StockAnnualDividend[] | undefined;
  let ttmDividendPerShareCents: number | undefined;
  let paymentsPerYear: number | undefined;

  const cashDivs = Array.isArray(item.dividendsData?.cashDividends)
    ? (item.dividendsData!.cashDividends as RawBrapiCashDividend[])
    : [];

  if (cashDivs.length > 0) {
    const allowedYears = new Set(yearsWindow);
    const byYear = new Map<number, number>();
    const ttmCutoffMs = now.getTime() - 365 * 24 * 60 * 60 * 1000;
    let ttmSumCents = 0;
    let ttmCount = 0;

    for (const ev of cashDivs) {
      const amount = asFiniteNumber(ev.cashAmount) ?? asFiniteNumber(ev.rate);
      if (amount === undefined || amount <= 0) continue;
      const dt = parseDividendDate(ev);
      if (!dt) continue;

      const amountCents = Math.round(amount * 100);
      const yr = dt.getFullYear();
      if (allowedYears.has(yr)) {
        byYear.set(yr, (byYear.get(yr) ?? 0) + amountCents);
      }
      if (dt.getTime() >= ttmCutoffMs && dt.getTime() <= now.getTime() + 7 * 24 * 60 * 60 * 1000) {
        ttmSumCents += amountCents;
        ttmCount += 1;
      }
    }

    if (byYear.size > 0) {
      annualDividends = Array.from(byYear.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([year, totalPerShareCents]) => ({ year, totalPerShareCents }));
      populatedFields.push('annualDividends');
    }

    if (ttmCount > 0 && ttmSumCents > 0) {
      ttmDividendPerShareCents = ttmSumCents;
      paymentsPerYear = ttmCount;
      populatedFields.push('ttm');
      populatedFields.push('paymentsPerYear');
    }
  }

  if (populatedFields.length === 0) {
    return {
      ok: false,
      ticker,
      populatedFields: [],
      usedBasicFallback,
      error: `A brapi.dev não retornou dados aproveitáveis para "${ticker}". Preencha manualmente.`,
    };
  }

  const hasExtras = populatedFields.some((f) => f !== 'name' && f !== 'price');
  const planNote =
    usedBasicFallback || !hasExtras
      ? 'Seu plano na brapi.dev retornou apenas os dados básicos (nome/preço). Dividendos e indicadores continuam manuais.'
      : undefined;

  return {
    ok: true,
    ticker,
    name,
    priceCents,
    annualDividends,
    ttmDividendPerShareCents,
    paymentsPerYear,
    lpaCents,
    vpaCents,
    pvp,
    roePercent,
    debtIndicator,
    populatedFields,
    usedBasicFallback,
    planNote,
    fetchedAt: now.toISOString(),
  };
}

/**
 * Busca dados completos do ativo na brapi.dev (nome, preço e o que o plano do usuário permitir).
 * Se o endpoint com módulos/dividendos retornar 400/401/402/403, faz fallback automático
 * para o endpoint básico (/api/quote/{ticker}). NUNCA inventa dados ausentes.
 */
export async function fetchBrapiAssetProfile(
  rawTicker: string,
  token?: string | null,
  options?: FetchBrapiAssetProfileOptions,
): Promise<BrapiAssetLookupResult> {
  const ticker = rawTicker.trim().toUpperCase();
  if (!ticker) {
    return {
      ok: false,
      ticker,
      populatedFields: [],
      usedBasicFallback: false,
      error: 'Informe o ticker da ação (ex.: BBAS3).',
    };
  }

  const cleanToken = (token ?? '').trim();
  if (!cleanToken) {
    return {
      ok: false,
      ticker,
      populatedFields: [],
      usedBasicFallback: false,
      error: 'Token da brapi.dev não configurado em Mais. Preencha os campos manualmente.',
    };
  }

  const now = options?.now ?? new Date();
  const yearsWindow = options?.yearsWindow ?? getDefaultYearsWindow(now);
  const headers = { Authorization: `Bearer ${cleanToken}` };
  const encoded = encodeURIComponent(ticker);

  const tryFetch = async (url: string) =>
    fetch(url, {
      headers,
      signal: options?.signal,
    });

  try {
    let usedBasicFallback = false;
    let res = await tryFetch(
      `https://brapi.dev/api/quote/${encoded}?fundamental=true&dividends=true&modules=defaultKeyStatistics,financialData`,
    );

    // Fallback automático quando o plano não permite módulos extras / dividendos
    if (!res.ok && [400, 401, 402, 403].includes(res.status)) {
      usedBasicFallback = true;
      res = await tryFetch(`https://brapi.dev/api/quote/${encoded}`);
    }

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          ticker,
          populatedFields: [],
          usedBasicFallback,
          error: 'Token da brapi.dev inválido ou sem permissão para este ativo. Preencha manualmente.',
        };
      }
      if (res.status === 404) {
        return {
          ok: false,
          ticker,
          populatedFields: [],
          usedBasicFallback,
          error: `Ticker "${ticker}" não encontrado na brapi.dev. Preencha manualmente.`,
        };
      }
      return {
        ok: false,
        ticker,
        populatedFields: [],
        usedBasicFallback,
        error: `Erro HTTP ${res.status} ao consultar brapi.dev. Preencha manualmente.`,
      };
    }

    const data = (await res.json()) as { results?: RawBrapiQuoteItem[] };
    const item = data?.results?.[0];
    if (!item) {
      return {
        ok: false,
        ticker,
        populatedFields: [],
        usedBasicFallback,
        error: `Sem dados retornados para "${ticker}" na brapi.dev. Preencha manualmente.`,
      };
    }

    return extractAssetProfileFromItem(ticker, item, yearsWindow, now, usedBasicFallback);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        ok: false,
        ticker,
        populatedFields: [],
        usedBasicFallback: false,
        error: 'Busca cancelada.',
      };
    }
    return {
      ok: false,
      ticker,
      populatedFields: [],
      usedBasicFallback: false,
      error: 'Sem conexão ou brapi.dev indisponível no momento. Preencha manualmente.',
    };
  }
}

/**
 * Consulta cotação atual via brapi.dev usando token informado pelo usuário (Authorization: Bearer).
 * Em caso de falha, offline ou sem token, retorna erro amigável para permitir atualização manual.
 */
export async function fetchBrapiQuote(
  rawTicker: string,
  token?: string | null,
): Promise<BrapiQuoteResult> {
  const ticker = rawTicker.trim().toUpperCase();
  if (!ticker) {
    return { ok: false, ticker, error: 'Informe o ticker da ação (ex.: BBAS3).' };
  }

  const cleanToken = (token ?? '').trim();
  if (!cleanToken) {
    return {
      ok: false,
      ticker,
      error: 'Token da brapi.dev não configurado em Mais. Você pode digitar o preço manualmente.',
    };
  }

  try {
    const res = await fetch(
      `https://brapi.dev/api/quote/${encodeURIComponent(ticker)}`,
      {
        headers: {
          Authorization: `Bearer ${cleanToken}`,
        },
      },
    );

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          ticker,
          error: 'Token da brapi.dev inválido ou sem permissão para este ativo. Use o preço manual.',
        };
      }
      if (res.status === 404) {
        return {
          ok: false,
          ticker,
          error: `Ticker "${ticker}" não encontrado na brapi.dev. Você pode usar o preço manual.`,
        };
      }
      return {
        ok: false,
        ticker,
        error: `Erro HTTP ${res.status} ao consultar brapi.dev. Use o preço manual.`,
      };
    }

    const data = (await res.json()) as {
      results?: Array<{ regularMarketPrice?: number; shortName?: string; longName?: string }>;
    };
    const item = data?.results?.[0];
    const price = item?.regularMarketPrice;
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
      return {
        ok: false,
        ticker,
        error: `Cotação indisponível para "${ticker}" na brapi.dev. Use o preço manual.`,
      };
    }

    return {
      ok: true,
      ticker,
      priceCents: Math.round(price * 100),
      shortName: item?.shortName || item?.longName || undefined,
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return {
      ok: false,
      ticker,
      error: 'Sem conexão ou brapi.dev indisponível no momento. Use o preço manual.',
    };
  }
}
