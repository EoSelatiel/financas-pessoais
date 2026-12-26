import { describe, expect, it } from 'vitest';
import { computeEmergencyFundSummary, createDefaultEmergencyFund } from '../domain/emergencyFund';
import {
  ALL_HELP_TOPIC_IDS,
  computePopoverPosition,
  getHelpTopic,
  HELP_ORIGIN_LABELS,
  parseHelpInlineSegments,
} from '../domain/helpContent';
import type { RecurringRule } from '../domain/types';

function rectsOverlap(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
): boolean {
  return !(
    a.right <= b.left ||
    a.left >= b.right ||
    a.bottom <= b.top ||
    a.top >= b.bottom
  );
}

describe('Caixas de Ajuda (Victoria 3 — Reserva de Emergência)', () => {
  it('gera exemplos reais com os números do usuário e fórmulas fiéis ao código', () => {
    const rules: RecurringRule[] = [
      {
        id: 'r1',
        type: 'expense',
        description: 'Aluguel',
        category: 'Moradia',
        amountCents: 150000,
        dayOfMonth: 5,
        sourceType: 'account',
        sourceId: 'acc_main',
        startMonth: '2026-01',
        active: true,
        exceptions: {},
        createdAt: '',
      },
    ];
    const fund = {
      ...createDefaultEmergencyFund(),
      currentAmountCents: 300000, // R$ 3.000
      targetMonths: 6,
      essentialExpenseSource: 'fixed_and_extras' as const,
      extraEssentialItems: [{ id: 'e1', name: 'Mercado', amountCents: 50000 }],
      monthlyContributionCents: 150000, // R$ 1.500/mês
    };
    const summary = computeEmergencyFundSummary(fund, [], 0, [], '2026-12-25', {
      transactions: [],
      recurringRules: rules,
    });
    const live = { emergencyFund: fund, emergencySummary: summary };

    const meta = getHelpTopic('reserva_meta', live);
    expect(meta.whatIs).toContain('[[reserva_gastos_essenciais|');
    expect(meta.whatFor).toContain('salário NÃO entra');
    expect(meta.example).toMatch(/R\$\s2\.000,00\s×\s6\s=\sR\$\s12\.000,00/);
    expect(meta.codeLocation).toContain('emergencyFund.ts');

    const prazo = getHelpTopic('reserva_prazo', live);
    expect(prazo.formula).toContain('Math.ceil');
    expect(prazo.example).toContain('6 meses');

    const fixas = getHelpTopic('reserva_fixas_extras', live);
    expect(fixas.example).toMatch(/R\$\s1\.500,00/);
    expect(fixas.example).toMatch(/R\$\s500,00/);
    expect(fixas.example).toMatch(/R\$\s2\.000,00/);
  });

  it('faz parse seguro de termos internos [[topicId|label]]', () => {
    const segs = parseHelpInlineSegments(
      'Baseado em [[reserva_gastos_essenciais|gastos essenciais]] e [[invalido|texto]].',
    );
    expect(segs).toEqual([
      { kind: 'text', text: 'Baseado em ' },
      { kind: 'term', topicId: 'reserva_gastos_essenciais', label: 'gastos essenciais' },
      { kind: 'text', text: ' e ' },
      { kind: 'text', text: 'texto' },
      { kind: 'text', text: '.' },
    ]);
  });

  it('posiciona a caixa sem sair da janela e sem cobrir o termo em todas as bordas', () => {
    const viewport = { width: 1280, height: 800 };
    const popSize = { width: 340, height: 320 };
    const anchors = [
      // Topo-esquerdo
      { left: 20, top: 20, right: 90, bottom: 42, width: 70, height: 22 },
      // Topo-direito (deve jogar para a esquerda)
      { left: 1180, top: 20, right: 1260, bottom: 42, width: 80, height: 22 },
      // Base-esquerda
      { left: 30, top: 750, right: 120, bottom: 772, width: 90, height: 22 },
      // Base-direita
      { left: 1160, top: 740, right: 1250, bottom: 765, width: 90, height: 25 },
      // Centro
      { left: 600, top: 380, right: 680, bottom: 404, width: 80, height: 24 },
    ];

    for (const anchor of anchors) {
      const pos = computePopoverPosition(anchor, popSize, viewport);
      const box = {
        left: pos.left,
        top: pos.top,
        right: pos.left + popSize.width,
        bottom: pos.top + Math.min(popSize.height, pos.maxHeight),
      };
      expect(box.left).toBeGreaterThanOrEqual(10);
      expect(box.top).toBeGreaterThanOrEqual(10);
      expect(box.right).toBeLessThanOrEqual(viewport.width - 10);
      expect(box.bottom).toBeLessThanOrEqual(viewport.height - 10);
      expect(rectsOverlap(box, anchor)).toBe(false);
    }
  });

  it('valida todos os tópicos do arquivo único (zero referências quebradas) e números vivos', () => {
    const fund = {
      ...createDefaultEmergencyFund(),
      currentAmountCents: 300000,
      targetMonths: 6,
      essentialExpenseSource: 'manual' as const,
      manualMonthlyEssentialCents: 200000,
    };
    const summary = computeEmergencyFundSummary(fund, [], 0, [], '2026-12-25');
    const live = {
      emergencyFund: fund,
      emergencySummary: summary,
      stockDefaultMinYield: 8,
      stockWeights: { margin: 50, yield: 20, levelCost: 20, concentration: 10 },
      hasBrapiToken: true,
      portfolioAssetsCount: 3,
      watchingAssetsCount: 2,
      debtsOpenCents: 45000,
      debtsCount: 1,
    };

    const known = new Set<string>(ALL_HELP_TOPIC_IDS);
    const refRegex = /\[\[([a-z0-9_]+)\|[^\]]+\]\]/gi;

    for (const id of ALL_HELP_TOPIC_IDS) {
      const topic = getHelpTopic(id, live);
      expect(topic.title.trim().length).toBeGreaterThan(0);
      expect(topic.whatIs.trim().length).toBeGreaterThan(0);
      expect(topic.whatFor.trim().length).toBeGreaterThan(0);
      expect(topic.formula.trim().length).toBeGreaterThan(0);
      expect(topic.example.trim().length).toBeGreaterThan(0);
      expect(Object.keys(HELP_ORIGIN_LABELS)).toContain(topic.origin);
      expect(topic.codeLocation.trim().length).toBeGreaterThan(0);

      // Zero referências [[id|label]] quebradas
      const combined = `${topic.whatIs} ${topic.whatFor} ${topic.example} ${topic.sourceDetail}`;
      let match: RegExpExecArray | null;
      refRegex.lastIndex = 0;
      while ((match = refRegex.exec(combined)) !== null) {
        expect(known.has(match[1])).toBe(true);
      }
    }

    expect(getHelpTopic('ranking_mes', live).example).toContain('Margem 50%');
    expect(getHelpTopic('bazin_teto', live).example).toContain('8%');
    expect(getHelpTopic('dividas_a_receber', live).example).toMatch(/R\$\s450,00/);
    expect(getHelpTopic('ativos_carteira_unico', live).example).toContain('3 ativo(s)');
    expect(getHelpTopic('brapi_busca', live).example).toContain('configurado');
  });

  it('nivela 3 popovers de 320px lado a lado em 1280x800 sem sobreposição', () => {
    const viewport = { width: 1280, height: 800 };
    const size = { width: 320, height: 340 };
    const term1 = { left: 260, top: 380, right: 300, bottom: 400, width: 40, height: 20 };

    const p1 = computePopoverPosition(term1, size, viewport);
    const box1 = { left: p1.left, top: p1.top, right: p1.left + 320, bottom: p1.top + 340, width: 320, height: 340 };
    expect(rectsOverlap(box1, term1)).toBe(false);

    // Nível 2 ancorado na borda externa do box1 (simula getAnchorRectForLevel)
    const anchor2 = { left: box1.left, right: box1.right, width: box1.width, top: 430, bottom: 450, height: 20 };
    const p2 = computePopoverPosition(anchor2, size, viewport);
    const box2 = { left: p2.left, top: p2.top, right: p2.left + 320, bottom: p2.top + 340, width: 320, height: 340 };
    expect(rectsOverlap(box2, box1)).toBe(false);

    // Nível 3 ancorado na borda externa do box2
    const anchor3 = { left: box2.left, right: box2.right, width: box2.width, top: 470, bottom: 490, height: 20 };
    const p3 = computePopoverPosition(anchor3, size, viewport);
    const box3 = { left: p3.left, top: p3.top, right: p3.left + 320, bottom: p3.top + 340, width: 320, height: 340 };
    expect(rectsOverlap(box3, box2)).toBe(false);
    expect(box3.right).toBeLessThanOrEqual(viewport.width - 10);
  });
});
