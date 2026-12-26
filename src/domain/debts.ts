import { addMonths, buildDateIso, getTodayIso, getYearMonth, splitInstallmentsCents } from './money';
import {
  DEBT_TRANSFER_METHODS,
  type Debt,
  type DebtInterestMode,
  type DebtInterestRegime,
  type DebtInterestScope,
  type DebtStatus,
} from './types';

export function getDebtLentMethod(debt: Pick<Debt, 'lentMethod' | 'paymentMethod'>): string {
  return (debt.lentMethod || debt.paymentMethod || 'Pix').trim();
}

export function formatTransferMethod(base: string, customDetail?: string): string {
  const cleanBase = base.trim();
  const cleanDetail = (customDetail ?? '').trim();
  if (cleanBase === 'Outro' && cleanDetail) {
    return `Outro (${cleanDetail})`;
  }
  return cleanBase || 'Pix';
}

export function splitTransferMethod(raw?: string): { base: string; detail: string } {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return { base: 'Pix', detail: '' };
  if ((DEBT_TRANSFER_METHODS as readonly string[]).includes(trimmed)) {
    return { base: trimmed, detail: '' };
  }
  const outroMatch = /^Outro\s*\((.+)\)$/i.exec(trimmed);
  if (outroMatch) {
    return { base: 'Outro', detail: outroMatch[1].trim() };
  }
  return { base: 'Outro', detail: trimmed };
}

export function getDebtReceivedMethodsSummary(debt: Pick<Debt, 'payments'>): string {
  if (debt.payments.length === 0) return '';
  const unique: string[] = [];
  for (const p of debt.payments) {
    const m = (p.method || 'Pix').trim();
    if (!unique.includes(m)) unique.push(m);
  }
  return unique.join(', ');
}

export function getDebtPaidCents(debt: Debt): number {
  return debt.payments.reduce((sum, p) => sum + p.amountCents, 0);
}

export function getDebtRemainingCents(debt: Debt): number {
  return Math.max(0, debt.originalAmountCents - getDebtPaidCents(debt));
}

export function computeDebtStatus(debt: Debt): DebtStatus {
  if (debt.status === 'uncollectible') return 'uncollectible';
  const paid = getDebtPaidCents(debt);
  if (paid >= debt.originalAmountCents && debt.originalAmountCents > 0) return 'paid';
  if (paid > 0) return 'partial';
  return 'open';
}

export function isDebtOverdue(debt: Debt, todayIso: string = getTodayIso()): boolean {
  const status = computeDebtStatus(debt);
  if (status === 'paid' || status === 'uncollectible') return false;
  return Boolean(debt.expectedDate && debt.expectedDate < todayIso);
}

export interface DebtTermsInput {
  principalCents: number;
  interestMode: DebtInterestMode;
  finalAmountCents?: number;
  perInstallmentCents?: number;
  interestPercent?: number;
  interestScope?: DebtInterestScope;
  interestRegime?: DebtInterestRegime;
  interestMonths?: number;
  installmentCount: number;
}

export interface DebtTermsResult {
  principalCents: number;
  totalToReceiveCents: number;
  gainCents: number;
  gainPercent: number;
  hasInterest: boolean;
  installmentCount: number;
  installmentAmountsCents: number[];
  perInstallmentCents: number;
}

/**
 * Calcula valor total a receber, ganho (R$ e %) e parcelas de uma dívida.
 * Exemplos:
 * - 100 que voltam 150 -> gainCents: 5000 (50%)
 * - 500 em 2x de 300 -> total: 60000, gainCents: 10000 (20%)
 * - 500 em 2x de 250 -> sem juros (gainCents: 0, 0%)
 */
export function computeDebtTerms(input: DebtTermsInput): DebtTermsResult {
  const principalCents = Math.max(0, Math.round(input.principalCents));
  const count = Math.max(1, Math.min(48, Math.floor(input.installmentCount || 1)));
  let totalToReceiveCents = principalCents;

  if (input.interestMode === 'final_amount') {
    if (input.perInstallmentCents !== undefined && input.perInstallmentCents > 0) {
      totalToReceiveCents = Math.round(input.perInstallmentCents) * count;
    } else if (input.finalAmountCents !== undefined && input.finalAmountCents >= 0) {
      totalToReceiveCents = Math.round(input.finalAmountCents);
    }
  } else if (input.interestMode === 'percent') {
    const rate = Math.max(0, input.interestPercent ?? 0) / 100;
    const scope = input.interestScope ?? 'total';
    const regime = input.interestRegime ?? 'simple';
    const months = Math.max(1, Math.round(input.interestMonths ?? count));

    if (scope === 'total') {
      totalToReceiveCents = Math.round(principalCents * (1 + rate));
    } else if (regime === 'simple') {
      totalToReceiveCents = Math.round(principalCents * (1 + rate * months));
    } else {
      totalToReceiveCents = Math.round(principalCents * Math.pow(1 + rate, months));
    }
  }

  const gainCents = totalToReceiveCents - principalCents;
  const gainPercent =
    principalCents > 0 ? Math.round((gainCents / principalCents) * 10000) / 100 : 0;
  const installmentAmountsCents = splitInstallmentsCents(totalToReceiveCents, count);

  return {
    principalCents,
    totalToReceiveCents,
    gainCents,
    gainPercent,
    hasInterest: gainCents !== 0,
    installmentCount: count,
    installmentAmountsCents,
    perInstallmentCents: installmentAmountsCents[0] ?? totalToReceiveCents,
  };
}

export function buildDefaultInstallmentDates(firstDueDate: string, count: number): string[] {
  const safeCount = Math.max(1, Math.min(48, Math.floor(count || 1)));
  const baseMonth = getYearMonth(firstDueDate || getTodayIso());
  const day = Number((firstDueDate || getTodayIso()).slice(8, 10)) || 10;
  return Array.from({ length: safeCount }, (_, i) => {
    const m = addMonths(baseMonth, i);
    const [y, mo] = m.split('-').map(Number);
    return buildDateIso(y, mo, day);
  });
}

export function getDebtSummary(debt: Debt) {
  const principalCents = debt.principalAmountCents ?? debt.originalAmountCents;
  const totalToReceiveCents = debt.originalAmountCents;
  const gainCents = totalToReceiveCents - principalCents;
  const gainPercent =
    principalCents > 0 ? Math.round((gainCents / principalCents) * 10000) / 100 : 0;
  const installmentCount = debt.installmentSchedule?.length ?? debt.installmentCount ?? 1;
  const perInstallmentCents =
    debt.installmentSchedule?.[0]?.amountCents ??
    splitInstallmentsCents(totalToReceiveCents, installmentCount)[0] ??
    totalToReceiveCents;

  return {
    principalCents,
    totalToReceiveCents,
    gainCents,
    gainPercent,
    hasInterest: gainCents !== 0,
    installmentCount,
    perInstallmentCents,
  };
}

/**
 * Calcula quanto ainda é previsto receber de uma dívida em um mês específico (YYYY-MM).
 * Se houver cronograma de parcelas, aloca os pagamentos já recebidos das primeiras parcelas em diante.
 */
export function getDebtExpectedInMonthCents(debt: Debt, month: string): number {
  const status = computeDebtStatus(debt);
  if (status === 'paid' || status === 'uncollectible') return 0;

  if (debt.installmentSchedule && debt.installmentSchedule.length > 0) {
    let paidRemaining = getDebtPaidCents(debt);
    let expectedInMonth = 0;
    for (const inst of debt.installmentSchedule) {
      const covered = Math.min(inst.amountCents, paidRemaining);
      paidRemaining -= covered;
      const open = Math.max(0, inst.amountCents - covered);
      if (getYearMonth(inst.dueDate) === month) {
        expectedInMonth += open;
      }
    }
    return expectedInMonth;
  }

  return getYearMonth(debt.expectedDate) === month ? getDebtRemainingCents(debt) : 0;
}

export interface InterestCalcInput {
  principalCents: number;
  ratePercent: number; // ex.: 1.0 para 1%
  ratePeriod: 'monthly' | 'annual';
  duration: number;
  durationUnit: 'months' | 'years';
  monthlyContributionCents?: number;
}

export interface InterestMonthPoint {
  month: number;
  investedCents: number;
  simpleTotalCents: number;
  compoundTotalCents: number;
}

export interface InterestCalcResult {
  totalMonths: number;
  monthlyRateDecimal: number;
  investedCents: number;
  simpleInterestCents: number;
  simpleTotalCents: number;
  compoundInterestCents: number;
  compoundTotalCents: number;
  differenceCents: number;
  series: InterestMonthPoint[];
}

/**
 * Calculadora comparativa de juros simples vs. juros compostos.
 * Quando a taxa é anual:
 * - Para juros compostos: taxa mensal equivalente = (1 + i_a)^(1/12) - 1
 * - Para juros simples: taxa mensal proporcional = i_a / 12
 */
export function calculateInterest(input: InterestCalcInput): InterestCalcResult {
  const principal = Math.max(0, Math.round(input.principalCents));
  const contrib = Math.max(0, Math.round(input.monthlyContributionCents ?? 0));
  const totalMonths = Math.max(
    1,
    Math.min(600, Math.round(input.durationUnit === 'years' ? input.duration * 12 : input.duration)),
  );
  const rawRate = Math.max(0, input.ratePercent) / 100;

  const monthlySimpleRate = input.ratePeriod === 'annual' ? rawRate / 12 : rawRate;
  const monthlyCompoundRate =
    input.ratePeriod === 'annual' ? Math.pow(1 + rawRate, 1 / 12) - 1 : rawRate;

  let compoundFloat = principal;
  let simpleInterestAccum = 0;
  let invested = principal;
  const series: InterestMonthPoint[] = [];

  for (let m = 1; m <= totalMonths; m++) {
    // Juros do mês sobre o capital acumulado no início do mês
    simpleInterestAccum += invested * monthlySimpleRate;
    compoundFloat = compoundFloat * (1 + monthlyCompoundRate);

    // Aporte no fim do mês
    invested += contrib;
    compoundFloat += contrib;

    series.push({
      month: m,
      investedCents: Math.round(invested),
      simpleTotalCents: Math.round(invested + simpleInterestAccum),
      compoundTotalCents: Math.round(compoundFloat),
    });
  }

  const simpleInterestCents = Math.round(simpleInterestAccum);
  const simpleTotalCents = invested + simpleInterestCents;
  const compoundTotalCents = Math.round(compoundFloat);
  const compoundInterestCents = compoundTotalCents - invested;

  return {
    totalMonths,
    monthlyRateDecimal: monthlyCompoundRate,
    investedCents: invested,
    simpleInterestCents,
    simpleTotalCents,
    compoundInterestCents,
    compoundTotalCents,
    differenceCents: compoundTotalCents - simpleTotalCents,
    series,
  };
}
