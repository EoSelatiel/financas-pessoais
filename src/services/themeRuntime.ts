import { DEFAULT_THEME, themeToCssVariables } from '../domain/theme';
import type { AppTheme } from '../domain/types';

export function applyThemeToDocument(theme: AppTheme | null | undefined): void {
  if (typeof document === 'undefined') return;
  const active = theme ?? DEFAULT_THEME;
  const vars = themeToCssVariables(active);
  const rootStyle = document.documentElement.style;
  for (const [key, value] of Object.entries(vars)) {
    rootStyle.setProperty(key, value);
  }
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', active.colors.bg);
  }
}
