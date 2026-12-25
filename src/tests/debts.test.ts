import { describe, expect, it } from 'vitest';
import {
  calculateInterest,
  computeDebtStatus,
  getDebtPaidCents,
  getDebtRemainingCents,
  isDebtOverdue,
} from '../domain/debts';
import type { Debt } from '../domain/types';

describe('dívidas (quem me deve)', () => {
  const baseDebt: Debt = {
    id: 'd1',
    debtorName: 'Maria',
    originalAmountCents: 50000,
    date: '2026-11-01',
    paymentMethod: 'Pix',
    expectedDate: '2026-12-10',
    status: 'open',
    payments: [],
    createdAt: '2026-11-01',
  };

  it('detecta atraso corretamente e não apaga dívida', () => {
    expect(isDebtOverdue(baseDebt, '2026-12-25')).toBe(true);
    expect(isDebtOverdue(baseDebt, '2026-12-05')).toBe(false);
  });

  it('calcula pagamento parcial e quitação', () => {
    const partial: Debt = {
      ...baseDebt,
      payments: [{ id: 'p1', date: '2026-12-05', amountCents: 20000, method: 'Pix', accountId: 'a1' }],
    };
    expect(getDebtPaidCents(partial)).toBe(20000);
    expect(getDebtRemainingCents(partial)).toBe(30000);
    expect(computeDebtStatus(partial)).toBe('partial');

    const paid: Debt = {
      ...partial,
      payments: [
        ...partial.payments,
        { id: 'p2', date: '2026-12-20', amountCents: 30000, method: 'Pix', accountId: 'a1' },
      ],
    };
    expect(computeDebtStatus(paid)).toBe('paid');
    expect(isDebtOverdue(paid, '2027-01-10')).toBe(false);
  });

  it('preserva status "não vou receber" (uncollectible)', () => {
    const lost: Debt = { ...baseDebt, status: 'uncollectible' };
    expect(computeDebtStatus(lost)).toBe('uncollectible');
    expect(isDebtOverdue(lost, '2027-01-10')).toBe(false);
  });
});

describe('calculadora de juros simples e compostos', () => {
  it('calcula exatamente sem aportes mensais', () => {
    const res = calculateInterest({
      principalCents: 100000, // R$ 1.000,00
      ratePercent: 1,
      ratePeriod: 'monthly',
      duration: 12,
      durationUnit: 'months',
    });

    // Simples: 1000 * (1 + 0.01 * 12) = 1120,00
    expect(res.simpleTotalCents).toBe(112000);
    // Composto: 1000 * (1.01)^12 = 1126,83
    expect(res.compoundTotalCents).toBe(112683);
    expect(res.differenceCents).toBe(683);
  });

  it('suporta taxa anual equivalente e aportes mensais', () => {
    const res12NoContrib = calculateInterest({
      principalCents: 100000,
      ratePercent: 12,
      ratePeriod: 'annual',
      duration: 1,
      durationUnit: 'years',
    });
    // Taxa anual equivalente: em 12 meses sem aporte ambos rendem exatamente 12%
    expect(res12NoContrib.simpleTotalCents).toBe(112000);
    expect(res12NoContrib.compoundTotalCents).toBe(112000);

    const res24 = calculateInterest({
      principalCents: 100000,
      monthlyContributionCents: 50000,
      ratePercent: 12,
      ratePeriod: 'annual',
      duration: 2,
      durationUnit: 'years',
    });
    expect(res24.investedCents).toBe(1300000);
    expect(res24.compoundTotalCents).toBeGreaterThan(res24.simpleTotalCents);
  });
});
