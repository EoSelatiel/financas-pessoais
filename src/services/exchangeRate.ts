import { floatRateToMicros, getTodayIso } from '../domain/money';

export interface LiveExchangeRate {
  rateMicros: number;
  rateDate: string;
  provider: string;
}

/**
 * Busca a cotação atual de uma moeda (ex.: EUR, USD, GBP) para BRL usando API gratuita sem chave.
 * Tenta Frankfurter primeiro e faz fallback para open.er-api.com.
 */
export async function fetchExchangeRateToBRL(currencyCode: string): Promise<LiveExchangeRate> {
  const code = currencyCode.trim().toUpperCase();
  if (code === 'BRL') {
    return { rateMicros: 10000, rateDate: getTodayIso(), provider: 'Fixo' };
  }

  // Tentativa 1: Frankfurter (gratuita, sem chave, CORS aberto)
  try {
    const res = await fetch(`https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(code)}&symbols=BRL`);
    if (res.ok) {
      const json = (await res.json()) as { date?: string; rates?: { BRL?: number } };
      const rate = json.rates?.BRL;
      if (typeof rate === 'number' && rate > 0) {
        return {
          rateMicros: floatRateToMicros(rate),
          rateDate: json.date ?? getTodayIso(),
          provider: 'Frankfurter',
        };
      }
    }
  } catch {
    // Segue para o fallback
  }

  // Tentativa 2: open.er-api.com (gratuita, sem chave, CORS aberto)
  try {
    const res = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(code)}`);
    if (res.ok) {
      const json = (await res.json()) as {
        result?: string;
        time_last_update_utc?: string;
        rates?: { BRL?: number };
      };
      const rate = json.rates?.BRL;
      if (json.result === 'success' && typeof rate === 'number' && rate > 0) {
        const parsedDate = json.time_last_update_utc ? new Date(json.time_last_update_utc) : null;
        const rateDate =
          parsedDate && !Number.isNaN(parsedDate.getTime())
            ? getTodayIso(parsedDate)
            : getTodayIso();
        return {
          rateMicros: floatRateToMicros(rate),
          rateDate,
          provider: 'ExchangeRate-API',
        };
      }
    }
  } catch {
    // Lança erro amigável abaixo
  }

  throw new Error(
    'Não foi possível buscar a cotação online agora. Mantendo a última cotação salva (você também pode editar manualmente).',
  );
}
