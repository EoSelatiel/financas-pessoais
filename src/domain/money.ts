export const RATE_SCALE = 10_000;

export function generateId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function formatBRL(cents: number): string {
  const value = cents / 100;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatCurrency(cents: number, symbol: string): string {
  const abs = Math.abs(cents) / 100;
  const formatted = new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);
  const sign = cents < 0 ? '-' : '';
  return `${sign}${symbol} ${formatted}`;
}

export function formatRate(rateMicros: number): string {
  if (!rateMicros || rateMicros <= 0) return '—';
  const value = rateMicros / RATE_SCALE;
  return `R$ ${new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(value)}`;
}

export function formatPercent(value: number, decimals = 1): string {
  return `${new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value)}%`;
}

/**
 * Converte texto monetário (PT-BR ou EN) em inteiro de centavos sem erro de ponto flutuante.
 * Ex.: "1.234,56" -> 123456 | "1234.56" -> 123456 | "50" -> 5000 | "10,5" -> 1050
 */
export function parseMoneyInputToCents(raw: string): number {
  if (!raw) return 0;
  let cleaned = raw.trim().replace(/[R$\s€£U]/gi, '');
  if (!cleaned) return 0;

  const isNegative = cleaned.startsWith('-');
  cleaned = cleaned.replace(/[^0-9.,]/g, '');
  if (!cleaned) return 0;

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');

  let intPart = cleaned;
  let fracPart = '';

  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      // Formato BR: 1.234,56
      intPart = cleaned.slice(0, lastComma).replace(/\./g, '');
      fracPart = cleaned.slice(lastComma + 1).replace(/\./g, '');
    } else {
      // Formato US: 1,234.56
      intPart = cleaned.slice(0, lastDot).replace(/,/g, '');
      fracPart = cleaned.slice(lastDot + 1).replace(/,/g, '');
    }
  } else if (lastComma > -1) {
    const parts = cleaned.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      intPart = parts[0];
      fracPart = parts[1];
    } else {
      intPart = parts.join('');
    }
  } else if (lastDot > -1) {
    const parts = cleaned.split('.');
    if (parts.length === 2 && parts[1].length <= 2) {
      intPart = parts[0];
      fracPart = parts[1];
    } else {
      intPart = parts.join('');
    }
  }

  intPart = intPart.replace(/\D/g, '') || '0';
  const fracDigits = fracPart.replace(/\D/g, '');
  const centsFromFrac =
    fracDigits.length === 0
      ? 0
      : fracDigits.length === 1
        ? Number(fracDigits) * 10
        : fracDigits.length === 2
          ? Number(fracDigits)
          : Math.round(Number(fracDigits.slice(0, 2) + '.' + fracDigits.slice(2)));

  const total = Number(intPart) * 100 + centsFromFrac;
  if (!Number.isFinite(total)) return 0;
  return isNegative ? -total : total;
}

/**
 * Converte cotação (ex.: "6,1542" ou 6.1542) em inteiro escalado por RATE_SCALE (10.000).
 */
export function parseRateInputToMicros(raw: string): number {
  if (!raw) return 0;
  let cleaned = raw.trim().replace(/[^0-9.,]/g, '');
  if (!cleaned) return 0;

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  let normalized = cleaned;

  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (lastComma > -1) {
    normalized = cleaned.replace(',', '.');
  }

  const num = Number(normalized);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * RATE_SCALE);
}

export function floatRateToMicros(rate: number): number {
  if (!Number.isFinite(rate) || rate <= 0) return 0;
  return Math.round(rate * RATE_SCALE);
}

export function formatCentsForInput(cents: number): string {
  if (!cents) return '';
  return (cents / 100).toFixed(2).replace('.', ',');
}

export function formatRateForInput(rateMicros: number): string {
  if (!rateMicros || rateMicros <= 0) return '';
  return (rateMicros / RATE_SCALE).toFixed(4).replace(/\.?0+$/, '').replace('.', ',');
}

/**
 * Divide um total em centavos em `count` parcelas exatas.
 * Ex.: 10000 / 3 -> [3334, 3333, 3333]
 */
export function splitInstallmentsCents(totalCents: number, count: number): number[] {
  if (count <= 1) return [Math.round(totalCents)];
  const n = Math.floor(count);
  const sign = totalCents < 0 ? -1 : 1;
  const abs = Math.abs(Math.round(totalCents));
  const base = Math.floor(abs / n);
  const remainder = abs - base * n;
  return Array.from({ length: n }, (_, i) => sign * (base + (i < remainder ? 1 : 0)));
}

/**
 * Converte centavos de moeda estrangeira em centavos de BRL dada a cotação escalada por RATE_SCALE.
 */
export function foreignCentsToBrlCents(foreignCents: number, rateMicros: number): number {
  if (!foreignCents || !rateMicros || rateMicros <= 0) return 0;
  return Math.round((foreignCents * rateMicros) / RATE_SCALE);
}

export function getTodayIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getYearMonth(dateIso: string): string {
  return dateIso.slice(0, 7);
}

export function addMonths(yearMonth: string, delta: number): string {
  const [yStr, mStr] = yearMonth.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const total = y * 12 + (m - 1) + delta;
  const newY = Math.floor(total / 12);
  const newM = ((total % 12) + 12) % 12 + 1;
  return `${String(newY).padStart(4, '0')}-${String(newM).padStart(2, '0')}`;
}

export function getNextMonth(todayIso: string = getTodayIso()): string {
  return addMonths(getYearMonth(todayIso), 1);
}

export function clampDayOfMonth(year: number, month1to12: number, day: number): number {
  const daysInMonth = new Date(year, month1to12, 0).getDate();
  return Math.max(1, Math.min(daysInMonth, Math.floor(day)));
}

export function buildDateIso(year: number, month1to12: number, day: number): string {
  const safeDay = clampDayOfMonth(year, month1to12, day);
  return `${String(year).padStart(4, '0')}-${String(month1to12).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const MONTH_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

export function formatMonthLabel(yearMonth: string): string {
  const [y, m] = yearMonth.split('-').map(Number);
  if (!y || !m) return yearMonth;
  return `${MONTH_NAMES[m - 1]} de ${y}`;
}

export function formatMonthShort(yearMonth: string): string {
  const [y, m] = yearMonth.split('-').map(Number);
  if (!y || !m) return yearMonth;
  return `${MONTH_SHORT[m - 1]}/${String(y).slice(2)}`;
}

export function formatDateBR(dateIso: string | null | undefined): string {
  if (!dateIso) return '—';
  const [y, m, d] = dateIso.slice(0, 10).split('-');
  if (!y || !m || !d) return dateIso;
  return `${d}/${m}/${y}`;
}

export function diffMonths(fromYearMonth: string, toYearMonth: string): number {
  const [y1, m1] = fromYearMonth.split('-').map(Number);
  const [y2, m2] = toYearMonth.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}
