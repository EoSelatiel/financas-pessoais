import type {
  AppTheme,
  HomeCardConfig,
  HomeCardId,
  ThemeFontId,
} from './types';

export const THEME_TYPE_ID = 'financas-pessoais-theme';
export const THEME_SCHEMA_VERSION = 1;
export const THEME_MAX_BYTES = 65_536;

export interface ThemeFontOption {
  id: ThemeFontId;
  label: string;
  description: string;
  cssStack: string;
}

export const THEME_FONT_OPTIONS: ThemeFontOption[] = [
  {
    id: 'system',
    label: 'Padrão do sistema',
    description: 'Usa a fonte nativa do aparelho (mais leve).',
    cssStack: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Roboto, sans-serif",
  },
  {
    id: 'inter',
    label: 'Inter',
    description: 'Geométrica limpa, excelente leitura em números.',
    cssStack: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
  {
    id: 'plus-jakarta',
    label: 'Plus Jakarta Sans',
    description: 'Moderna e levemente arredondada.',
    cssStack: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
  {
    id: 'dm-sans',
    label: 'DM Sans',
    description: 'Minimalista e equilibrada.',
    cssStack: "'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
  {
    id: 'ibm-plex-mono',
    label: 'IBM Plex Mono',
    description: 'Monoespaçada técnica, valores perfeitamente alinhados.',
    cssStack: "'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
  },
];

export const HOME_CARD_OPTIONS: { id: HomeCardId; label: string }[] = [
  { id: 'hero', label: 'Previsão de sobra e saldos atuais' },
  { id: 'metrics', label: 'Indicadores do próximo mês' },
  { id: 'shortcuts', label: 'Atalhos rápidos' },
  { id: 'categories', label: 'Gráfico compacto de gastos' },
];

export const DEFAULT_HOME_CARDS: HomeCardConfig[] = [
  { id: 'hero', visible: true },
  { id: 'metrics', visible: true },
  { id: 'shortcuts', visible: true },
  { id: 'categories', visible: true },
];

export const DEFAULT_THEME: AppTheme = {
  type: THEME_TYPE_ID,
  schemaVersion: THEME_SCHEMA_VERSION,
  name: 'Padrão (Escuro Minimalista)',
  description: 'Fundo escuro com degradê amarelo, verde menta e lilás.',
  author: 'Finanças Pessoais',
  colors: {
    bg: '#0E0E10',
    bgElevated: '#141417',
    surface: '#18181B',
    surface2: '#202024',
    surfaceHover: '#26262B',
    border: '#2B2B30',
    text: '#F4F4F6',
    textSecondary: '#A1A1AA',
    textMuted: '#71717A',
    textOnGradient: '#121215',
    positive: '#86EFAC',
    warning: '#FDE68A',
    danger: '#FCA5A5',
    accentYellow: '#F3F0B5',
    accentGreen: '#D5EBC8',
    accentLilac: '#D9CEF5',
    accentPink: '#F4D6E8',
    accentBlue: '#CFE3F6',
  },
  chartColors: {
    categories: ['#F4D6E8', '#D5EBC8', '#F3F0B5', '#D9CEF5', '#CFE3F6'],
    buckets: {
      conservative: '#D5EBC8',
      moderate: '#F3F0B5',
      risk: '#D9CEF5',
    },
    dividends: '#D5EBC8',
  },
  gradients: {
    signature: {
      angle: 135,
      stops: ['#F3F0B5', '#D5EBC8', '#D9CEF5'],
    },
    progress: {
      angle: 90,
      stops: ['#F3F0B5', '#D5EBC8', '#D9CEF5'],
    },
    ambientGlow: {
      enabled: true,
      topLeftColor: '#F3F0B5',
      topRightColor: '#D9CEF5',
      opacity: 0.08,
    },
  },
  radius: {
    sm: 12,
    md: 18,
    lg: 24,
    xl: 28,
  },
  spacing: {
    pageGap: 18,
    cardPadding: 18,
    gridGap: 12,
    itemGap: 8,
  },
  font: 'system',
  homeCards: DEFAULT_HOME_CARDS.map((c) => ({ ...c })),
};

export interface ContrastWarning {
  label: string;
  foreground: string;
  background: string;
  ratio: number;
  minRatio: number;
}

export interface ThemeValidationResult {
  ok: boolean;
  errors: string[];
  warnings: ContrastWarning[];
  theme?: AppTheme;
}

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const FORBIDDEN_PATTERNS: { re: RegExp; reason: string }[] = [
  { re: /<|>/, reason: 'contém caracteres HTML (< ou >)' },
  { re: /&lt;|&gt;/i, reason: 'contém entidades HTML' },
  { re: /https?:\/\/|ftp:\/\/|mailto:|\/\//i, reason: 'contém links externos' },
  { re: /javascript:|vbscript:|data:/i, reason: 'contém esquema de código/dados não permitido' },
  { re: /url\s*\(|var\s*\(|calc\s*\(|expression\s*\(|gradient\s*\(/i, reason: 'contém expressão CSS livre' },
  { re: /@import|@font-face|@media/i, reason: 'contém regra CSS não permitida' },
  { re: /[;{}]|\/\*|\*\//, reason: 'contém pontuação de código ou CSS livre' },
];

const ALLOWED_FONT_IDS = new Set<string>(THEME_FONT_OPTIONS.map((f) => f.id));
const ALLOWED_HOME_CARD_IDS = new Set<string>(HOME_CARD_OPTIONS.map((c) => c.id));

const ROOT_KEYS = new Set([
  'type',
  'schemaVersion',
  'name',
  'description',
  'author',
  'colors',
  'chartColors',
  'gradients',
  'radius',
  'spacing',
  'font',
  'homeCards',
]);

const COLOR_KEYS: (keyof AppTheme['colors'])[] = [
  'bg',
  'bgElevated',
  'surface',
  'surface2',
  'surfaceHover',
  'border',
  'text',
  'textSecondary',
  'textMuted',
  'textOnGradient',
  'positive',
  'warning',
  'danger',
  'accentYellow',
  'accentGreen',
  'accentLilac',
  'accentPink',
  'accentBlue',
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkUnknownKeys(
  obj: Record<string, unknown>,
  allowed: Set<string>,
  path: string,
  errors: string[],
) {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      errors.push(`Campo desconhecido em "${path}": "${key}".`);
    }
  }
}

function scanUnsafeStrings(value: unknown, path: string, errors: string[]) {
  if (typeof value === 'string') {
    for (const rule of FORBIDDEN_PATTERNS) {
      if (rule.re.test(value)) {
        errors.push(`Valor recusado em "${path}": ${rule.reason}.`);
        return;
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => scanUnsafeStrings(item, `${path}[${i}]`, errors));
    return;
  }
  if (isPlainObject(value)) {
    for (const [k, v] of Object.entries(value)) {
      scanUnsafeStrings(k, `${path} (chave)`, errors);
      scanUnsafeStrings(v, path ? `${path}.${k}` : k, errors);
    }
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(HEX_COLOR_RE.test(hex) ? hex : '#000000');
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(3))})`;
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Calcula a razão de contraste WCAG 2.1 entre duas cores HEX (#RRGGBB).
 */
export function computeContrastRatio(fgHex: string, bgHex: string): number {
  if (!HEX_COLOR_RE.test(fgHex) || !HEX_COLOR_RE.test(bgHex)) return 1;
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

export function checkThemeContrast(theme: AppTheme): ContrastWarning[] {
  const pairs: { label: string; fg: string; bg: string; min: number }[] = [
    { label: 'Texto principal sobre fundo', fg: theme.colors.text, bg: theme.colors.bg, min: 4.5 },
    { label: 'Texto principal sobre card', fg: theme.colors.text, bg: theme.colors.surface, min: 4.5 },
    { label: 'Texto principal sobre card secundário', fg: theme.colors.text, bg: theme.colors.surface2, min: 4.5 },
    { label: 'Texto secundário sobre card', fg: theme.colors.textSecondary, bg: theme.colors.surface, min: 3.0 },
    { label: 'Cor positiva sobre card', fg: theme.colors.positive, bg: theme.colors.surface, min: 3.0 },
    { label: 'Cor de aviso sobre card', fg: theme.colors.warning, bg: theme.colors.surface, min: 3.0 },
    { label: 'Cor de perigo sobre card', fg: theme.colors.danger, bg: theme.colors.surface, min: 3.0 },
    ...theme.gradients.signature.stops.map((stop, idx) => ({
      label: `Texto do destaque sobre degradê (cor ${idx + 1})`,
      fg: theme.colors.textOnGradient,
      bg: stop,
      min: 4.5,
    })),
  ];

  const warnings: ContrastWarning[] = [];
  for (const p of pairs) {
    const ratio = computeContrastRatio(p.fg, p.bg);
    if (ratio < p.min) {
      warnings.push({
        label: p.label,
        foreground: p.fg,
        background: p.bg,
        ratio,
        minRatio: p.min,
      });
    }
  }
  return warnings;
}

function validateNumberRange(
  value: unknown,
  min: number,
  max: number,
  path: string,
  errors: string[],
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    errors.push(`"${path}" deve ser um número válido.`);
    return min;
  }
  if (value < min || value > max) {
    errors.push(`"${path}" deve ficar entre ${min} e ${max}.`);
  }
  return value;
}

function validateHex(value: unknown, path: string, errors: string[]): string {
  if (typeof value !== 'string' || !HEX_COLOR_RE.test(value)) {
    errors.push(`"${path}" deve ser uma cor HEX no formato #RRGGBB.`);
    return '#000000';
  }
  return value.toUpperCase();
}

function validateGradient(raw: unknown, path: string, errors: string[]) {
  if (!isPlainObject(raw)) {
    errors.push(`"${path}" deve ser um objeto com "angle" e "stops".`);
    return { angle: 135, stops: ['#F3F0B5', '#D9CEF5'] };
  }
  checkUnknownKeys(raw, new Set(['angle', 'stops']), path, errors);
  const angle = validateNumberRange(raw.angle, 0, 360, `${path}.angle`, errors);
  if (!Array.isArray(raw.stops) || raw.stops.length < 2 || raw.stops.length > 3) {
    errors.push(`"${path}.stops" deve ter 2 ou 3 cores HEX.`);
    return { angle, stops: ['#F3F0B5', '#D9CEF5'] };
  }
  const stops = raw.stops.map((s, idx) => validateHex(s, `${path}.stops[${idx}]`, errors));
  return { angle, stops };
}

/**
 * Valida rigorosamente um arquivo de tema JSON.
 * Recusa HTML, código, CSS livre, links externos, chaves desconhecidas e valores fora da faixa.
 */
export function validateThemeInput(rawInput: string | unknown): ThemeValidationResult {
  const errors: string[] = [];
  let parsed: unknown = rawInput;

  if (typeof rawInput === 'string') {
    if (new Blob([rawInput]).size > THEME_MAX_BYTES) {
      return {
        ok: false,
        errors: ['O arquivo de tema excede o limite de segurança de 64 KB.'],
        warnings: [],
      };
    }
    try {
      parsed = JSON.parse(rawInput);
    } catch {
      return {
        ok: false,
        errors: ['O arquivo não é um JSON válido.'],
        warnings: [],
      };
    }
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      errors: ['O tema deve ser um objeto JSON.'],
      warnings: [],
    };
  }

  // Varredura global anti-XSS / anti-CSS livre / anti-links externos
  scanUnsafeStrings(parsed, 'tema', errors);
  checkUnknownKeys(parsed, ROOT_KEYS, 'tema', errors);

  if (parsed.type !== THEME_TYPE_ID) {
    errors.push(`Campo "type" deve ser "${THEME_TYPE_ID}".`);
  }
  if (parsed.schemaVersion !== THEME_SCHEMA_VERSION) {
    errors.push(`Campo "schemaVersion" deve ser ${THEME_SCHEMA_VERSION}.`);
  }
  if (typeof parsed.name !== 'string' || !parsed.name.trim() || parsed.name.length > 60) {
    errors.push('Campo "name" é obrigatório (até 60 caracteres).');
  }
  if (parsed.description !== undefined && (typeof parsed.description !== 'string' || parsed.description.length > 180)) {
    errors.push('Campo "description" deve ter no máximo 180 caracteres.');
  }
  if (parsed.author !== undefined && (typeof parsed.author !== 'string' || parsed.author.length > 60)) {
    errors.push('Campo "author" deve ter no máximo 60 caracteres.');
  }

  // Cores
  const colorsObj = parsed.colors;
  const validatedColors: Record<string, string> = {};
  if (!isPlainObject(colorsObj)) {
    errors.push('Seção "colors" é obrigatória.');
  } else {
    checkUnknownKeys(colorsObj, new Set(COLOR_KEYS), 'colors', errors);
    for (const key of COLOR_KEYS) {
      validatedColors[key] = validateHex(colorsObj[key], `colors.${key}`, errors);
    }
  }

  // Cores de gráficos
  const chartsObj = parsed.chartColors;
  let categoriesColors: string[] = [...DEFAULT_THEME.chartColors.categories];
  let bucketColors = { ...DEFAULT_THEME.chartColors.buckets };
  let dividendsColor = DEFAULT_THEME.chartColors.dividends;

  if (!isPlainObject(chartsObj)) {
    errors.push('Seção "chartColors" é obrigatória.');
  } else {
    checkUnknownKeys(chartsObj, new Set(['categories', 'buckets', 'dividends']), 'chartColors', errors);
    if (!Array.isArray(chartsObj.categories) || chartsObj.categories.length !== 5) {
      errors.push('"chartColors.categories" deve conter exatamente 5 cores HEX.');
    } else {
      categoriesColors = chartsObj.categories.map((c, idx) =>
        validateHex(c, `chartColors.categories[${idx}]`, errors),
      );
    }
    if (!isPlainObject(chartsObj.buckets)) {
      errors.push('"chartColors.buckets" é obrigatório.');
    } else {
      checkUnknownKeys(
        chartsObj.buckets,
        new Set(['conservative', 'moderate', 'risk']),
        'chartColors.buckets',
        errors,
      );
      bucketColors = {
        conservative: validateHex(chartsObj.buckets.conservative, 'chartColors.buckets.conservative', errors),
        moderate: validateHex(chartsObj.buckets.moderate, 'chartColors.buckets.moderate', errors),
        risk: validateHex(chartsObj.buckets.risk, 'chartColors.buckets.risk', errors),
      };
    }
    dividendsColor = validateHex(chartsObj.dividends, 'chartColors.dividends', errors);
  }

  // Degradês
  const gradObj = parsed.gradients;
  let signatureGrad = { ...DEFAULT_THEME.gradients.signature };
  let progressGrad = { ...DEFAULT_THEME.gradients.progress };
  let ambientGlow = { ...DEFAULT_THEME.gradients.ambientGlow };

  if (!isPlainObject(gradObj)) {
    errors.push('Seção "gradients" é obrigatória.');
  } else {
    checkUnknownKeys(gradObj, new Set(['signature', 'progress', 'ambientGlow']), 'gradients', errors);
    signatureGrad = validateGradient(gradObj.signature, 'gradients.signature', errors);
    progressGrad = validateGradient(gradObj.progress, 'gradients.progress', errors);

    if (!isPlainObject(gradObj.ambientGlow)) {
      errors.push('"gradients.ambientGlow" é obrigatório.');
    } else {
      checkUnknownKeys(
        gradObj.ambientGlow,
        new Set(['enabled', 'topLeftColor', 'topRightColor', 'opacity']),
        'gradients.ambientGlow',
        errors,
      );
      if (typeof gradObj.ambientGlow.enabled !== 'boolean') {
        errors.push('"gradients.ambientGlow.enabled" deve ser true ou false.');
      }
      ambientGlow = {
        enabled: Boolean(gradObj.ambientGlow.enabled),
        topLeftColor: validateHex(gradObj.ambientGlow.topLeftColor, 'gradients.ambientGlow.topLeftColor', errors),
        topRightColor: validateHex(gradObj.ambientGlow.topRightColor, 'gradients.ambientGlow.topRightColor', errors),
        opacity: validateNumberRange(gradObj.ambientGlow.opacity, 0, 0.3, 'gradients.ambientGlow.opacity', errors),
      };
    }
  }

  // Arredondamento
  const radiusObj = parsed.radius;
  const radius = { ...DEFAULT_THEME.radius };
  if (!isPlainObject(radiusObj)) {
    errors.push('Seção "radius" é obrigatória.');
  } else {
    checkUnknownKeys(radiusObj, new Set(['sm', 'md', 'lg', 'xl']), 'radius', errors);
    radius.sm = validateNumberRange(radiusObj.sm, 0, 24, 'radius.sm', errors);
    radius.md = validateNumberRange(radiusObj.md, 0, 32, 'radius.md', errors);
    radius.lg = validateNumberRange(radiusObj.lg, 0, 40, 'radius.lg', errors);
    radius.xl = validateNumberRange(radiusObj.xl, 0, 44, 'radius.xl', errors);
  }

  // Espaçamento
  const spacingObj = parsed.spacing;
  const spacing = { ...DEFAULT_THEME.spacing };
  if (!isPlainObject(spacingObj)) {
    errors.push('Seção "spacing" é obrigatória.');
  } else {
    checkUnknownKeys(spacingObj, new Set(['pageGap', 'cardPadding', 'gridGap', 'itemGap']), 'spacing', errors);
    spacing.pageGap = validateNumberRange(spacingObj.pageGap, 8, 32, 'spacing.pageGap', errors);
    spacing.cardPadding = validateNumberRange(spacingObj.cardPadding, 10, 32, 'spacing.cardPadding', errors);
    spacing.gridGap = validateNumberRange(spacingObj.gridGap, 6, 28, 'spacing.gridGap', errors);
    spacing.itemGap = validateNumberRange(spacingObj.itemGap, 4, 20, 'spacing.itemGap', errors);
  }

  // Fonte (lista fechada offline)
  if (typeof parsed.font !== 'string' || !ALLOWED_FONT_IDS.has(parsed.font)) {
    errors.push(
      `Campo "font" inválido. Opções permitidas (offline): ${THEME_FONT_OPTIONS.map((f) => f.id).join(', ')}.`,
    );
  }

  // Ordem e visibilidade dos cards da tela inicial
  const validatedHomeCards: HomeCardConfig[] = [];
  if (!Array.isArray(parsed.homeCards) || parsed.homeCards.length !== HOME_CARD_OPTIONS.length) {
    errors.push(
      `"homeCards" deve listar exatamente os ${HOME_CARD_OPTIONS.length} cards: ${HOME_CARD_OPTIONS.map((c) => c.id).join(', ')}.`,
    );
  } else {
    const seen = new Set<string>();
    for (let i = 0; i < parsed.homeCards.length; i++) {
      const item = parsed.homeCards[i];
      if (!isPlainObject(item)) {
        errors.push(`"homeCards[${i}]" deve ser um objeto { id, visible }.`);
        continue;
      }
      checkUnknownKeys(item, new Set(['id', 'visible']), `homeCards[${i}]`, errors);
      if (typeof item.id !== 'string' || !ALLOWED_HOME_CARD_IDS.has(item.id)) {
        errors.push(`"homeCards[${i}].id" inválido.`);
        continue;
      }
      if (seen.has(item.id)) {
        errors.push(`Card duplicado em "homeCards": "${item.id}".`);
        continue;
      }
      if (typeof item.visible !== 'boolean') {
        errors.push(`"homeCards[${i}].visible" deve ser true ou false.`);
        continue;
      }
      seen.add(item.id);
      validatedHomeCards.push({ id: item.id as HomeCardId, visible: item.visible });
    }
    if (validatedHomeCards.length === HOME_CARD_OPTIONS.length && !validatedHomeCards.some((c) => c.visible)) {
      errors.push('Pelo menos 1 card da tela inicial deve ficar visível.');
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors, warnings: [] };
  }

  const theme: AppTheme = {
    type: THEME_TYPE_ID,
    schemaVersion: THEME_SCHEMA_VERSION,
    name: (parsed.name as string).trim(),
    ...(parsed.description ? { description: (parsed.description as string).trim() } : {}),
    ...(parsed.author ? { author: (parsed.author as string).trim() } : {}),
    colors: validatedColors as unknown as AppTheme['colors'],
    chartColors: {
      categories: categoriesColors,
      buckets: bucketColors,
      dividends: dividendsColor,
    },
    gradients: {
      signature: signatureGrad,
      progress: progressGrad,
      ambientGlow,
    },
    radius,
    spacing,
    font: parsed.font as ThemeFontId,
    homeCards: validatedHomeCards,
  };

  const warnings = checkThemeContrast(theme);
  return { ok: true, errors: [], warnings, theme };
}

function buildLinearGradientCss(angle: number, stops: string[]): string {
  const safeStops = stops.length === 2 ? `${stops[0]} 0%, ${stops[1]} 100%` : `${stops[0]} 0%, ${stops[1]} 52%, ${stops[2]} 100%`;
  return `linear-gradient(${angle}deg, ${safeStops})`;
}

export function getFontCssStack(fontId: ThemeFontId): string {
  return (
    THEME_FONT_OPTIONS.find((f) => f.id === fontId)?.cssStack ??
    THEME_FONT_OPTIONS[0].cssStack
  );
}

/**
 * Converte um tema validado em variáveis CSS seguras (aplicáveis no `:root` ou na prévia isolada).
 */
export function themeToCssVariables(theme: AppTheme): Record<string, string> {
  const { colors, gradients, radius, spacing } = theme;
  const softStops = gradients.signature.stops.map((s) => hexToRgba(s, 0.14));

  return {
    '--bg': colors.bg,
    '--bg-elevated': colors.bgElevated,
    '--surface': colors.surface,
    '--surface-2': colors.surface2,
    '--surface-hover': colors.surfaceHover,
    '--border': colors.border,
    '--border-strong': hexToRgba(colors.text, 0.16),
    '--text': colors.text,
    '--text-secondary': colors.textSecondary,
    '--text-muted': colors.textMuted,
    '--text-on-gradient': colors.textOnGradient,
    '--positive': colors.positive,
    '--warning': colors.warning,
    '--danger': colors.danger,
    '--accent-yellow': colors.accentYellow,
    '--accent-green': colors.accentGreen,
    '--accent-lilac': colors.accentLilac,
    '--accent-pink': colors.accentPink,
    '--accent-blue': colors.accentBlue,
    '--gradient-signature': buildLinearGradientCss(gradients.signature.angle, gradients.signature.stops),
    '--gradient-progress': buildLinearGradientCss(gradients.progress.angle, gradients.progress.stops),
    '--gradient-soft': buildLinearGradientCss(gradients.signature.angle, softStops),
    '--ambient-glow-1': gradients.ambientGlow.enabled
      ? hexToRgba(gradients.ambientGlow.topLeftColor, gradients.ambientGlow.opacity)
      : 'transparent',
    '--ambient-glow-2': gradients.ambientGlow.enabled
      ? hexToRgba(gradients.ambientGlow.topRightColor, gradients.ambientGlow.opacity)
      : 'transparent',
    '--radius-sm': `${radius.sm}px`,
    '--radius-md': `${radius.md}px`,
    '--radius-lg': `${radius.lg}px`,
    '--radius-xl': `${radius.xl}px`,
    '--space-page': `${spacing.pageGap}px`,
    '--space-card': `${spacing.cardPadding}px`,
    '--space-grid': `${spacing.gridGap}px`,
    '--space-item': `${spacing.itemGap}px`,
    '--font-sans': getFontCssStack(theme.font),
  };
}
