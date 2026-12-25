import { buildDateIso } from './money';
import type { RecurringRule, Transaction } from './types';

export interface ProjectedRecurringOccurrence {
  rule: RecurringRule;
  month: string;
  date: string;
  description: string;
  category: string;
  amountCents: number;
  isVirtual: true;
}

/**
 * Expande as regras recorrentes ativas para um mês específico (YYYY-MM),
 * ignorando ocorrências já materializadas em `transactions` ou puladas via `exceptions`.
 */
export function expandRecurringForMonth(
  rules: RecurringRule[],
  monthTransactions: Transaction[],
  month: string,
): ProjectedRecurringOccurrence[] {
  const materializedRuleIds = new Set(
    monthTransactions
      .filter((tx) => tx.competenceMonth === month && tx.recurringRuleId)
      .map((tx) => tx.recurringRuleId as string),
  );

  const [y, m] = month.split('-').map(Number);
  const result: ProjectedRecurringOccurrence[] = [];

  for (const rule of rules) {
    if (!rule.active) continue;
    if (month < rule.startMonth) continue;
    if (rule.endMonth && month > rule.endMonth) continue;
    if (materializedRuleIds.has(rule.id)) continue;

    const exception = rule.exceptions?.[month];
    if (exception?.skipped) continue;

    result.push({
      rule,
      month,
      date: buildDateIso(y, m, rule.dayOfMonth),
      description: exception?.overrideDescription ?? rule.description,
      category: rule.category,
      amountCents: exception?.overrideAmountCents ?? rule.amountCents,
      isVirtual: true,
    });
  }

  return result;
}
