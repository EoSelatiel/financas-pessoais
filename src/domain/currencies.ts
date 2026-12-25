import { diffMonths, foreignCentsToBrlCents, getTodayIso, getYearMonth, RATE_SCALE } from './money';
import type { CurrencyConfig, CurrencyPurchase, TravelGoal } from './types';

export function computePurchaseTotalCostBrlCents(
  foreignCents: number,
  rateMicros: number,
  iofCents: number,
  spreadCents: number,
): number {
  const baseBrlCents = foreignCentsToBrlCents(foreignCents, rateMicros);
  return baseBrlCents + Math.max(0, iofCents) + Math.max(0, spreadCents);
}

export interface StorageLocationBucket {
  location: string;
  foreignCents: number;
}

export interface CurrencySummary {
  currency: CurrencyConfig;
  totalForeignCents: number;
  totalCostBrlCents: number;
  averageRateMicros: number;
  currentValueBrlCents: number;
  gainLossCents: number;
  gainLossPercent: number;
  byLocation: StorageLocationBucket[];
}

export function computeCurrencySummary(
  currency: CurrencyConfig,
  purchases: CurrencyPurchase[],
): CurrencySummary {
  const filtered = purchases.filter((p) => p.currencyCode === currency.code);
  const totalForeignCents = filtered.reduce((sum, p) => sum + p.foreignCents, 0);
  const totalCostBrlCents = filtered.reduce((sum, p) => sum + p.totalCostBrlCents, 0);

  const averageRateMicros =
    totalForeignCents > 0 ? Math.round((totalCostBrlCents * RATE_SCALE) / totalForeignCents) : 0;

  const currentValueBrlCents =
    currency.currentRateMicros > 0
      ? foreignCentsToBrlCents(totalForeignCents, currency.currentRateMicros)
      : totalCostBrlCents;

  const gainLossCents = currentValueBrlCents - totalCostBrlCents;
  const gainLossPercent = totalCostBrlCents > 0 ? (gainLossCents / totalCostBrlCents) * 100 : 0;

  const locMap = new Map<string, number>();
  for (const p of filtered) {
    const loc = p.storageLocation.trim() || 'Não informado';
    locMap.set(loc, (locMap.get(loc) ?? 0) + p.foreignCents);
  }

  const byLocation = Array.from(locMap.entries())
    .map(([location, foreignCents]) => ({ location, foreignCents }))
    .sort((a, b) => b.foreignCents - a.foreignCents);

  return {
    currency,
    totalForeignCents,
    totalCostBrlCents,
    averageRateMicros,
    currentValueBrlCents,
    gainLossCents,
    gainLossPercent,
    byLocation,
  };
}

export interface TravelGoalProgress {
  goal: TravelGoal;
  currentForeignCents: number;
  remainingForeignCents: number;
  progressPercent: number;
  monthsRemaining: number;
  monthlyNeededForeignCents: number;
  monthlyNeededBrlCents: number;
  isReached: boolean;
}

export function computeTravelGoalProgress(
  goal: TravelGoal,
  currentForeignCents: number,
  currentRateMicros: number,
  todayIso: string = getTodayIso(),
): TravelGoalProgress {
  const safeCurrent = Math.max(0, currentForeignCents);
  const target = Math.max(0, goal.targetForeignCents);
  const remainingForeignCents = Math.max(0, target - safeCurrent);
  const progressPercent = target > 0 ? Math.min(100, Math.round((safeCurrent / target) * 100)) : 0;

  const rawMonths = goal.targetDate
    ? diffMonths(getYearMonth(todayIso), getYearMonth(goal.targetDate))
    : 1;
  const monthsRemaining = Math.max(1, rawMonths);

  const monthlyNeededForeignCents =
    remainingForeignCents > 0 ? Math.ceil(remainingForeignCents / monthsRemaining) : 0;
  const monthlyNeededBrlCents =
    currentRateMicros > 0
      ? foreignCentsToBrlCents(monthlyNeededForeignCents, currentRateMicros)
      : 0;

  return {
    goal,
    currentForeignCents: safeCurrent,
    remainingForeignCents,
    progressPercent,
    monthsRemaining,
    monthlyNeededForeignCents,
    monthlyNeededBrlCents,
    isReached: target > 0 && safeCurrent >= target,
  };
}
