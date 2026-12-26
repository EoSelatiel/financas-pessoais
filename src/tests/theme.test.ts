import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyTheme, resetThemeToDefault } from '../db/actions';
import { FinancasDB } from '../db/database';
import { loadFictionalDemoData } from '../db/sampleData';
import {
  checkThemeContrast,
  computeContrastRatio,
  DEFAULT_THEME,
  themeToCssVariables,
  validateThemeInput,
} from '../domain/theme';

describe('temas importáveis — validação, segurança e contraste', () => {
  it('valida o tema padrão e gera variáveis CSS sem erros nem avisos graves', () => {
    const res = validateThemeInput(JSON.stringify(DEFAULT_THEME));
    expect(res.ok).toBe(true);
    expect(res.errors).toHaveLength(0);
    expect(res.warnings).toHaveLength(0);
    const vars = themeToCssVariables(DEFAULT_THEME);
    expect(vars['--bg']).toBe('#0E0E10');
    expect(vars['--gradient-signature']).toContain('linear-gradient');
  });

  it('recusa HTML, código, CSS livre, links externos e cores inválidas', () => {
    const withHtml = { ...DEFAULT_THEME, name: '<script>alert(1)</script>' };
    expect(validateThemeInput(withHtml).ok).toBe(false);

    const withLink = { ...DEFAULT_THEME, description: 'Veja https://evil.example' };
    expect(validateThemeInput(withLink).ok).toBe(false);

    const withCss = { ...DEFAULT_THEME, name: 'Tema url(x)' };
    expect(validateThemeInput(withCss).ok).toBe(false);

    const withFreeGradient = { ...DEFAULT_THEME, author: 'linear-gradient(red, blue)' };
    expect(validateThemeInput(withFreeGradient).ok).toBe(false);

    const withSemicolon = { ...DEFAULT_THEME, description: 'cor: red; color: blue' };
    expect(validateThemeInput(withSemicolon).ok).toBe(false);

    const withBadColor = {
      ...DEFAULT_THEME,
      colors: { ...DEFAULT_THEME.colors, bg: 'red' },
    };
    expect(validateThemeInput(withBadColor).ok).toBe(false);

    const withBadFont = { ...DEFAULT_THEME, font: 'comic-sans-externa' };
    expect(validateThemeInput(withBadFont).ok).toBe(false);

    const withNoVisibleCards = {
      ...DEFAULT_THEME,
      homeCards: DEFAULT_THEME.homeCards.map((c) => ({ ...c, visible: false })),
    };
    expect(validateThemeInput(withNoVisibleCards).ok).toBe(false);
  });

  it('avisa quando o contraste WCAG fica abaixo do legível', () => {
    expect(computeContrastRatio('#FFFFFF', '#000000')).toBe(21);
    const lowContrastTheme = {
      ...DEFAULT_THEME,
      colors: {
        ...DEFAULT_THEME.colors,
        bg: '#101010',
        surface: '#121212',
        text: '#1E1E1E', // ilegível sobre fundo escuro
      },
    };
    const warnings = checkThemeContrast(lowContrastTheme);
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings.some((w) => w.label.includes('Texto principal'))).toBe(true);
  });

  it('aplica e restaura tema no Dexie sem alterar nem apagar dados financeiros', async () => {
    const testDb = new FinancasDB(`theme_db_${Math.random().toString(36).slice(2)}`);
    await testDb.open();
    await loadFictionalDemoData(testDb);

    const beforeAcc = await testDb.accounts.toArray();
    const beforeTxs = await testDb.transactions.toArray();
    const beforeDebts = await testDb.debts.toArray();
    const beforeAssets = await testDb.investmentAssets.toArray();

    const customTheme = {
      ...DEFAULT_THEME,
      name: 'Noite Esmeralda',
      font: 'inter' as const,
      colors: { ...DEFAULT_THEME.colors, bg: '#09110F' },
    };

    await applyTheme(customTheme, testDb);
    const afterSettings = await testDb.settings.get('app');
    expect(afterSettings?.theme?.name).toBe('Noite Esmeralda');

    // Dados financeiros 100% intactos
    expect(await testDb.accounts.toArray()).toEqual(beforeAcc);
    expect(await testDb.transactions.toArray()).toEqual(beforeTxs);
    expect(await testDb.debts.toArray()).toEqual(beforeDebts);
    expect(await testDb.investmentAssets.toArray()).toEqual(beforeAssets);

    await resetThemeToDefault(testDb);
    const resetSettings = await testDb.settings.get('app');
    expect(resetSettings?.theme?.name).toBe(DEFAULT_THEME.name);
    expect(await testDb.accounts.toArray()).toEqual(beforeAcc);
  });

  beforeEach(() => {
    // noop
  });
});
