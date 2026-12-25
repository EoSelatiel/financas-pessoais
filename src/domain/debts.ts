import { getTodayIso } from './money';
import type { Debt, DebtStatus } from './types';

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
