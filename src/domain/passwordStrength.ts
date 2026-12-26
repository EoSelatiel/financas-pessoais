export const BACKUP_PASSWORD_MIN_LENGTH = 12;

export type PasswordStrengthLevel = 'weak' | 'medium' | 'strong';

export interface PasswordEvaluation {
  level: PasswordStrengthLevel;
  label: 'Fraca' | 'Média' | 'Forte';
  scorePercent: number;
  accepted: boolean;
  rejectionReason: string | null;
  isObvious: boolean;
  meetsMinLength: boolean;
  length: number;
  tips: string[];
}

const OBVIOUS_BASE_WORDS = new Set([
  'senha',
  'minhasenha',
  'senhaforte',
  'password',
  'mypassword',
  'passphrase',
  'financas',
  'financaspessoais',
  'backup',
  'meubackup',
  'admin',
  'administrador',
  'usuario',
  'teste',
  'testando',
  'qwerty',
  'qwertyuiop',
  'asdfgh',
  'asdfghjkl',
  'zxcvbn',
  'iloveyou',
  'teamo',
  'brasil',
  'mudar',
  'acesso',
  'padrao',
  'default',
  'letmein',
  'welcome',
  'bemvindo',
]);

const SEQUENCES = [
  '01234567890123456789',
  '98765432109876543210',
  'abcdefghijklmnopqrstuvwxyz',
  'zyxwvutsrqponmlkjihgfedcba',
  'qwertyuiopasdfghjklzxcvbnm',
  'mnbvcxzlkjhgfdsapoiuytrewq',
];

const PASSPHRASE_WORDS = [
  'abril', 'acervo', 'agulha', 'alegria', 'amarelo', 'amora', 'ancora', 'areia',
  'arvores', 'aurora', 'bambu', 'barco', 'biscoito', 'bossa', 'brisa', 'caderno',
  'cafezal', 'caminho', 'caneca', 'canela', 'castelo', 'cereja', 'chuva', 'cidade',
  'colina', 'cometa', 'concha', 'cordao', 'coruja', 'cravo', 'duna', 'espelho',
  'estrela', 'farol', 'janela', 'jardim', 'lagoa', 'lanterna', 'laranja', 'limao',
  'livro', 'lua', 'madeira', 'manha', 'mare', 'melodia', 'mesa', 'montanha',
  'nuvem', 'oceano', 'oliva', 'onda', 'orvalho', 'paineira', 'palmeira', 'papel',
  'pedra', 'ponte', 'porto', 'praca', 'praia', 'quasar', 'raiz', 'riacho',
  'rocha', 'sabiá', 'salmao', 'semente', 'serra', 'sino', 'solstice', 'sombra',
  'tarde', 'teclado', 'terra', 'tigela', 'trilha', 'tulipa', 'vale', 'vento',
].map((w) =>
  w
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase(),
);

function normalizeForObviousCheck(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[@4]/g, 'a')
    .replace(/3/g, 'e')
    .replace(/1/g, 'i')
    .replace(/0/g, 'o')
    .replace(/\$/g, 's');
}

function hasRepeatedBlock(s: string): boolean {
  const len = s.length;
  for (let blockSize = 1; blockSize <= Math.floor(len / 2); blockSize += 1) {
    if (len % blockSize !== 0) continue;
    const block = s.slice(0, blockSize);
    if (block.repeat(len / blockSize) === s) return true;
  }
  return false;
}

function containsLongSequence(lower: string, minLen = 6): boolean {
  for (let i = 0; i <= lower.length - minLen; i += 1) {
    const slice = lower.slice(i, i + minLen);
    for (const seq of SEQUENCES) {
      if (seq.includes(slice)) return true;
    }
  }
  return false;
}

export function isObviousPassword(password: string): boolean {
  const trimmed = password.trim();
  if (!trimmed) return true;

  const lower = trimmed.toLowerCase();
  const compact = lower.replace(/[\s\-_.,!@#$%^&*()+=\/\\]/g, '');

  // Muito poucos caracteres distintos (ex.: aaaaaaaaaaaa, 111111111111, abababababab)
  const uniqueChars = new Set(compact.split('')).size;
  if (uniqueChars <= 3) return true;

  // Bloco curto repetido (ex.: abcabcabcabc, 123412341234)
  if (compact.length >= 4 && hasRepeatedBlock(compact)) return true;

  // Sequências óbvias de teclado, números ou alfabeto
  if (compact.length >= 8 && containsLongSequence(compact, 6)) {
    const withoutDigits = compact.replace(/\d/g, '');
    if (withoutDigits.length <= 2 || containsLongSequence(withoutDigits, 6)) {
      return true;
    }
  }

  // Palavra óbvia pura ou com números/símbolos simples nas pontas (ex.: senha12345678, financas2026)
  const strippedEdges = lower
    .replace(/^[\d\s\-_.,!@#$%^&*()+=]+/, '')
    .replace(/[\d\s\-_.,!@#$%^&*()+=]+$/, '')
    .replace(/[\s\-_]/g, '');
  const leetStripped = normalizeForObviousCheck(strippedEdges).replace(/[\s\-_]/g, '');

  if (
    OBVIOUS_BASE_WORDS.has(strippedEdges) ||
    OBVIOUS_BASE_WORDS.has(leetStripped) ||
    OBVIOUS_BASE_WORDS.has(compact)
  ) {
    return true;
  }

  // Apenas dígitos com sequência/repetição ou datas óbvias (ex.: 123456789012)
  if (/^\d+$/.test(compact) && (uniqueChars <= 4 || containsLongSequence(compact, 5))) {
    return true;
  }

  return false;
}

export function evaluateBackupPassword(password: string): PasswordEvaluation {
  const length = password.length;
  const meetsMinLength = length >= BACKUP_PASSWORD_MIN_LENGTH;

  if (length === 0) {
    return {
      level: 'weak',
      label: 'Fraca',
      scorePercent: 0,
      accepted: false,
      rejectionReason: `A senha precisa ter pelo menos ${BACKUP_PASSWORD_MIN_LENGTH} caracteres.`,
      isObvious: false,
      meetsMinLength: false,
      length: 0,
      tips: [
        `Use pelo menos ${BACKUP_PASSWORD_MIN_LENGTH} caracteres.`,
        'Prefira uma frase-senha com 3 ou 4 palavras fáceis de lembrar (ex.: trilha-nuvem-farol-42).',
      ],
    };
  }

  const obvious = isObviousPassword(password);
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^a-zA-Z0-9\s]/.test(password);
  const classCount = [hasLower, hasUpper, hasDigit, hasSymbol].filter(Boolean).length;
  const words = password
    .trim()
    .split(/[\s\-_.,/]+/)
    .filter((w) => w.length >= 3);
  const uniqueWords = new Set(words.map((w) => w.toLowerCase())).size;
  const uniqueChars = new Set(password.split('')).size;

  const tips: string[] = [];
  if (!meetsMinLength) {
    tips.push(`Faltam ${BACKUP_PASSWORD_MIN_LENGTH - length} caractere(s) para atingir o mínimo de ${BACKUP_PASSWORD_MIN_LENGTH}.`);
  }
  if (obvious) {
    tips.push('Evite palavras comuns, repetições ou sequências como "senha...", "123456..." ou "qwerty...".');
  }
  if (uniqueWords < 3 && length < 16) {
    tips.push('Prefira uma frase-senha com 3 ou 4 palavras distintas separadas por hífen ou espaço.');
  }
  if (classCount < 3 && uniqueWords < 3) {
    tips.push('Misture letras maiúsculas/minúsculas, números ou símbolos para aumentar a proteção.');
  }

  if (!meetsMinLength || obvious) {
    const rejectionReason = !meetsMinLength
      ? `A senha precisa ter no mínimo ${BACKUP_PASSWORD_MIN_LENGTH} caracteres (atual: ${length}).`
      : 'Esta senha é muito óbvia ou previsível. Escolha outra ou use uma frase-senha sugerida.';
    return {
      level: 'weak',
      label: 'Fraca',
      scorePercent: 33,
      accepted: false,
      rejectionReason,
      isObvious: obvious,
      meetsMinLength,
      length,
      tips,
    };
  }

  const isStrong =
    (uniqueWords >= 3 && length >= 16) ||
    (length >= 16 && classCount >= 2 && uniqueChars >= 9) ||
    (length >= 12 && classCount >= 3 && uniqueChars >= 9);

  if (isStrong) {
    return {
      level: 'strong',
      label: 'Forte',
      scorePercent: 100,
      accepted: true,
      rejectionReason: null,
      isObvious: false,
      meetsMinLength: true,
      length,
      tips:
        tips.length > 0
          ? tips
          : ['Ótima escolha! Anote em um local seguro — não há recuperação se for esquecida.'],
    };
  }

  if (classCount === 1 && uniqueWords < 2 && length < 16) {
    return {
      level: 'weak',
      label: 'Fraca',
      scorePercent: 33,
      accepted: true,
      rejectionReason: null,
      isObvious: false,
      meetsMinLength: true,
      length,
      tips:
        tips.length > 0
          ? tips
          : ['Adicione mais palavras, números ou símbolos para deixar sua senha mais forte.'],
    };
  }

  return {
    level: 'medium',
    label: 'Média',
    scorePercent: 66,
    accepted: true,
    rejectionReason: null,
    isObvious: false,
    meetsMinLength: true,
    length,
    tips:
      tips.length > 0
        ? tips
        : ['Boa base! Para força máxima, adicione mais uma palavra ou símbolo.'],
  };
}

function secureRandomInt(maxExclusive: number): number {
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    const limit = Math.floor(0xffffffff / maxExclusive) * maxExclusive;
    let val = 0;
    do {
      globalThis.crypto.getRandomValues(arr);
      val = arr[0];
    } while (val >= limit);
    return val % maxExclusive;
  }
  return Math.floor(Math.random() * maxExclusive);
}

/**
 * Gera sugestões de frases-senha memoráveis e fortes (4 palavras distintas + 2 dígitos).
 */
export function generatePassphraseSuggestions(count = 3): string[] {
  const results: string[] = [];
  const usedStrings = new Set<string>();

  for (let i = 0; i < count; i += 1) {
    let phrase = '';
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const picked: string[] = [];
      const usedIdx = new Set<number>();
      while (picked.length < 4) {
        const idx = secureRandomInt(PASSPHRASE_WORDS.length);
        if (usedIdx.has(idx)) continue;
        usedIdx.add(idx);
        picked.push(PASSPHRASE_WORDS[idx]);
      }
      const digits = String(10 + secureRandomInt(90));
      phrase = `${picked.join('-')}-${digits}`;
      if (!usedStrings.has(phrase)) {
        usedStrings.add(phrase);
        break;
      }
    }
    results.push(phrase);
  }
  return results;
}
