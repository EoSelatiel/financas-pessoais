import { describe, expect, it } from 'vitest';
import {
  buildCalculationTransparencyReport,
  ORIGIN_LABELS,
  SECTION_LABELS,
} from '../domain/transparency';

describe('Transparência (Como calculamos)', () => {
  it('retorna todas as 4 seções com campos obrigatórios e regras fiéis ao código', () => {
    const entries = buildCalculationTransparencyReport({
      defaultMinYieldPercent: 6,
      weights: { margin: 35, yield: 30, levelCost: 20, concentration: 15 },
      targetMonths: 3,
      essentialExpenseSource: 'fixed_and_extras',
      suggestedSurplusPercent: 50,
      hasBrapiToken: false,
    });

    const sections = new Set(entries.map((e) => e.section));
    expect(sections).toEqual(new Set(Object.keys(SECTION_LABELS)));

    for (const entry of entries) {
      expect(entry.title.trim().length).toBeGreaterThan(0);
      expect(entry.parameter.trim().length).toBeGreaterThan(0);
      expect(entry.formula.trim().length).toBeGreaterThan(0);
      expect(Object.keys(ORIGIN_LABELS)).toContain(entry.origin);
      expect(entry.originDetail.trim().length).toBeGreaterThan(0);
      expect(entry.dataSource.trim().length).toBeGreaterThan(0);
      expect(entry.codeLocation.trim().length).toBeGreaterThan(0);
    }

    const joined = entries.map((e) => `${e.title} ${e.formula} ${e.originDetail}`).join(' ');
    expect(joined).toContain('NÃO entra no cálculo da meta');
    expect(joined).toContain('acima do preço-teto');
    expect(joined).toContain('antes dos observados');
  });

  it('reflete dinamicamente parâmetros e pesos customizados do usuário', () => {
    const entries = buildCalculationTransparencyReport({
      defaultMinYieldPercent: 8,
      weights: { margin: 50, yield: 20, levelCost: 20, concentration: 10 },
      targetMonths: 6,
      essentialExpenseSource: 'manual',
      suggestedSurplusPercent: 75,
      hasBrapiToken: true,
    });

    const bazin = entries.find((e) => e.id === 'bazin_ceiling');
    expect(bazin?.weightOrValue).toContain('8%');

    const score = entries.find((e) => e.id === 'weighted_score');
    expect(score?.weightOrValue).toContain('Margem 50%');
    expect(score?.weightOrValue).toContain('Yield 20%');
    expect(score?.weightOrValue).toContain('Custo nível 20%');
    expect(score?.weightOrValue).toContain('Concentração 10%');

    const brapi = entries.find((e) => e.id === 'brapi_lookup');
    expect(brapi?.parameter).toContain('configurado');
    expect(brapi?.parameter).not.toContain('não configurado');

    const goal = entries.find((e) => e.id === 'emergency_goal');
    expect(goal?.parameter).toContain('6 meses');
    expect(goal?.weightOrValue).toContain('Valor manual digitado');
    expect(goal?.formula).toContain('× 6');

    const adv = entries.find((e) => e.id === 'emergency_advanced');
    expect(adv?.parameter).toContain('75%');
  });
});
