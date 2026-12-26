# Changelog

Todas as mudanças relevantes do app **Finanças Pessoais** são registradas neste arquivo.

## [2.0.0] - 2026-12-25

### Adicionado
- **Caixas de Ajuda contextuais (estilo Victoria 3) em todo o app:**
  - Componente único reutilizável (`HelpProvider`, `HelpTerm` e `HelpCardButton`) cobrindo **39 tópicos** em arquivo único (`src/domain/helpContent.ts`) fiel aos cálculos reais do código e com exemplos usando seus números ao vivo.
  - No **PC**: termos sublinhados abrem após `0,3 s` com barra de progresso (`1,5 s` padrão), travam com borda destacada (`Travada`), suportam até **3 níveis** lado a lado sem sobreposição, atalhos de teclado (`Enter`/`Esc`) e clique fora.
  - No **celular**: botão `?` (`44×44 px`) no canto superior direito de cada card abrindo painel inferior com navegação interna e botão **Voltar**.
  - Preferência em **Mais → Caixas de ajuda** para ligar/desligar ou ajustar o tempo de travamento (`0,5` a `5,0 s`), incluída no backup.
  - Substitui o botão **Como calculamos** anterior.
- **Backup criptografado v2 (com auditoria de segurança) e CSVs para Excel/Power BI:**
  - Opção de proteger o JSON com senha usando **AES-256-GCM** (tag 128 bits, cabeçalho autenticado como **AAD** no `formatVersion: 2`), **PBKDF2-SHA-256 (600.000 iterações)**, `salt` e `IV` aleatórios via `crypto.getRandomValues`.
  - Validação rigorosa de algoritmo, limites de iterações (`100.000–2.000.000`) e tamanhos ao importar, mantendo abertura retrocompatível de backups criptografados **`v1` legados**.
  - **Medidor de força da senha** (fraca/média/forte), mínimo de 12 caracteres, rejeição de senhas óbvias e sugestões de frases-senha.
  - Exportação de **5 CSVs separados** (UTF-8 com BOM, `;`, vírgula decimal) prontos para Excel e Power BI.
  - Removida a criação automática de cópia duplicada ao importar JSON; nomes padronizados com data/hora locais (`financas-backup_AAAA-MM-DD_HHhMM_v2.0.json`).
- **Investimentos integrados, Simulador redesenhado e Assistente de Ações:**
  - **Cadastro único de ativos** (`db.investmentAssets`) compartilhado entre carteira, simulador, assistente, níveis, gráficos e comparação.
  - Migração automática de dados legados com **revisão explícita de possíveis duplicados** antes de unir (`Unir em um só` ou `Manter separados`).
  - Separação clara entre **Carteira** (integrada ao card **Simulador de Aporte**) e **Observando** (card principal próprio para quantidade zero, com botão **Mover p/ Carteira**).
  - **Simulador de Aporte** compacto com modos **Automático**, **Manual** (metas em `R$` + prioridade) e **Híbrido** (projeção mês a mês em 3 fases).
  - **Assistente de Ações** com preço-teto **Bazin** (ou manual), aviso `< 5 anos`, ajuste de desdobramento, nível `N` exato (`"não calculável"` sem dividendo), **Graham** como 2ª referência, ranking com pesos editáveis (priorizando ativos elegíveis da **Carteira** sobre **Observando**; acima do teto nunca sugerida) e sugestão de compras inteiras com sobra.
  - **Nova ação** com busca automática na **`brapi.dev`** (token salvo só localmente e excluído de backups sem senha), fallback automático de plano, indicação **`Automático` / `Manual`** por campo e garantia de não inventar dados ausentes.
  - Pop-up **Comparar ações** (tela inteira no celular) com 3 gráficos e tabela ordenável (nulos sempre ao final) e filtro `Todos | Carteira | Observando`.
- **Reserva de Emergência simplificada:**
  - Topo em destaque com **META**, **GUARDADO**, **FALTA**, barra de progresso e fórmula em 1 linha (`gastos essenciais × meses`; salário **não** entra na meta).
  - Sem gastos cadastrados, pede para cadastrar fixas ou essenciais em vez de exibir meta `R$ 0,00`.
  - Campo direto **Quanto vou guardar por mês (R$)** com prazo imediato e seção **Avançado** recolhida por padrão (nota CVM, meses cobertos, rendimento estimado e sugestão opcional pelo salário sem 13º/férias).
- **Dívidas aprimoradas:**
  - Botão **Excluir** separado de **Não vou receber**, com confirmação, aviso do efeito por conta, escolha de **desfazer** ou **manter** pagamentos no histórico e barra **Desfazer** por 8 segundos.
  - Edição completa preservando pagamentos já recebidos, juros e parcelas (`sem juros`, `valor final`, `% total/mensal`, `simples/compostos`) e registro separado de **como emprestei** e **como recebi** (inclusive por pagamento parcial).
- **Perfil de investidor colorido e completo no backup:**
  - Cores por perfil, barra segmentada de pontuação, destaque nas respostas marcadas, inclusão de respostas/resultado no backup e botão **Limpar questionário**.
- **Temas importáveis (`Mais → Aparência`):**
  - Personalização completa via JSON (cores, gráficos, degradês, arredondamento, espaçamento, 5 fontes offline via `@fontsource` e ordem/visibilidade dos cards do Início) com prévia, validação de segurança e análise de contraste WCAG 2.1. Documentado em `TEMA.md`.
- **Painel de Gráficos personalizável (estilo BI simples):**
  - Aba própria na barra lateral e inferior (`Início`, `Lançamentos`, `Gráficos`, `Investimentos`, `Dívidas`, `Mais`), com cards adicionáveis/duplicáveis/reorganizáveis/redimensionáveis e tabela **Ganhos × Gastos × Diferença**.
- **Tela de Boas-Vindas e Despesas Fixas:**
  - Primeiro acesso com **Começar do zero** (app vazio) ou **Importar backup (JSON)** com resumo prévio.
  - Opção **"É fixa (repete todo mês)"** no **Novo lançamento** (conta/caixinha ou cartão) e aba `Fixas` com alteração mensal ou "pular este mês".
- **PWA com aviso de atualização:**
  - `registerType: 'prompt'` com banner **Atualizar agora / Depois** e verificação manual em **Mais**.

### Alterado
- Migração automática de dados e backups antigos (`v1 → v2`) preservando todos os registros financeiros.
- Versão atualizada para **`2.0.0`** em `package.json`, `package-lock.json` e `src/domain/version.ts`.

## [1.0.0] - 2026-12-25

### Adicionado
- Primeira versão do app minimalista de finanças pessoais em `R$`, offline-first (React + TypeScript + Vite + Dexie + `vite-plugin-pwa`).
- Telas: Início (foco no próximo mês + saldos atuais), Lançamentos (histórico, cartões/faturas sem soma em dobro, feriados nacionais brasileiros e parcelamentos), Investimentos (estratégia editável em 3 faixas sem presets, simulador sem venda, dividendos, moedas/viagem com EUR e questionário orientativo), Dívidas (quem me deve + calculadora de juros simples/compostos) e Mais (contas, caixinhas, cartões, backup JSON/CSV com cópia de segurança e lembrete mensal).
