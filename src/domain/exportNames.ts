import { APP_VERSION } from './version';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Formata data e hora locais no padrão AAAA-MM-DD_HHhMM.
 * Ex.: 2026-12-25_17h55
 */
export function formatLocalDateTimeStamp(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  return `${y}-${m}-${d}_${hh}h${mm}`;
}

/**
 * Converte versão semântica (ex.: "1.2.0") para formato curto "v1.2".
 */
export function toMajorMinorVersion(version: string = APP_VERSION): string {
  const parts = version.replace(/^v/i, '').split('.');
  const major = parts[0] || '1';
  const minor = parts[1] || '0';
  return `v${major}.${minor}`;
}

export function slugifyFilenamePart(raw: string): string {
  const slug = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'padrao';
}

/** Backup: financas-backup_AAAA-MM-DD_HHhMM_vX.Y.json */
export function buildBackupFilename(
  version: string = APP_VERSION,
  date: Date = new Date(),
): string {
  return `financas-backup_${formatLocalDateTimeStamp(date)}_${toMajorMinorVersion(version)}.json`;
}

/** Análise CSV: financas-dados_AAAA-MM-DD_HHhMM.csv ou financas-dados_<secao>_AAAA-MM-DD_HHhMM.csv */
export function buildCsvFilename(date: Date = new Date(), section?: string): string {
  const stamp = formatLocalDateTimeStamp(date);
  if (section) {
    return `financas-dados_${slugifyFilenamePart(section)}_${stamp}.csv`;
  }
  return `financas-dados_${stamp}.csv`;
}

/** Tema: financas-tema_nome-do-tema.json */
export function buildThemeFilename(themeName: string): string {
  return `financas-tema_${slugifyFilenamePart(themeName)}.json`;
}
