# Guia de Temas — Finanças Pessoais (v1.2.0)

Você pode personalizar todo o visual do app usando um arquivo **`.json`** importado em **Mais → Aparência (Temas JSON)**.

- Temas **nunca alteram nem apagam seus dados financeiros** (ficam isolados em `settings.theme`).
- Você sempre vê uma **prévia visual** (com verificação de contraste) **antes** de aplicar.
- Use **Exportar tema atual** para baixar o visual que está usando e editar a partir dele.
- Use **Restaurar padrão** para voltar ao tema escuro original a qualquer momento.

---

## Regras de Segurança (Validação Automática)

Por segurança, o app **recusa automaticamente** arquivos de tema que contenham:

- HTML ou tags (`<`, `>`, `&lt;`, `&gt;`);
- Links externos (`http://`, `https://`, `//`, `ftp://`, `mailto:`);
- Esquemas de código ou dados (`javascript:`, `vbscript:`, `data:`);
- CSS livre (`url(...)`, `var(...)`, `calc(...)`, `expression(...)`, `linear-gradient(...)`, `@import`, `{`, `}`, `;`, `/*`, `*/`);
- Chaves desconhecidas ou fora do esquema;
- Cores fora do formato estrito **`#RRGGBB`** (ex.: `#18181B`);
- Arquivos maiores que **64 KB**.

## Verificação de Contraste (WCAG 2.1)

Antes de aplicar, o app calcula a razão de contraste real dos textos principais e secundários sobre fundo, cards e sobre cada cor do degradê principal. Se algum par ficar difícil de ler (`< 4.5:1` para texto principal / `< 3.0:1` para secundários e status), um **aviso detalhado** é exibido na prévia.

---

## Referência de Cada Campo

| Campo | Tipo | Descrição / Limites |
|---|---|---|
| `type` | string | Obrigatório: `"financas-pessoais-theme"` |
| `schemaVersion` | number | Obrigatório: `1` |
| `name` | string | Nome do tema (1 a 60 caracteres) |
| `description` | string? | Descrição opcional (até 180 caracteres) |
| `author` | string? | Autor opcional (até 60 caracteres) |
| `colors.bg` | HEX | Fundo principal da aplicação |
| `colors.bgElevated` | HEX | Fundo de campos de formulário e áreas internas |
| `colors.surface` | HEX | Fundo dos cards principais |
| `colors.surface2` | HEX | Fundo de itens de lista e cards secundários |
| `colors.surfaceHover` | HEX | Cor ao passar o mouse / toque em cards |
| `colors.border` | HEX | Cor das bordas suaves |
| `colors.text` | HEX | Texto principal |
| `colors.textSecondary` | HEX | Texto secundário / rótulos |
| `colors.textMuted` | HEX | Texto discreto / legendas |
| `colors.textOnGradient` | HEX | Texto exibido sobre o card e botão com degradê |
| `colors.positive` | HEX | Valores positivos / receitas / confirmações |
| `colors.warning` | HEX | Alertas e lembretes |
| `colors.danger` | HEX | Erros, atrasos e ações destrutivas |
| `colors.accentYellow` | HEX | Destaque amarelo |
| `colors.accentGreen` | HEX | Destaque verde |
| `colors.accentLilac` | HEX | Destaque lilás |
| `colors.accentPink` | HEX | Destaque rosa |
| `colors.accentBlue` | HEX | Destaque azul |
| `chartColors.categories` | HEX[5] | 5 cores para barras de gastos por categoria e gráficos |
| `chartColors.buckets` | object | Cores `{ conservative, moderate, risk }` da carteira |
| `chartColors.dividends` | HEX | Cor das barras mensais de dividendos |
| `gradients.signature` | object | `{ angle: 0..360, stops: [HEX, HEX, HEX?] }` — card principal e botões |
| `gradients.progress` | object | `{ angle: 0..360, stops: [HEX, HEX, HEX?] }` — barras de progresso |
| `gradients.ambientGlow` | object | `{ enabled: boolean, topLeftColor: HEX, topRightColor: HEX, opacity: 0..0.3 }` |
| `radius` | object | Arredondamento em px: `sm` (`0..24`), `md` (`0..32`), `lg` (`0..40`), `xl` (`0..44`) |
| `spacing` | object | Espaçamento em px: `pageGap` (`8..32`), `cardPadding` (`10..32`), `gridGap` (`6..28`), `itemGap` (`4..20`) |
| `font` | string | Uma das fontes **offline** embutidas no app (tabela abaixo) |
| `homeCards` | array | Ordem e visibilidade dos 4 blocos de **Início** (mín. 1 visível) |

### Fontes Offline Disponíveis (`font`)

Todas estão incluídas diretamente no pacote do app (funcionam 100% sem internet):

- `"system"` — Fonte nativa do aparelho
- `"inter"` — Inter (geométrica limpa)
- `"plus-jakarta"` — Plus Jakarta Sans (moderna e arredondada)
- `"dm-sans"` — DM Sans (minimalista e equilibrada)
- `"ibm-plex-mono"` — IBM Plex Mono (técnica / tabular)

### IDs de Cards da Tela Inicial (`homeCards`)

Todos os 4 devem aparecer exatamente uma vez, na ordem desejada:

- `"hero"` — Previsão de sobra e saldos atuais (Conta e Caixinhas)
- `"metrics"` — Indicadores do próximo mês (Receitas, Faturas, Contas fixas, Valores a receber)
- `"shortcuts"` — Atalhos rápidos
- `"categories"` — Gráfico compacto de gastos do próximo mês por categoria (abre **Gráficos** ao tocar)

---

## Exemplo Completo (pronto para importar)

Salve o conteúdo abaixo como `financas-tema_noite-esmeralda.json` e importe em **Mais → Aparência**:

```json
{
  "type": "financas-pessoais-theme",
  "schemaVersion": 1,
  "name": "Noite Esmeralda",
  "description": "Visual escuro esverdeado com alto contraste e fonte Inter.",
  "author": "Finanças Pessoais",
  "colors": {
    "bg": "#09110F",
    "bgElevated": "#0E1916",
    "surface": "#12211D",
    "surface2": "#182B26",
    "surfaceHover": "#1F3630",
    "border": "#26423A",
    "text": "#ECFDF5",
    "textSecondary": "#A7C7BE",
    "textMuted": "#7CA398",
    "textOnGradient": "#0B1714",
    "positive": "#6EE7B7",
    "warning": "#FDE68A",
    "danger": "#FCA5A5",
    "accentYellow": "#E9F5BE",
    "accentGreen": "#99F6E4",
    "accentLilac": "#C7D2FE",
    "accentPink": "#FBCFE8",
    "accentBlue": "#BAE6FD"
  },
  "chartColors": {
    "categories": ["#99F6E4", "#E9F5BE", "#C7D2FE", "#BAE6FD", "#FBCFE8"],
    "buckets": {
      "conservative": "#99F6E4",
      "moderate": "#E9F5BE",
      "risk": "#C7D2FE"
    },
    "dividends": "#6EE7B7"
  },
  "gradients": {
    "signature": {
      "angle": 135,
      "stops": ["#E9F5BE", "#99F6E4", "#C7D2FE"]
    },
    "progress": {
      "angle": 90,
      "stops": ["#99F6E4", "#C7D2FE"]
    },
    "ambientGlow": {
      "enabled": true,
      "topLeftColor": "#6EE7B7",
      "topRightColor": "#C7D2FE",
      "opacity": 0.08
    }
  },
  "radius": {
    "sm": 10,
    "md": 16,
    "lg": 22,
    "xl": 26
  },
  "spacing": {
    "pageGap": 18,
    "cardPadding": 18,
    "gridGap": 12,
    "itemGap": 8
  },
  "font": "inter",
  "homeCards": [
    { "id": "hero", "visible": true },
    { "id": "metrics", "visible": true },
    { "id": "categories", "visible": true },
    { "id": "shortcuts", "visible": true }
  ]
}
```
