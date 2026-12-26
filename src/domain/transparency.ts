import { CVM_EMERGENCY_NOTE } from './emergencyFund';
import { DEFAULT_BAZIN_YIELD_PERCENT, DEFAULT_STOCK_WEIGHTS } from './stocks';
import type { EmergencyEssentialSource, StockRankingWeights } from './types';

export type CalculationOrigin = 'method' | 'user_rule' | 'app_choice';

export type TransparencySectionKey = 'stocks' | 'ranking' | 'simulator' | 'emergency';

export interface CalculationEntry {
  id: string;
  section: TransparencySectionKey;
  title: string;
  parameter: string;
  formula: string;
  weightOrValue?: string;
  origin: CalculationOrigin;
  originDetail: string;
  dataSource: string;
  codeLocation: string;
}

export const ORIGIN_LABELS: Record<CalculationOrigin, string> = {
  method: 'Método clássico',
  user_rule: 'Regra sua',
  app_choice: 'Escolha do app',
};

export const SECTION_LABELS: Record<TransparencySectionKey, string> = {
  stocks: 'Ações & Valuation',
  ranking: 'Ranking & Compras',
  simulator: 'Carteira & Simulador',
  emergency: 'Reserva de Emergência',
};

export interface TransparencyLiveContext {
  defaultMinYieldPercent: number;
  weights: StockRankingWeights;
  targetMonths: number;
  essentialExpenseSource: EmergencyEssentialSource;
  suggestedSurplusPercent: number;
  hasBrapiToken: boolean;
}

function fmtPct(v: number): string {
  return `${Number.isInteger(v) ? v : v.toFixed(1).replace('.', ',')}%`;
}

function sourceLabel(src: EmergencyEssentialSource): string {
  if (src === 'manual') return 'Valor manual digitado';
  if (src === 'categories') return 'Categorias essenciais (modo legado)';
  return 'Despesas fixas ativas + extras essenciais';
}

/**
 * Gera o relatório fiel ao código real em execução, refletindo os parâmetros atuais do usuário.
 */
export function buildCalculationTransparencyReport(
  ctx: TransparencyLiveContext,
): CalculationEntry[] {
  const w = ctx.weights;
  const weightSum = w.margin + w.yield + w.levelCost + w.concentration;
  const defW = DEFAULT_STOCK_WEIGHTS;

  return [
    // ================= AÇÕES & VALUATION =================
    {
      id: 'bazin_ceiling',
      section: 'stocks',
      title: 'Preço-teto (Bazin) e teto manual',
      parameter: `Yield mínimo padrão: ${fmtPct(DEFAULT_BAZIN_YIELD_PERCENT)}`,
      weightOrValue: `Atual: ${fmtPct(ctx.defaultMinYieldPercent)}`,
      formula: 'teto_bazin = média_dividendos_anuais(anos_preenchidos) ÷ (yield_mínimo / 100)',
      origin: 'method',
      originDetail:
        'Método Décio Bazin com teto manual opcional definido por você (quando informado, sobrepõe o Bazin). Se houver menos de 5 anos preenchidos, exibe aviso sem preencher anos vazios com zero.',
      dataSource: 'brapi.dev (cashDividends) ou Manual',
      codeLocation: 'src/domain/stocks.ts — evaluateStockItem()',
    },
    {
      id: 'ceiling_margin_lock',
      section: 'stocks',
      title: 'Margem até o teto e trava acima do teto',
      parameter: 'Bloqueio automático de compra',
      formula: 'margem (%) = ((teto − preço) ÷ teto) × 100; se preço > teto ⇒ Fora do ranking',
      origin: 'user_rule',
      originDetail:
        'Regra sua: ações acima do preço-teto, sem cotação ou sem preço-teto vão para "Fora do ranking" e nunca são sugeridas para compra.',
      dataSource: 'brapi.dev ou Manual',
      codeLocation: 'src/domain/stocks.ts — evaluateStockItem() / rankStocksForMonth()',
    },
    {
      id: 'dividend_yield_ttm',
      section: 'stocks',
      title: 'Dividend Yield (12 meses)',
      parameter: 'Provento acumulado nos últimos 12 meses',
      formula: 'yield (%) = (total_dividendos_12m ÷ preço_atual) × 100',
      origin: 'method',
      originDetail: 'Definição padrão de Dividend Yield (proventos em dinheiro dos últimos 12m sobre o preço atual).',
      dataSource: 'brapi.dev (eventos dos últimos 365 dias) ou Manual',
      codeLocation: 'src/domain/stocks.ts — evaluateStockItem()',
    },
    {
      id: 'level_n',
      section: 'stocks',
      title: 'Dividendo por pagamento e Nível N',
      parameter: 'Nível-alvo padrão: atual + 1',
      formula:
        'div_por_pag = total_12m ÷ pagamentos_ano; ações_nível_N = Math.ceil((N × preço) ÷ div_por_pag − 1e-9)',
      origin: 'user_rule',
      originDetail:
        'Regra de níveis de dividendos (quantas ações são necessárias para o pagamento médio comprar N novas ações). Usa tolerância 1e-9 contra imprecisão de ponto flutuante; se preço ≤ 0 ou div_por_pag ≤ 0, retorna "não calculável".',
      dataSource: 'brapi.dev ou Manual',
      codeLocation: 'src/domain/stocks.ts — computeSharesForLevel() / computeCurrentLevel()',
    },
    {
      id: 'graham_ref',
      section: 'stocks',
      title: 'Preço justo de Graham (2ª referência)',
      parameter: 'Fator 22,5 (P/L 15 × P/VP 1,5)',
      formula: 'graham = √(22,5 × LPA × VPA) — somente se LPA > 0 e VPA > 0',
      origin: 'method',
      originDetail:
        'Método Benjamin Graham exibido apenas como segunda referência informativa. Não entra na pontuação do ranking; quando LPA ou VPA ≤ 0 ou ausentes, mostra "Não aplicável".',
      dataSource: 'brapi.dev (defaultKeyStatistics) ou Manual',
      codeLocation: 'src/domain/stocks.ts — computeGrahamFairPriceCents()',
    },
    {
      id: 'pvp_auto',
      section: 'stocks',
      title: 'P/VP automático',
      parameter: 'Preço sobre Valor Patrimonial por Ação',
      formula: 'P/VP informado pela API/usuário; se ausente e VPA > 0 ⇒ preço ÷ VPA',
      origin: 'method',
      originDetail: 'Relação clássica de mercado; prioriza o valor explícito retornado/digitado.',
      dataSource: 'brapi.dev (defaultKeyStatistics) ou Manual',
      codeLocation: 'src/domain/stocks.ts — evaluateStockItem()',
    },
    {
      id: 'brapi_lookup',
      section: 'stocks',
      title: 'Busca na brapi.dev (2 camadas, sem inventar dados)',
      parameter: `Token local em Mais: ${ctx.hasBrapiToken ? 'configurado' : 'não configurado'}`,
      formula:
        '1º ?fundamental=true&dividends=true&modules=defaultKeyStatistics,financialData; em HTTP 400/401/402/403 ⇒ fallback /api/quote/{ticker}',
      origin: 'app_choice',
      originDetail:
        'Escolha do app: adapta-se ao que o seu plano da brapi.dev libera. Campos não retornados ficam vazios em modo Manual — nenhum ano de dividendo ou indicador é inventado.',
      dataSource: 'API brapi.dev (token salvo apenas localmente; fora de backups sem senha)',
      codeLocation: 'src/services/brapiQuote.ts — fetchBrapiAssetProfile()',
    },

    // ================= RANKING & COMPRAS =================
    {
      id: 'portfolio_priority',
      section: 'ranking',
      title: 'Prioridade Carteira × Observando',
      parameter: 'Carteira (qtd > 0) sempre à frente de Observando (qtd = 0)',
      formula: 'ordenar por: em_carteira (1 > 0) → pontuação → margem → ticker',
      origin: 'user_rule',
      originDetail:
        'Regra sua: entre as ações elegíveis (dentro do teto e com cotação/teto), ativos que você já possui na carteira sempre aparecem antes dos observados — mesmo que um observado tenha pontuação maior.',
      dataSource: 'Cadastro único (db.investmentAssets)',
      codeLocation: 'src/domain/stocks.ts — rankStocksForMonth()',
    },
    {
      id: 'weighted_score',
      section: 'ranking',
      title: 'Pontuação ponderada e normalização min–max',
      parameter: `Padrão do app: ${defW.margin}/${defW.yield}/${defW.levelCost}/${defW.concentration}`,
      weightOrValue: `Atuais: Margem ${fmtPct(w.margin)} • Yield ${fmtPct(w.yield)} • Custo nível ${fmtPct(w.levelCost)} • Concentração ${fmtPct(w.concentration)} (soma ${fmtPct(weightSum)})`,
      formula:
        'nota = (n_margem × w_m + n_yield × w_y + n_custo × w_l + n_conc × w_c) ÷ soma_pesos',
      origin: 'app_choice',
      originDetail:
        'Pesos editáveis por você com normalização min–max (0–100) entre os elegíveis escolhida pelo app. Margem e Yield: maior é melhor; Custo do nível e Peso na carteira: menor é melhor. Empate = 100; nível não calculável = 50; soma de pesos 0 = média simples.',
      dataSource: 'Cadastro único + pesos salvos em settings.stockAssistant',
      codeLocation: 'src/domain/stocks.ts — rankStocksForMonth()',
    },
    {
      id: 'purchase_plan',
      section: 'ranking',
      title: 'Sugestão de compras com o aporte (2 passadas)',
      parameter: 'Ações inteiras apenas (sem fracionar)',
      formula:
        'Passada 1: #1→#N tenta completar o próximo nível; Passada 2: aloca a sobra na melhor ranqueada que couber',
      origin: 'app_choice',
      originDetail:
        'Escolha do app usando Math.floor(saldo ÷ preço) respeitando a prioridade Carteira → Observando e excluindo sempre ações acima do teto.',
      dataSource: 'Aporte informado + ranking do mês',
      codeLocation: 'src/domain/stocks.ts — rankStocksForMonth()',
    },

    // ================= CARTEIRA & SIMULADOR =================
    {
      id: 'unified_asset_value',
      section: 'simulator',
      title: 'Cadastro único e valor efetivo do ativo',
      parameter: 'Fonte única para carteira, simulador, assistente, gráficos e comparação',
      formula:
        'se qtd e preço definidos ⇒ valor = Math.floor(qtd) × preço; qtd = 0 ⇒ Observando (valor = 0)',
      origin: 'user_rule',
      originDetail:
        'Regra sua: ativos em Observando (quantidade zero) ficam fora do total das faixas e dos gráficos da carteira; alterar em um lugar reflete automaticamente em todos os demais.',
      dataSource: 'IndexedDB (db.investmentAssets)',
      codeLocation: 'src/domain/assetUnification.ts — getEffectiveAssetValueCents()',
    },
    {
      id: 'sim_automatic',
      section: 'simulator',
      title: 'Simulador Automático (sem vendas)',
      parameter: 'Tolerância de alinhamento: 0,25 p.p.',
      formula:
        'déficit_i = max(0, (novo_total × alvo_i / 100) − atual_i); aporte_i proporcional a déficit_i',
      origin: 'user_rule',
      originDetail:
        'Regra sua (nunca sugere valores negativos/vendas). Centavos residuais distribuídos pelo maior resto fracionário. Avisa se alguma faixa com alvo 0% possui saldo ou se o desvio pós-aporte passar de 0,25 p.p.',
      dataSource: 'Estratégia (3 faixas = 100%) + ativos da carteira',
      codeLocation: 'src/domain/investments.ts — simulateContributionWithoutSelling()',
    },
    {
      id: 'sim_manual',
      section: 'simulator',
      title: 'Simulador Manual (metas em R$ + prioridade)',
      parameter: 'Ordem definida por você',
      formula:
        'preenche max(0, meta_R$_i − atual_i) na ordem; excedente distribuído pelos % da estratégia',
      origin: 'user_rule',
      originDetail:
        'Regra sua: cada faixa recebe até atingir sua meta em R$ na ordem de prioridade. Se não houver nenhuma meta em R$ definida, o aporte segue as porcentagens da estratégia.',
      dataSource: 'Metas em R$, prioridade e ativos da carteira',
      codeLocation: 'src/domain/investments.ts — simulateManualContribution()',
    },
    {
      id: 'sim_hybrid',
      section: 'simulator',
      title: 'Simulador Híbrido (projeção mês a mês)',
      parameter: 'Tolerância de equilíbrio: 0,5 p.p. • Teto: 36 meses',
      formula:
        'Fase 1: Equilibrando → Fase 2: Concentrando (1–24 meses até limite % ou R$) → Fase 3: Reequilibrando',
      origin: 'app_choice',
      originDetail:
        'Combina as regras escolhidas por você (faixa foco, meses e limite) com tolerância de 0,5 p.p. para considerar a carteira equilibrada e teto de projeção de 36 meses.',
      dataSource: 'Configuração do simulador + ativos da carteira',
      codeLocation: 'src/domain/investments.ts — simulateHybridProjection()',
    },

    // ================= RESERVA DE EMERGÊNCIA =================
    {
      id: 'emergency_goal',
      section: 'emergency',
      title: 'Meta da Reserva de Emergência (sem salário)',
      parameter: `Meses configurados: ${ctx.targetMonths} meses`,
      weightOrValue: `Base atual: ${sourceLabel(ctx.essentialExpenseSource)}`,
      formula: `meta_R$ = gastos_essenciais_mensais × ${ctx.targetMonths}`,
      origin: 'method',
      originDetail: `O salário NÃO entra no cálculo da meta. ${CVM_EMERGENCY_NOTE} Sem gastos essenciais cadastrados, o app pede para informar antes de mostrar a meta (evitando meta zerada).`,
      dataSource: 'Despesas fixas ativas + extras ou total manual',
      codeLocation: 'src/domain/emergencyFund.ts — computeEmergencyFundSummary()',
    },
    {
      id: 'emergency_deadline',
      section: 'emergency',
      title: 'Prazo pelo aporte planejado',
      parameter: 'Campo "Quanto vou guardar por mês"',
      formula: 'prazo_meses = Math.ceil(falta_R$ ÷ aporte_mensal_R$)',
      origin: 'user_rule',
      originDetail:
        'Cálculo direto em cima do valor que você escolhe guardar por mês. Se a reserva já cobrir a meta, exibe "Meta atingida!".',
      dataSource: 'Valor planejado salvo na reserva',
      codeLocation: 'src/domain/emergencyFund.ts — computeEmergencyFundSummary()',
    },
    {
      id: 'emergency_advanced',
      section: 'emergency',
      title: 'Sugestão opcional pelo salário e rendimento estimado (Avançado)',
      parameter: `Sugestão atual: ${fmtPct(ctx.suggestedSurplusPercent)} da sobra mensal`,
      formula:
        'sobra = média(Salário s/ 13º e férias) + ajuste − essenciais; taxa_mensal = (1 + taxa_anual)^(1/12) − 1',
      origin: 'app_choice',
      originDetail:
        'Estimativa opcional exibida apenas em Avançado (ou botão "Usar sugestão pelo salário"). O rendimento é informativo; o valor guardado é sempre atualizado manualmente e fica fora da estratégia.',
      dataSource: 'Lançamentos (categoria Salário) + taxa CDI/anual informada',
      codeLocation: 'src/domain/emergencyFund.ts — computeSalaryBase() / computeEmergencyFundSummary()',
    },
  ];
}
