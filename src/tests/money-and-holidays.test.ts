import { describe, expect, it } from 'vitest';
import {
  getBrazilianHolidays,
  getCardEffectivePaymentDate,
  getFirstBusinessDayOfMonth,
  isBusinessDay,
} from '../domain/holidays';
import {
  addMonths,
  foreignCentsToBrlCents,
  getNextMonth,
  parseMoneyInputToCents,
  parseRateInputToMicros,
  splitInstallmentsCents,
} from '../domain/money';

describe('money helpers (inteiros em centavos)', () => {
  it('converte entradas monetárias PT-BR e EN sem drift', () => {
    expect(parseMoneyInputToCents('1.234,56')).toBe(123456);
    expect(parseMoneyInputToCents('R$ 50,5')).toBe(5050);
    expect(parseMoneyInputToCents('100')).toBe(10000);
    expect(parseMoneyInputToCents('1234.56')).toBe(123456);
    expect(parseMoneyInputToCents('')).toBe(0);
  });

  it('divide parcelamentos mantendo soma exata em centavos', () => {
    const parts = splitInstallmentsCents(10000, 3);
    expect(parts).toEqual([3334, 3333, 3333]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(10000);

    const parts7 = splitInstallmentsCents(1000, 7);
    expect(parts7.reduce((a, b) => a + b, 0)).toBe(1000);
  });

  it('converte cotação escalada em centavos BRL', () => {
    const rate = parseRateInputToMicros('6,1542');
    expect(rate).toBe(61542);
    expect(foreignCentsToBrlCents(10000, rate)).toBe(61542); // € 100,00 = R$ 615,42
  });

  it('manipula meses corretamente', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(getNextMonth('2026-12-25')).toBe('2027-01');
  });
});

describe('feriados nacionais brasileiros e dias úteis', () => {
  it('inclui feriados fixos e móveis em 2027', () => {
    const holidays2027 = getBrazilianHolidays(2027);
    expect(holidays2027.has('2027-01-01')).toBe(true); // Confraternização Universal
    expect(holidays2027.has('2027-04-21')).toBe(true); // Tiradentes
    expect(holidays2027.has('2027-11-20')).toBe(true); // Consciência Negra
    expect(holidays2027.has('2027-12-25')).toBe(true); // Natal
    // Páscoa 2027 = 28/03 -> Sexta-Feira Santa = 26/03
    expect(holidays2027.has('2027-03-26')).toBe(true);
    // Carnaval terça = 28/03 - 47 dias = 09/02/2027
    expect(holidays2027.has('2027-02-09')).toBe(true);
  });

  it('pula 01/01 (feriado) e fim de semana ao calcular 1º dia útil de Jan/2027', () => {
    // 2027-01-01 é sexta (feriado), 02 sáb, 03 dom -> 1º dia útil é segunda 2027-01-04
    expect(isBusinessDay('2027-01-01')).toBe(false);
    expect(isBusinessDay('2027-01-02')).toBe(false);
    expect(getFirstBusinessDayOfMonth(2027, 1)).toBe('2027-01-04');
    expect(getCardEffectivePaymentDate('2027-01', 10, 'first_business_day')).toBe('2027-01-04');
  });

  it('posterga vencimento que cai em fim de semana para próximo dia útil', () => {
    // 2027-01-10 é domingo -> próximo dia útil é 2027-01-11
    expect(getCardEffectivePaymentDate('2027-01', 10, 'due_date')).toBe('2027-01-11');
  });
});
