import { buildDateIso } from './money';
import type { PayRule } from './types';

function toUtcDate(dateIso: string): Date {
  const [y, m, d] = dateIso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fromUtcDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysUtc(date: Date, days: number): Date {
  const copy = new Date(date.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

/**
 * Calcula a data da Páscoa pelo algoritmo de Meeus/Jones/Butcher.
 */
export function calculateEasterDate(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

const holidayCache = new Map<number, Map<string, string>>();

/**
 * Retorna os feriados nacionais brasileiros (fixos e móveis) para o ano informado.
 * Inclui 20/11 (Dia Nacional de Zumbi e da Consciência Negra).
 */
export function getBrazilianHolidays(year: number): Map<string, string> {
  const cached = holidayCache.get(year);
  if (cached) return cached;

  const map = new Map<string, string>();
  const padY = String(year).padStart(4, '0');

  // Feriados fixos nacionais
  map.set(`${padY}-01-01`, 'Confraternização Universal');
  map.set(`${padY}-04-21`, 'Tiradentes');
  map.set(`${padY}-05-01`, 'Dia do Trabalho');
  map.set(`${padY}-09-07`, 'Independência do Brasil');
  map.set(`${padY}-10-12`, 'Nossa Senhora Aparecida');
  map.set(`${padY}-11-02`, 'Finados');
  map.set(`${padY}-11-15`, 'Proclamação da República');
  if (year >= 2024) {
    map.set(`${padY}-11-20`, 'Dia da Consciência Negra');
  }
  map.set(`${padY}-12-25`, 'Natal');

  // Feriados móveis (Carnaval, Sexta-Feira Santa, Corpus Christi)
  const easter = calculateEasterDate(year);
  map.set(fromUtcDate(addDaysUtc(easter, -48)), 'Carnaval (Segunda)');
  map.set(fromUtcDate(addDaysUtc(easter, -47)), 'Carnaval (Terça)');
  map.set(fromUtcDate(addDaysUtc(easter, -2)), 'Sexta-Feira Santa');
  map.set(fromUtcDate(addDaysUtc(easter, 60)), 'Corpus Christi');

  holidayCache.set(year, map);
  return map;
}

export function getHolidayName(dateIso: string): string | null {
  const year = Number(dateIso.slice(0, 4));
  return getBrazilianHolidays(year).get(dateIso.slice(0, 10)) ?? null;
}

export function isBusinessDay(dateIso: string): boolean {
  const dt = toUtcDate(dateIso);
  const dow = dt.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !getHolidayName(dateIso);
}

export function getNextBusinessDay(dateIso: string): string {
  let dt = toUtcDate(dateIso);
  while (!isBusinessDay(fromUtcDate(dt))) {
    dt = addDaysUtc(dt, 1);
  }
  return fromUtcDate(dt);
}

export function getFirstBusinessDayOfMonth(year: number, month1to12: number): string {
  const first = buildDateIso(year, month1to12, 1);
  return getNextBusinessDay(first);
}

/**
 * Calcula a data efetiva de pagamento de uma fatura de cartão para a competência (YYYY-MM).
 * - 'first_business_day': paga sempre no 1º dia útil do mês da fatura (considerando fins de semana e feriados BR).
 * - 'due_date': paga no dia de vencimento; se cair em fim de semana/feriado, posterga para o próximo dia útil.
 */
export function getCardEffectivePaymentDate(
  yearMonth: string,
  dueDay: number,
  payRule: PayRule,
): string {
  const [y, m] = yearMonth.split('-').map(Number);
  if (payRule === 'first_business_day') {
    return getFirstBusinessDayOfMonth(y, m);
  }
  const rawDueDate = buildDateIso(y, m, dueDay);
  return getNextBusinessDay(rawDueDate);
}
