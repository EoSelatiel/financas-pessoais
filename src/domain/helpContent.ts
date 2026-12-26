import type { CurrencySummary } from './currencies';
import type { NextMonthOverview } from './dashboard';
import { CVM_EMERGENCY_NOTE, type EmergencyFundSummary } from './emergencyFund';
import type { PortfolioComparison } from './investments';
import { formatBRL, formatCurrency, formatPercent } from './money';
import { DEFAULT_BAZIN_YIELD_PERCENT, DEFAULT_STOCK_WEIGHTS } from './stocks';
import type { EmergencyFundConfig, StockRankingWeights } from './types';

export type HelpOrigin = 'method' | 'user_rule' | 'app_choice';

export const ALL_HELP_TOPIC_IDS = [
  // Reserva de Emergência
  'reserva_emergencia',
  'reserva_meta',
  'reserva_guardado',
  'reserva_falta',
  'reserva_gastos_essenciais',
  'reserva_meses',
  'reserva_prazo',
  'reserva_rendimento',
  'reserva_sugestao_salario',
  'reserva_fora_estrategia',
  'reserva_cvm',
  'reserva_fixas_extras',
  // Investimentos, Estratégia, Simulador, Ações, Dividendos, Moedas, Perfil
  'estrategia_faixas',
  'estrategia_alvo_zero',
  'estrategia_vs_real',
  'simulador_aporte',
  'simulador_automatico',
  'simulador_manual',
  'simulador_hibrido',
  'ativos_carteira_unico',
  'observando_ativos',
  'assistente_acoes',
  'bazin_teto',
  'margem_teto',
  'dividend_yield_12m',
  'nivel_dividendos',
  'graham_ref',
  'ranking_mes',
  'brapi_busca',
  'dividendos_recebidos',
  'moedas_viagem',
  'perfil_investidor',
  // Início
  'inicio_proximo_mes',
  'inicio_saldo_atual',
  'inicio_gastos_categoria',
  // Lançamentos
  'cartoes_fatura',
  'parcelamentos',
  'despesas_fixas',
  // Gráficos
  'painel_graficos',
  // Dívidas
  'dividas_a_receber',
  'juros_simples_compostos',
  // Mais / Backup
  'backup_criptografia',
] as const;

export type HelpTopicId = (typeof ALL_HELP_TOPIC_IDS)[number];

export const HELP_ORIGIN_LABELS: Record<HelpOrigin, string> = {
  method: 'Método clássico',
  user_rule: 'Regra sua',
  app_choice: 'Escolha do app',
};

export interface HelpLiveData {
  emergencyFund: EmergencyFundConfig;
  emergencySummary: EmergencyFundSummary;
  overview?: NextMonthOverview;
  portfolioComparison?: PortfolioComparison;
  stockDefaultMinYield?: number;
  stockWeights?: StockRankingWeights;
  hasBrapiToken?: boolean;
  portfolioAssetsCount?: number;
  watchingAssetsCount?: number;
  debtsOpenCents?: number;
  debtsCount?: number;
  eurSummary?: CurrencySummary | null;
}

export interface HelpTopicContent {
  id: HelpTopicId;
  title: string;
  whatIs: string;
  whatFor: string;
  formula: string;
  example: string;
  origin: HelpOrigin;
  originLabel: string;
  sourceDetail: string;
  codeLocation: string;
}

export type HelpInlineSegment =
  | { kind: 'text'; text: string }
  | { kind: 'term'; topicId: HelpTopicId; label: string };

const KNOWN_TOPICS = new Set<string>(ALL_HELP_TOPIC_IDS);

/**
 * Converte marcação `[[topicId|texto visível]]` em segmentos seguros (sem HTML livre).
 */
export function parseHelpInlineSegments(raw: string): HelpInlineSegment[] {
  const regex = /\[\[([a-z0-9_]+)\|([^\]]+)\]\]/gi;
  const out: HelpInlineSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      out.push({ kind: 'text', text: raw.slice(lastIndex, match.index) });
    }
    const candidate = match[1];
    const label = match[2];
    if (KNOWN_TOPICS.has(candidate)) {
      out.push({ kind: 'term', topicId: candidate as HelpTopicId, label });
    } else {
      out.push({ kind: 'text', text: label });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < raw.length) {
    out.push({ kind: 'text', text: raw.slice(lastIndex) });
  }
  return out;
}

function fmtPct(v: number): string {
  return `${Number.isInteger(v) ? v : v.toFixed(1).replace('.', ',')}%`;
}

/**
 * Fonte única dos textos das Caixas de Ajuda (estilo Victoria 3).
 * Cada fórmula, constante e exemplo reflete exatamente o código em execução e os números reais do usuário.
 */
export function getHelpTopic(topicId: HelpTopicId, live: HelpLiveData): HelpTopicContent {
  const s = live.emergencySummary;
  const f = live.emergencyFund;

  const essentialText =
    s.essentialMonthlyBrlCents > 0 ? formatBRL(s.essentialMonthlyBrlCents) : 'não informado';
  const targetText = s.targetBrlCents > 0 ? formatBRL(s.targetBrlCents) : 'sem meta ainda';
  const savedText = formatCurrency(f.currentAmountCents, s.symbol);
  const remainingText = formatCurrency(s.remainingNativeCents, s.symbol);
  const monthsLabel = `${s.targetMonths} ${s.targetMonths === 1 ? 'mês' : 'meses'}`;
  const monthlySaveCents = s.plannedMonthlyContributionBrlCents;

  const ov = live.overview;
  const pc = live.portfolioComparison;
  const minYield = live.stockDefaultMinYield ?? DEFAULT_BAZIN_YIELD_PERCENT;
  const weights = live.stockWeights ?? DEFAULT_STOCK_WEIGHTS;
  const weightSum = weights.margin + weights.yield + weights.levelCost + weights.concentration;

  switch (topicId) {
    // ================= RESERVA DE EMERGÊNCIA =================
    case 'reserva_emergencia':
      return {
        id: topicId,
        title: 'Reserva de Emergência',
        whatIs:
          'Um colchão de segurança em dinheiro de fácil resgate, mantido [[reserva_fora_estrategia|fora das porcentagens da estratégia]].',
        whatFor:
          'Cobrir imprevistos (saúde, perda de renda, reparos urgentes) sem precisar vender investimentos em baixa ou entrar em dívidas caras.',
        formula: 'meta = gastos_essenciais_mensais × meses  |  falta = max(0, meta − guardado)',
        example:
          s.essentialMonthlyBrlCents > 0
            ? `Com seus dados: ${essentialText} × ${s.targetMonths} = ${targetText} (guardado: ${savedText}, falta: ${remainingText}).`
            : 'Você ainda não informou seus [[reserva_gastos_essenciais|gastos essenciais]]. Por isso o app não mostra meta zerada.',
        origin: 'method',
        originLabel: HELP_ORIGIN_LABELS.method,
        sourceDetail: 'Referência da [[reserva_cvm|CVM]] combinada com a sua escolha de meses.',
        codeLocation: 'src/domain/emergencyFund.ts — computeEmergencyFundSummary()',
      };

    case 'reserva_meta':
      return {
        id: topicId,
        title: 'Meta da Reserva',
        whatIs:
          'O valor total ideal para sua reserva, baseado nos seus [[reserva_gastos_essenciais|gastos essenciais]] multiplicados pelos [[reserva_meses|meses da reserva]].',
        whatFor:
          'Mostrar exatamente quanto você precisa acumular. O salário NÃO entra na conta da meta — ela depende só do seu custo de vida essencial.',
        formula: 'meta_R$ = gastos_essenciais_mensais × meses',
        example:
          s.essentialMonthlyBrlCents > 0
            ? `Com seus dados: ${essentialText} × ${s.targetMonths} = ${targetText}.`
            : 'Cadastre despesas fixas ou digite o total mensal para calcular a meta.',
        origin: 'method',
        originLabel: HELP_ORIGIN_LABELS.method,
        sourceDetail: 'Baseada na orientação da [[reserva_cvm|CVM]] e nos seus gastos informados.',
        codeLocation: 'src/domain/emergencyFund.ts — computeEmergencyFundSummary()',
      };

    case 'reserva_guardado':
      return {
        id: topicId,
        title: 'Guardado na Reserva',
        whatIs:
          'O saldo atual que você já separou para emergências. É atualizado manualmente por você para não duplicar com as outras caixinhas.',
        whatFor:
          'Acompanhar o progresso até a [[reserva_meta|meta]] e quantos meses de gastos já estão cobertos.',
        formula: 'guardado_BRL = valor_atual (convertido pela última cotação se moeda estrangeira)',
        example:
          s.monthsCovered !== null
            ? `Com seus dados: ${savedText} cobrem cerca de ${String(s.monthsCovered).replace('.', ',')} mês(es) de gastos (${essentialText}/mês).`
            : `Saldo atual informado: ${savedText}.`,
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Valor informado por você (separado de contas e outras caixinhas do Início).',
        codeLocation: 'src/domain/emergencyFund.ts — computeEmergencyFundSummary()',
      };

    case 'reserva_falta':
      return {
        id: topicId,
        title: 'Quanto Falta',
        whatIs: 'A diferença entre a [[reserva_meta|meta]] e o valor já [[reserva_guardado|guardado]].',
        whatFor:
          'Usada diretamente no cálculo do [[reserva_prazo|prazo]] para completar a reserva.',
        formula: 'falta = max(0, meta − guardado)',
        example:
          s.essentialMonthlyBrlCents > 0
            ? `Com seus dados: ${targetText} − ${formatBRL(s.currentBrlCents)} = ${formatBRL(s.remainingBrlCents)}.`
            : 'Defina os gastos essenciais para calcular quanto falta.',
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Derivado automaticamente da sua meta e do saldo informado (nunca negativo).',
        codeLocation: 'src/domain/emergencyFund.ts — computeEmergencyFundSummary()',
      };

    case 'reserva_gastos_essenciais':
      return {
        id: topicId,
        title: 'Gastos Essenciais Mensais',
        whatIs:
          'A soma do que é indispensável para manter sua casa funcionando por mês (ex.: moradia, contas básicas, mercado, saúde).',
        whatFor:
          'Servir de base realista para a [[reserva_meta|meta]]. O app puxa suas [[reserva_fixas_extras|despesas fixas e extras]] sem duplicar — ou usa o total manual digitado.',
        formula:
          f.essentialExpenseSource === 'manual'
            ? 'essenciais = valor_manual_mensal'
            : 'essenciais = soma(fixas_ativas_marcadas) + soma(extras_essenciais)',
        example:
          s.essentialMonthlyBrlCents > 0
            ? f.essentialExpenseSource === 'manual'
              ? `Com seus dados (manual): ${essentialText}/mês.`
              : `Com seus dados: fixas ${formatBRL(s.essentialsBreakdown.fixedTotalCents)} + extras ${formatBRL(s.essentialsBreakdown.extraTotalCents)} = ${essentialText}/mês.`
            : 'Nenhum gasto essencial informado ainda.',
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Lançamentos → Fixas + extras adicionados na reserva (ou total manual).',
        codeLocation: 'src/domain/emergencyFund.ts — computeEssentialMonthlyBrlCents()',
      };

    case 'reserva_meses':
      return {
        id: topicId,
        title: 'Meses da Reserva',
        whatIs:
          'Por quantos meses seus [[reserva_gastos_essenciais|gastos essenciais]] ficam cobertos se a sua renda parar.',
        whatFor:
          'Definir o tamanho da [[reserva_meta|meta]] (3 meses é um primeiro patamar; 6 a 12 meses segue a [[reserva_cvm|estimativa da CVM]]).',
        formula: 'meta = gastos_essenciais_mensais × targetMonths (mínimo: 1)',
        example:
          s.essentialMonthlyBrlCents > 0
            ? `Você escolheu ${monthsLabel}: ${essentialText} × ${s.targetMonths} = ${targetText}.`
            : `Configuração atual: ${monthsLabel}.`,
        origin: 'method',
        originLabel: HELP_ORIGIN_LABELS.method,
        sourceDetail: 'Referência da [[reserva_cvm|CVM]] (6–12m; 3m inicial) com escolha livre sua.',
        codeLocation: 'src/domain/emergencyFund.ts — computeEmergencyFundSummary()',
      };

    case 'reserva_prazo':
      return {
        id: topicId,
        title: 'Prazo Estimado',
        whatIs:
          'Quantos meses faltam para atingir a [[reserva_meta|meta]] guardando todo mês o valor que você informou.',
        whatFor:
          'Ajudar você a planejar o esforço mensal sem depender de suposições sobre juros futuros.',
        formula: 'prazo_meses = Math.ceil(falta_R$ ÷ aporte_mensal_R$)',
        example:
          s.plannedMonthsToComplete === 0
            ? 'Sua meta já foi atingida (falta R$ 0,00)!'
            : monthlySaveCents > 0 && s.remainingBrlCents > 0
              ? `Com seus dados: ceil(${formatBRL(s.remainingBrlCents)} ÷ ${formatBRL(monthlySaveCents)}) = ${s.plannedMonthsToComplete} ${s.plannedMonthsToComplete === 1 ? 'mês' : 'meses'}.`
              : 'Informe um valor em "Quanto vou guardar por mês" para ver o prazo.',
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Calculado diretamente pelo aporte mensal digitado por você (arredonda para cima).',
        codeLocation: 'src/domain/emergencyFund.ts — computeEmergencyFundSummary()',
      };

    case 'reserva_rendimento':
      return {
        id: topicId,
        title: 'Rendimento Estimado',
        whatIs:
          'Uma estimativa aproximada de quanto o saldo [[reserva_guardado|guardado]] renderia por mês com a taxa configurada.',
        whatFor:
          'Dar noção do retorno esperado. Ele NÃO altera seu saldo automaticamente — o valor real é sempre atualizado por você.',
        formula:
          f.yieldMode === 'cdi'
            ? 'taxa_anual = (pct_CDI ÷ 100) × CDI_ref;  taxa_mensal = (1 + taxa_anual)^(1/12) − 1'
            : 'taxa_mensal = (1 + taxa_anual)^(1/12) − 1',
        example: `Com seus dados: ${formatPercent(s.effectiveAnnualYieldPercent)} a.a. sobre ${savedText} ≈ ${formatCurrency(s.estimatedMonthlyYieldNativeCents, s.symbol)}/mês.`,
        origin: 'app_choice',
        originLabel: HELP_ORIGIN_LABELS.app_choice,
        sourceDetail: 'Conversão composta mensal em cima da taxa CDI/anual informada em Avançado.',
        codeLocation: 'src/domain/emergencyFund.ts — computeEmergencyFundSummary()',
      };

    case 'reserva_sugestao_salario':
      return {
        id: topicId,
        title: 'Sugestão Opcional pelo Salário',
        whatIs:
          'Uma referência opcional de aporte calculada pela sua sobra mensal. NÃO entra no cálculo da [[reserva_meta|meta]].',
        whatFor:
          'Ajudar você a estimar um aporte confortável sem precisar fazer contas fora do app.',
        formula:
          'sobra = média(Salário s/ 13º e férias) + ajuste − essenciais;  sugestão = sobra × pct_escolhido',
        example:
          s.salaryBase.effectiveMonthlySalaryCents > 0
            ? `Com seus dados: salário base ${formatBRL(s.salaryBase.effectiveMonthlySalaryCents)} − essenciais ${essentialText} = sobra ${formatBRL(s.monthlySurplusBrlCents ?? 0)}; ${s.suggestedSurplusPercent}% = ${formatBRL(s.suggestedMonthlyContributionBrlCents ?? 0)}/mês.`
            : 'Cadastre receitas na categoria "Salário" para ativar esta sugestão opcional.',
        origin: 'app_choice',
        originLabel: HELP_ORIGIN_LABELS.app_choice,
        sourceDetail: 'Lançamentos da categoria Salário (13º e férias são separados automaticamente).',
        codeLocation: 'src/domain/emergencyFund.ts — computeSalaryBase()',
      };

    case 'reserva_fora_estrategia':
      return {
        id: topicId,
        title: 'Fora da Estratégia',
        whatIs:
          'A Reserva de Emergência é mantida completamente separada das 3 faixas (Conservador, Médio e Risco) e das outras caixinhas do Início.',
        whatFor:
          'Evitar distorcer o rebalanceamento dos seus investimentos e impedir soma em dobro do mesmo dinheiro.',
        formula: 'total_estratégia = soma(ativos_carteira)  [sem somar a Reserva de Emergência]',
        example:
          f.currentAmountCents > 0
            ? `Seu saldo de ${savedText} na reserva NÃO entra nas porcentagens da carteira.`
            : 'Qualquer valor guardado aqui fica isolado dos percentuais das 3 faixas.',
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Armazenada separadamente em settings.emergencyFund (IndexedDB).',
        codeLocation: 'src/db/actions.ts — saveEmergencyFund()',
      };

    case 'reserva_cvm':
      return {
        id: topicId,
        title: 'Referência da CVM',
        whatIs:
          'Orientação educacional da Comissão de Valores Mobiliários sobre o tamanho recomendado da reserva de emergência.',
        whatFor:
          'Ajudar você a escolher quantos [[reserva_meses|meses]] fazem sentido para sua realidade.',
        formula: 'CVM sugere de 6 a 12 meses de gastos essenciais; 3 meses é um primeiro patamar.',
        example: `${CVM_EMERGENCY_NOTE} Atualmente você configurou ${monthsLabel}.`,
        origin: 'method',
        originLabel: HELP_ORIGIN_LABELS.method,
        sourceDetail: 'Constante CVM_EMERGENCY_NOTE exibida também no painel Avançado.',
        codeLocation: 'src/domain/emergencyFund.ts — CVM_EMERGENCY_NOTE',
      };

    case 'reserva_fixas_extras':
      return {
        id: topicId,
        title: 'Despesas Fixas e Extras',
        whatIs:
          'As despesas fixas ativas já cadastradas em Lançamentos → Fixas (deduplicadas por ID) somadas aos gastos extras adicionados aqui.',
        whatFor:
          'Evitar digitar tudo de novo e garantir que mercado, farmácia ou outros essenciais variem sem poluir as fixas.',
        formula: 'total = soma(fixas_ativas_marcadas) + soma(extraEssentialItems)',
        example: `Hoje: ${s.essentialsBreakdown.fixedItems.filter((i) => i.included).length} fixa(s) (${formatBRL(s.essentialsBreakdown.fixedTotalCents)}) + ${s.essentialsBreakdown.extraItems.length} extra(s) (${formatBRL(s.essentialsBreakdown.extraTotalCents)}) = ${formatBRL(s.essentialsBreakdown.totalCents)}/mês.`,
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Tabelas locais recurringRules + extraEssentialItems da reserva.',
        codeLocation: 'src/domain/emergencyFund.ts — computeFixedAndExtraEssentials()',
      };

    // ================= INVESTIMENTOS / ESTRATÉGIA / SIMULADOR / AÇÕES =================
    case 'estrategia_faixas':
      return {
        id: topicId,
        title: 'Sua Estratégia em 3 Faixas',
        whatIs:
          'A divisão percentual desejada da sua carteira entre 3 faixas editáveis (nomes e descrições livres, sem modelos prontos).',
        whatFor:
          'Guiar a comparação [[estrategia_vs_real|Estratégia vs. Carteira Real]] e o [[simulador_aporte|Simulador de Aporte]].',
        formula: 'alvo_1 + alvo_2 + alvo_3 = 100%  (cada faixa entre 0% e 100%)',
        example: pc
          ? pc.isStrategyValid
            ? `Sua estratégia atual soma 100%: ${pc.rows.map((r) => `${r.name} ${fmtPct(r.targetPercent)}`).join(' • ')}.`
            : `Status atual: ${pc.validation.statusText}`
          : 'Preencha as 3 faixas somando exatamente 100% para habilitar comparações.',
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Definida 100% por você (sem porcentagens pré-definidas).',
        codeLocation: 'src/domain/investments.ts — validateStrategyTargets()',
      };

    case 'estrategia_alvo_zero':
      return {
        id: topicId,
        title: 'Faixa com Alvo 0% e Saldo',
        whatIs:
          'Situação em que você definiu 0% para uma faixa, mas ainda possui dinheiro alocado nela.',
        whatFor:
          'Explicar com transparência que novos aportes reduzem o percentual dessa faixa, mas sem vender ela nunca chega exatamente a 0%.',
        formula: 'novo_% = saldo_atual ÷ (total_atual + novos_aportes) > 0',
        example:
          pc && pc.zeroTargetWithBalance.length > 0
            ? `Hoje você tem saldo em faixa com alvo 0%: ${pc.zeroTargetWithBalance.map((r) => `${r.name} (${formatBRL(r.currentCents)})`).join(', ')}.`
            : 'Nenhuma faixa com alvo 0% possui saldo no momento.',
        origin: 'method',
        originLabel: HELP_ORIGIN_LABELS.method,
        sourceDetail: 'Propriedade matemática de diluição sem vendas.',
        codeLocation: 'src/domain/investments.ts — simulateContributionWithoutSelling()',
      };

    case 'estrategia_vs_real':
      return {
        id: topicId,
        title: 'Estratégia vs. Carteira Real',
        whatIs:
          'Comparativo em tempo real entre o percentual alvo de cada faixa e o saldo efetivo dos [[ativos_carteira_unico|ativos da carteira]].',
        whatFor:
          'Identificar quais faixas estão acima ou abaixo do alvo em R$ e em pontos percentuais (a linha branca marca o % alvo).',
        formula: 'meta_R$ = total_carteira × (alvo_% ÷ 100)  |  dif = atual_R$ − meta_R$',
        example: pc
          ? `Total considerado: ${formatBRL(pc.totalCents)} (${pc.isStrategyValid ? 'estratégia válida' : 'aguardando soma 100%'}).`
          : 'Atualiza automaticamente a cada mudança nos ativos ou percentuais.',
        origin: 'method',
        originLabel: HELP_ORIGIN_LABELS.method,
        sourceDetail: 'Cadastro único (db.investmentAssets) + estratégia salva.',
        codeLocation: 'src/domain/investments.ts — computePortfolioComparison()',
      };

    case 'simulador_aporte':
      return {
        id: topicId,
        title: 'Simulador de Aporte',
        whatIs:
          'Ferramenta que distribui seu próximo aporte pelos [[ativos_carteira_unico|ativos da carteira]] em 3 modos ([[simulador_automatico|Automático]], [[simulador_manual|Manual]] ou [[simulador_hibrido|Híbrido]]), além da aba [[assistente_acoes|Assistente de Ações]].',
        whatFor:
          'Aproximar a carteira da sua estratégia sem sugerir valores negativos (sem vender ativos).',
        formula: 'Automático: proporcional ao déficit  |  Manual: metas em R$  |  Híbrido: 3 fases',
        example: pc
          ? `Patrimônio atual: ${formatBRL(pc.totalCents)} (${live.portfolioAssetsCount ?? 0} ativo(s) na carteira).`
          : 'Escolha o valor do aporte e o modo desejado no topo do card.',
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Estratégia (3 faixas = 100%) + cadastro único de ativos.',
        codeLocation: 'src/domain/investments.ts — simulateContributionWithoutSelling()',
      };

    case 'simulador_automatico':
      return {
        id: topicId,
        title: 'Modo Automático',
        whatIs:
          'Distribui o aporte apenas nas faixas abaixo do alvo no novo patrimônio total.',
        whatFor:
          'Reequilibrar a carteira da forma mais direta possível, nunca sugerindo valores negativos.',
        formula: 'déficit_i = max(0, (novo_total × alvo_i / 100) − atual_i)',
        example:
          'Centavos residuais vão pelo maior resto fracionário. Avisa se o desvio pós-aporte passar de 0,25 p.p.',
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Algoritmo proporcional com tolerância de 0,25 p.p. do app.',
        codeLocation: 'src/domain/investments.ts — simulateContributionWithoutSelling()',
      };

    case 'simulador_manual':
      return {
        id: topicId,
        title: 'Modo Manual',
        whatIs:
          'Você define metas em R$ por faixa e a ordem de prioridade para preenchimento.',
        whatFor:
          'Permitir objetivos em valor fixo (ex.: completar R$ 10.000 em renda fixa antes de aportar em risco).',
        formula: 'preenche max(0, meta_R$_i − atual_i) na ordem; excedente segue % da estratégia',
        example:
          'Se nenhuma meta em R$ for preenchida, o aporte é distribuído automaticamente pelas porcentagens da estratégia.',
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Metas em R$ e ordem escolhidas por você.',
        codeLocation: 'src/domain/investments.ts — simulateManualContribution()',
      };

    case 'simulador_hibrido':
      return {
        id: topicId,
        title: 'Modo Híbrido (mês a mês)',
        whatIs:
          'Projeta mês a mês 3 fases: Equilibrando, Concentrando em uma faixa foco por X meses e Reequilibrando depois.',
        whatFor:
          'Dar previsibilidade quando você quer acelerar uma faixa até um limite (% ou R$) sem perder o controle da carteira.',
        formula: 'Equilibrando (≤ 0,5 p.p.) → Concentrando (1–24m até limite) → Reequilibrando',
        example:
          'A projeção tem teto de 36 meses e usa tolerância de 0,5 p.p. para considerar a carteira equilibrada.',
        origin: 'app_choice',
        originLabel: HELP_ORIGIN_LABELS.app_choice,
        sourceDetail: 'Regras escolhidas por você + tolerância 0,5 p.p. e teto 36m do app.',
        codeLocation: 'src/domain/investments.ts — simulateHybridProjection()',
      };

    case 'ativos_carteira_unico':
      return {
        id: topicId,
        title: 'Ativos da Carteira (Cadastro Único)',
        whatIs:
          'A única base de ativos do app — usada simultaneamente na carteira, simulador, assistente, níveis, gráficos e comparação.',
        whatFor:
          'Evitar divergência e duplicidade: alterou preço ou quantidade em um lugar, atualiza em todos.',
        formula: 'qtd e preço definidos ⇒ valor = Math.floor(qtd) × preço; qtd = 0 ⇒ Observando',
        example: `Hoje: ${live.portfolioAssetsCount ?? 0} ativo(s) na carteira e ${live.watchingAssetsCount ?? 0} em observação.`,
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Tabela local db.investmentAssets (IndexedDB).',
        codeLocation: 'src/domain/assetUnification.ts — getEffectiveAssetValueCents()',
      };

    case 'observando_ativos':
      return {
        id: topicId,
        title: 'Observando (Quantidade Zero)',
        whatIs:
          'Lista de ativos que você acompanha (preço, teto e dividendos), mas ainda não possui (quantidade = 0).',
        whatFor:
          'Acompanhar oportunidades sem distorcer o total da carteira nem os gráficos. No [[ranking_mes|ranking]], aparecem após os ativos elegíveis da carteira.',
        formula: 'valor_na_carteira = R$ 0,00 enquanto quantidade = 0',
        example: `Você está observando ${live.watchingAssetsCount ?? 0} ativo(s). Use "Mover p/ Carteira" quando comprar.`,
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Cadastro único (db.investmentAssets) filtrado por quantidade zero.',
        codeLocation: 'src/domain/assetUnification.ts — isAssetObserving()',
      };

    case 'assistente_acoes':
      return {
        id: topicId,
        title: 'Assistente de Ações',
        whatIs:
          'Área de apoio à decisão para acompanhar ações/FIIs usando [[bazin_teto|preço-teto]], [[nivel_dividendos|níveis]], [[graham_ref|Graham]] e [[ranking_mes|ranking do mês]].',
        whatFor:
          'Organizar os números antes de aportar. Não constitui recomendação de investimento.',
        formula: 'Busca [[brapi_busca|brapi.dev]] (opcional) ou 100% manual — sem inventar dados',
        example: `Bazin mínimo atual: ${fmtPct(minYield)} • Pesos: ${weights.margin}/${weights.yield}/${weights.levelCost}/${weights.concentration}.`,
        origin: 'app_choice',
        originLabel: HELP_ORIGIN_LABELS.app_choice,
        sourceDetail: 'Cadastro único (db.investmentAssets) + pesos salvos localmente.',
        codeLocation: 'src/domain/stocks.ts — evaluateStockItem() / rankStocksForMonth()',
      };

    case 'bazin_teto':
      return {
        id: topicId,
        title: 'Preço-Teto (Bazin)',
        whatIs:
          'O preço máximo de compra sugerido pelo método Décio Bazin com base na média dos dividendos anuais pagos por ação.',
        whatFor:
          'Evitar pagar caro demais por uma ação pagadora de dividendos. Um teto manual sobrepõe o Bazin.',
        formula: 'teto_bazin = média_dividendos_anuais(anos_preenchidos) ÷ (yield_mínimo / 100)',
        example: `Com yield mínimo atual de ${fmtPct(minYield)}, R$ 2,40/ano de média dá teto de ${formatBRL(Math.round(240 / (minYield / 100)))}.`,
        origin: 'method',
        originLabel: HELP_ORIGIN_LABELS.method,
        sourceDetail: 'Método Décio Bazin (padrão 6%). Menos de 5 anos só exibe aviso (sem inventar 0).',
        codeLocation: 'src/domain/stocks.ts — evaluateStockItem()',
      };

    case 'margem_teto':
      return {
        id: topicId,
        title: 'Margem até o Teto',
        whatIs:
          'A folga percentual entre o preço atual e o [[bazin_teto|preço-teto]].',
        whatFor:
          'Ações com preço acima do teto (margem negativa) são excluídas automaticamente do [[ranking_mes|ranking]] e nunca são sugeridas.',
        formula: 'margem (%) = ((teto − preço) ÷ teto) × 100',
        example:
          'Se o teto é R$ 40,00 e o preço é R$ 30,00, a margem é +25,0%. Se o preço for R$ 42,00, vai para "Fora do ranking".',
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Trava de segurança definida por você + preço da brapi.dev/manual.',
        codeLocation: 'src/domain/stocks.ts — evaluateStockItem() / rankStocksForMonth()',
      };

    case 'dividend_yield_12m':
      return {
        id: topicId,
        title: 'Dividend Yield (12m)',
        whatIs: 'Percentual de proventos em dinheiro (dividendos + JCP) dos últimos 12 meses sobre o preço atual.',
        whatFor: 'Medir o retorno em caixa da ação no preço de hoje e pontuar no [[ranking_mes|ranking]].',
        formula: 'yield (%) = (total_dividendos_12m ÷ preço_atual) × 100',
        example: 'Total 12m de R$ 2,50 com ação a R$ 25,00 = Dividend Yield de 10,0%.',
        origin: 'method',
        originLabel: HELP_ORIGIN_LABELS.method,
        sourceDetail: 'brapi.dev (eventos dos últimos 365 dias) ou digitado manualmente.',
        codeLocation: 'src/domain/stocks.ts — evaluateStockItem()',
      };

    case 'nivel_dividendos':
      return {
        id: topicId,
        title: 'Níveis de Dividendos',
        whatIs:
          'Número de ações necessário para que um pagamento médio compre N novas ações (efeito "bola de neve").',
        whatFor:
          'Estimar quantas ações faltam e quanto custa alcançar o próximo nível (padrão: nível atual + 1).',
        formula:
          'div_por_pag = total_12m ÷ pag_ano  |  ações_nível_N = Math.ceil((N × preço) ÷ div_por_pag − 1e-9)',
        example:
          'Se preço ou dividendo por pagamento forem 0, exibe "não calculável". Tolerância 1e-9 evita erros de arredondamento.',
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Regra de níveis de dividendos com dados da brapi.dev ou manuais.',
        codeLocation: 'src/domain/stocks.ts — computeSharesForLevel()',
      };

    case 'graham_ref':
      return {
        id: topicId,
        title: 'Preço Justo de Graham (2ª Ref.)',
        whatIs: 'Estimativa clássica de Benjamin Graham baseada em lucro (LPA) e patrimônio (VPA) por ação.',
        whatFor: 'Servir APENAS como segunda referência informativa — NÃO entra na nota do [[ranking_mes|ranking]].',
        formula: 'graham = √(22,5 × LPA × VPA)  [somente se LPA > 0 e VPA > 0]',
        example: 'LPA R$ 4,00 e VPA R$ 20,00 ⇒ √(22,5 × 4 × 20) = R$ 42,43. Caso contrário: "Não aplicável".',
        origin: 'method',
        originLabel: HELP_ORIGIN_LABELS.method,
        sourceDetail: 'Fórmula clássica (P/L 15 × P/VP 1,5 = 22,5).',
        codeLocation: 'src/domain/stocks.ts — computeGrahamFairPriceCents()',
      };

    case 'ranking_mes':
      return {
        id: topicId,
        title: 'Ranking do Mês',
        whatIs:
          'Ordenação das ações elegíveis (com cotação, com teto e abaixo do [[bazin_teto|preço-teto]]) combinando 4 critérios com pesos editáveis.',
        whatFor:
          'Sugerir a ordem de compra em ações inteiras (2 passadas: completa níveis primeiro, depois aloca sobra).',
        formula:
          'ordenar: Carteira > Observando → nota (min–max 0–100) → margem → ticker',
        example: `Pesos atuais: Margem ${fmtPct(weights.margin)} • Yield ${fmtPct(weights.yield)} • Custo nível ${fmtPct(weights.levelCost)} • Concentração ${fmtPct(weights.concentration)} (soma ${fmtPct(weightSum)}).`,
        origin: 'app_choice',
        originLabel: HELP_ORIGIN_LABELS.app_choice,
        sourceDetail: 'Empate = 100 pts; nível não calculável = 50 pts; soma de pesos 0 = média simples.',
        codeLocation: 'src/domain/stocks.ts — rankStocksForMonth()',
      };

    case 'brapi_busca':
      return {
        id: topicId,
        title: 'Busca na brapi.dev',
        whatIs:
          'Preenchimento automático do nome, preço e indicadores liberados pelo seu plano ao digitar o código da ação.',
        whatFor:
          'Economizar digitação sem inventar dados ausentes — campos não retornados permanecem vazios como Manual.',
        formula:
          '1º endpoint completo (módulos + dividendos); se HTTP 400/401/402/403 ⇒ fallback /api/quote/{ticker}',
        example: `Token local em Mais: ${live.hasBrapiToken ? 'configurado' : 'não configurado (tudo fica Manual)'}.`,
        origin: 'app_choice',
        originLabel: HELP_ORIGIN_LABELS.app_choice,
        sourceDetail:
          'Token salvo só neste aparelho; em backups sem senha fica de fora por padrão (só entra após confirmação explícita de risco).',
        codeLocation: 'src/services/brapiQuote.ts — fetchBrapiAssetProfile()',
      };

    case 'dividendos_recebidos':
      return {
        id: topicId,
        title: 'Dividendos Recebidos',
        whatIs: 'Histórico manual dos proventos (dividendos, JCP, rendimentos de FIIs) que caíram na sua conta.',
        whatFor: 'Acompanhar sua evolução mensal de renda passiva ao longo do tempo.',
        formula: 'total_mês = soma(dividendos cuja competência YYYY-MM = mês)',
        example: 'Agrupado automaticamente pela data de pagamento de cada registro.',
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Tabela local db.dividends (IndexedDB).',
        codeLocation: 'src/domain/investments.ts — computeMonthlyDividends()',
      };

    case 'moedas_viagem':
      return {
        id: topicId,
        title: 'Moedas e Meta de Viagem',
        whatIs: 'Registro de compras em moeda estrangeira (começando por EUR) com IOF, spread e meta de viagem.',
        whatFor:
          'Acompanhar preço médio real, valor atual em R$ e quanto juntar por mês. Fica fora da estratégia por padrão (opcional incluir).',
        formula: 'custo_total_R$ = qtd × cotação + IOF + spread  |  médio = custo_total ÷ qtd',
        example: live.eurSummary && live.eurSummary.totalForeignCents > 0
          ? `EUR atual: ${formatCurrency(live.eurSummary.totalForeignCents, '€')} • preço médio ${formatBRL(Math.round(live.eurSummary.averageRateMicros / 100))}.`
          : 'Cadastre compras em EUR (ou outra moeda) para ver preço médio e progresso da meta.',
        origin: 'method',
        originLabel: HELP_ORIGIN_LABELS.method,
        sourceDetail: 'Cotação via API gratuita sem chave (com fallback manual/offline).',
        codeLocation: 'src/domain/currencies.ts — computeCurrencySummary()',
      };

    case 'perfil_investidor':
      return {
        id: topicId,
        title: 'Questionário de Perfil',
        whatIs: '5 perguntas rápidas de reflexão pessoal (pontuação de 5 a 15 pontos).',
        whatFor: 'Ajudar você a pensar sobre prazo e tolerância a quedas. Nunca altera sua estratégia automaticamente.',
        formula: '5–7: Conservador  |  8–11: Moderado  |  12–15: Arrojado',
        example: 'As respostas e o último resultado entram no backup e podem ser limpos a qualquer momento.',
        origin: 'app_choice',
        originLabel: HELP_ORIGIN_LABELS.app_choice,
        sourceDetail: 'Questionário puramente orientativo (não é recomendação financeira).',
        codeLocation: 'src/domain/investments.ts — evaluateInvestorProfile()',
      };

    // ================= INÍCIO =================
    case 'inicio_proximo_mes':
      return {
        id: topicId,
        title: 'Previsão do Próximo Mês',
        whatIs: 'Resumo de quanto deve sobrar no próximo mês considerando receitas previstas, faturas, contas fixas e outros gastos.',
        whatFor: 'Antecipar aperto ou folga antes do mês começar (dívidas só entram como "se receber").',
        formula: 'sobra = receitas_previstas − (faturas + contas_fixas + outros_gastos_conta)',
        example: ov
          ? `Com seus dados: ${formatBRL(ov.expectedIncomeCents)} − ${formatBRL(ov.totalSpendingCents)} = ${formatBRL(ov.projectedLeftoverCents)}.`
          : 'Atualizado automaticamente com base em Lançamentos.',
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Lançamentos, faturas e despesas fixas do próximo mês.',
        codeLocation: 'src/domain/dashboard.ts — computeNextMonthOverview()',
      };

    case 'inicio_saldo_atual':
      return {
        id: topicId,
        title: 'Saldo Atual (Conta e Caixinhas)',
        whatIs: 'O único dado do "hoje" na tela inicial: quanto está disponível agora nas suas contas e caixinhas comuns.',
        whatFor: 'Dar noção do caixa real separado da previsão do próximo mês (sem somar a Reserva de Emergência).',
        formula: 'saldo_conta = soma(accounts type="checking")  |  caixinhas = soma(accounts type="box")',
        example: ov
          ? `Hoje: Conta ${formatBRL(ov.checkingBalanceCents)} • Caixinhas ${formatBRL(ov.boxesBalanceCents)}.`
          : 'Despesas marcadas como pagas descontam imediatamente do saldo.',
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Tabela local db.accounts (atualizada ao pagar ou receber).',
        codeLocation: 'src/domain/dashboard.ts — computeNextMonthOverview()',
      };

    case 'inicio_gastos_categoria':
      return {
        id: topicId,
        title: 'Gastos por Categoria',
        whatIs: 'Distribuição compacta dos gastos previstos no próximo mês por categoria.',
        whatFor: 'Mostrar rapidamente onde vai a maior parte do orçamento (toque no card para abrir Gráficos).',
        formula: '% = (gasto_categoria ÷ gasto_total_previsto) × 100',
        example: ov
          ? `Total previsto no próximo mês: ${formatBRL(ov.totalSpendingCents)} em ${ov.categorySpending.length} categoria(s).`
          : 'Fatura lançada só pelo total aparece como "Fatura não detalhada".',
        origin: 'app_choice',
        originLabel: HELP_ORIGIN_LABELS.app_choice,
        sourceDetail: 'Compras, fixas e faturas previstas (sem somar em dobro).',
        codeLocation: 'src/domain/dashboard.ts — computeNextMonthOverview()',
      };

    // ================= LANÇAMENTOS =================
    case 'cartoes_fatura':
      return {
        id: topicId,
        title: 'Cartões e Faturas',
        whatIs: 'Controle de faturas permitindo lançar compra por compra OU apenas o total da fatura.',
        whatFor: 'Evitar soma em dobro e ajustar automaticamente o pagamento no vencimento ou no 1º dia útil (com feriados nacionais BR).',
        formula: 'modo = "detailed" ⇒ soma(compras)  |  modo = "manual" ⇒ usa só o total digitado',
        example: 'Ao marcar como paga, o valor é descontado da conta escolhida.',
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Cartões, compras e faturas salvos localmente no IndexedDB.',
        codeLocation: 'src/domain/cards.ts — computeCardStatementSummary()',
      };

    case 'parcelamentos':
      return {
        id: topicId,
        title: 'Parcelamentos',
        whatIs: 'Compras parceladas são divididas automaticamente nos meses seguintes.',
        whatFor: 'Enxergar o peso das parcelas futuras no seu orçamento sem relançar todo mês.',
        formula: 'total_restante = soma(parcelas com competência ≥ mês_selecionado)',
        example: 'Centavos residuais da divisão entram corretamente sem perder R$ 0,01.',
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Lançamentos agrupados por installmentGroupId.',
        codeLocation: 'src/domain/cards.ts — generateCardPurchaseTransactions()',
      };

    case 'despesas_fixas':
      return {
        id: topicId,
        title: 'Despesas e Receitas Fixas',
        whatIs: 'Contas recorrentes que se repetem todo mês (conta, caixinha ou cartão).',
        whatFor: 'Permitir alterar o valor ou "pular este mês" sem apagar a regra dos próximos meses, além de alimentar a [[reserva_gastos_essenciais|Reserva de Emergência]].',
        formula: 'valor_mês = exceção_do_mês ?? valor_padrão  (se pulada ⇒ R$ 0,00)',
        example: 'Cada despesa fixa ativa é puxada automaticamente sem duplicar.',
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Tabela local db.recurringRules (exceções por YYYY-MM).',
        codeLocation: 'src/domain/recurring.ts — expandRecurringForMonth()',
      };

    // ================= GRÁFICOS =================
    case 'painel_graficos':
      return {
        id: topicId,
        title: 'Painel de Gráficos',
        whatIs: 'Painel personalizável (estilo BI simples) onde você adiciona, remove, duplica, move e redimensiona cards.',
        whatFor: 'Explorar gastos, receitas, ganhos × gastos, parcelas e investimentos — apenas combinações válidas são oferecidas.',
        formula: 'resultado_mês = receitas − despesas  (negativo destaca em vermelho)',
        example: 'O layout dos seus cards é salvo automaticamente e entra no backup.',
        origin: 'app_choice',
        originLabel: HELP_ORIGIN_LABELS.app_choice,
        sourceDetail: 'Dados locais (transactions, recurringRules, cards, investmentAssets).',
        codeLocation: 'src/domain/chartWidgets.ts — computeWidgetDataset()',
      };

    // ================= DÍVIDAS =================
    case 'dividas_a_receber':
      return {
        id: topicId,
        title: 'Dívidas a Receber',
        whatIs: 'Controle de quem te deve, com registro separado de como emprestou, como recebeu, parcelas e juros.',
        whatFor: 'Garantir que o valor SÓ entre no seu caixa quando você confirmar o recebimento. "Não vou receber" preserva histórico; "Excluir" oferece desfazer.',
        formula: 'restante = max(0, total_a_receber − soma(pagamentos_recebidos))',
        example:
          live.debtsOpenCents !== undefined
            ? `Hoje: ${formatBRL(live.debtsOpenCents)} em aberto (${live.debtsCount ?? 0} dívida(s) registrada(s)).`
            : 'Você pode desfazer uma exclusão por 8 segundos pela barra no rodapé.',
        origin: 'user_rule',
        originLabel: HELP_ORIGIN_LABELS.user_rule,
        sourceDetail: 'Tabela local db.debts + recebimentos vinculados em db.transactions.',
        codeLocation: 'src/domain/debts.ts — getDebtRemainingCents()',
      };

    case 'juros_simples_compostos':
      return {
        id: topicId,
        title: 'Juros Simples vs. Compostos',
        whatIs: 'Simulador comparando juros apenas sobre o principal (simples) e juros sobre juros (compostos).',
        whatFor: 'Entender a diferença real de prazo, taxa (mensal ou anual equivalente) e aportes mensais.',
        formula: 'Simples: P × (1 + i × n)  |  Composto: P × (1 + i)^n  (+ aportes mês a mês)',
        example: 'R$ 1.000,00 a 1% a.m. por 12 meses: simples = R$ 1.120,00; composto = R$ 1.126,83.',
        origin: 'method',
        originLabel: HELP_ORIGIN_LABELS.method,
        sourceDetail: 'Matemática financeira clássica (cálculo em centavos).',
        codeLocation: 'src/domain/debts.ts — calculateInterest()',
      };

    // ================= MAIS / BACKUP =================
    case 'backup_criptografia':
      return {
        id: topicId,
        title: 'Backup e Criptografia',
        whatIs: 'Exportação/importação de todos os dados em JSON (com ou sem senha) e planilhas CSV para Excel/Power BI.',
        whatFor: 'Seus dados ficam só neste aparelho (IndexedDB). O backup protege contra perda do celular ou limpeza do navegador.',
        formula: 'AES-256-GCM (tag 128b + cabeçalho AAD v2) + PBKDF2-SHA-256 (600.000 iterações)',
        example: 'Exige senha ≥ 12 caracteres (rejeita senhas óbvias). Token da brapi.dev só entra em backup COM senha.',
        origin: 'app_choice',
        originLabel: HELP_ORIGIN_LABELS.app_choice,
        sourceDetail: 'Web Crypto API nativa do navegador; backups v1 legados continuam abrindo.',
        codeLocation: 'src/domain/backupCrypto.ts — encryptBackupFile()',
      };
  }
}

export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface PopoverPlacement {
  left: number;
  top: number;
  maxHeight: number;
  side: 'right' | 'left' | 'bottom' | 'top';
}

function rectsOverlap(a: RectLike, b: RectLike): boolean {
  return !(
    a.right <= b.left ||
    a.left >= b.right ||
    a.bottom <= b.top ||
    a.top >= b.bottom
  );
}

/**
 * Posiciona a caixa de ajuda ao lado do termo (ou do card pai nos níveis 2 e 3) garantindo que:
 * 1) nunca sai da janela visível;
 * 2) nunca cobre o retângulo de origem (anchor).
 */
export function computePopoverPosition(
  anchor: RectLike,
  popoverSize: { width: number; height: number },
  viewport: { width: number; height: number },
  margin = 10,
  gap = 10,
): PopoverPlacement {
  const safeW = Math.min(popoverSize.width, Math.max(200, viewport.width - margin * 2));
  const safeMaxH = Math.max(160, viewport.height - margin * 2);
  const safeH = Math.min(popoverSize.height, safeMaxH);

  const clampX = (x: number) => Math.max(margin, Math.min(viewport.width - margin - safeW, x));
  const clampY = (y: number) => Math.max(margin, Math.min(viewport.height - margin - safeH, y));

  const candidates: { side: PopoverPlacement['side']; left: number; top: number }[] = [
    { side: 'right', left: anchor.right + gap, top: clampY(anchor.top - 8) },
    { side: 'left', left: anchor.left - gap - safeW, top: clampY(anchor.top - 8) },
    { side: 'bottom', left: clampX(anchor.left), top: anchor.bottom + gap },
    { side: 'top', left: clampX(anchor.left), top: anchor.top - gap - safeH },
  ];

  for (const c of candidates) {
    const insideX = c.left >= margin && c.left + safeW <= viewport.width - margin;
    const insideY = c.top >= margin && c.top + safeH <= viewport.height - margin;
    if (!insideX || !insideY) continue;
    const box: RectLike = {
      left: c.left,
      top: c.top,
      right: c.left + safeW,
      bottom: c.top + safeH,
      width: safeW,
      height: safeH,
    };
    if (!rectsOverlap(box, anchor)) {
      return { left: c.left, top: c.top, maxHeight: safeMaxH, side: c.side };
    }
  }

  // Fallback inteligente: escolhe o maior espaço disponível (abaixo ou acima) ajustando maxHeight
  const spaceBelow = viewport.height - margin - (anchor.bottom + gap);
  const spaceAbove = anchor.top - gap - margin;
  if (spaceBelow >= spaceAbove) {
    const maxHeight = Math.max(120, Math.min(safeMaxH, spaceBelow));
    return {
      left: clampX(anchor.left),
      top: anchor.bottom + gap,
      maxHeight,
      side: 'bottom',
    };
  }
  const maxHeight = Math.max(120, Math.min(safeMaxH, spaceAbove));
  return {
    left: clampX(anchor.left),
    top: Math.max(margin, anchor.top - gap - maxHeight),
    maxHeight,
    side: 'top',
  };
}
