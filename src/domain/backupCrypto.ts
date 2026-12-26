import { evaluateBackupPassword } from './passwordStrength';
import type { BackupFile } from './types';

export const BACKUP_CRYPTO_ITERATIONS = 600_000;
export const BACKUP_CRYPTO_MIN_ITERATIONS = 100_000;
export const BACKUP_CRYPTO_MAX_ITERATIONS = 2_000_000;
export const BACKUP_CRYPTO_SALT_BYTES = 16;
export const BACKUP_CRYPTO_IV_BYTES = 12;
export const BACKUP_CRYPTO_TAG_BITS = 128;
export const BACKUP_CRYPTO_TAG_BYTES = 16;
export const BACKUP_CRYPTO_FORMAT_VERSION = 2;

export interface EncryptedBackupFile {
  app: 'financas-pessoais';
  encrypted: true;
  formatVersion: 1 | 2;
  appVersion?: string;
  exportedAt: string;
  kdf: {
    name: 'PBKDF2';
    hash: 'SHA-256';
    iterations: number;
    salt: string; // base64
  };
  cipher: {
    name: 'AES-GCM';
    keyLength: 256;
    tagLength?: 128; // obrigatório em formatVersion: 2
    iv: string; // base64
  };
  ciphertext: string; // base64 (payload cifrado + tag GCM de 16 bytes ao final)
}

export type EncryptedEnvelopeValidationResult =
  | { ok: true; envelope: EncryptedBackupFile }
  | { ok: false; error: string };

function getCrypto(): Crypto {
  const c = globalThis.crypto;
  if (!c || !c.subtle || typeof c.getRandomValues !== 'function') {
    throw new Error(
      'Criptografia não suportada neste navegador ou contexto. Use HTTPS ou localhost.',
    );
  }
  return c;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Serializa de forma determinística o cabeçalho público usado como AAD na v2.
 * Qualquer adulteração em versão, data, algoritmo, iterações, salt, IV ou tagLength
 * invalida automaticamente a tag de autenticação do AES-GCM.
 */
export function buildHeaderAadBytes(
  envelope: Pick<
    EncryptedBackupFile,
    'app' | 'encrypted' | 'formatVersion' | 'appVersion' | 'exportedAt' | 'kdf' | 'cipher'
  >,
): Uint8Array<ArrayBuffer> {
  const canonical = JSON.stringify({
    app: envelope.app,
    encrypted: envelope.encrypted,
    formatVersion: envelope.formatVersion,
    appVersion: envelope.appVersion ?? '',
    exportedAt: envelope.exportedAt,
    kdf: {
      name: envelope.kdf.name,
      hash: envelope.kdf.hash,
      iterations: envelope.kdf.iterations,
      salt: envelope.kdf.salt,
    },
    cipher: {
      name: envelope.cipher.name,
      keyLength: envelope.cipher.keyLength,
      tagLength: envelope.cipher.tagLength ?? BACKUP_CRYPTO_TAG_BITS,
      iv: envelope.cipher.iv,
    },
  });
  const encoded = new TextEncoder().encode(canonical);
  const buffer = new ArrayBuffer(encoded.byteLength);
  const out = new Uint8Array(buffer);
  out.set(encoded);
  return out;
}

export function validateEncryptedBackupEnvelope(
  raw: unknown,
): EncryptedEnvelopeValidationResult {
  if (!isObject(raw)) {
    return { ok: false, error: 'O arquivo não contém um objeto JSON válido.' };
  }
  if (raw.app !== 'financas-pessoais' || raw.encrypted !== true) {
    return { ok: false, error: 'Envelope de backup protegido inválido.' };
  }

  const formatVersion = raw.formatVersion;
  if (typeof formatVersion !== 'number' || !Number.isInteger(formatVersion) || formatVersion < 1) {
    return { ok: false, error: 'Versão do formato criptográfico inválida ou ausente.' };
  }
  if (formatVersion > BACKUP_CRYPTO_FORMAT_VERSION) {
    return {
      ok: false,
      error: `Este backup usa formato criptográfico mais novo (v${formatVersion}). Atualize o app antes de importar.`,
    };
  }

  if (typeof raw.exportedAt !== 'string' || raw.exportedAt.length === 0) {
    return { ok: false, error: 'Data de exportação ausente no cabeçalho do backup protegido.' };
  }

  if (!isObject(raw.kdf) || !isObject(raw.cipher)) {
    return { ok: false, error: 'Parâmetros de criptografia ausentes no arquivo.' };
  }

  if (raw.kdf.name !== 'PBKDF2' || raw.kdf.hash !== 'SHA-256') {
    return { ok: false, error: 'Algoritmo de derivação de chave não suportado (esperado PBKDF2-SHA-256).' };
  }

  const iterations = raw.kdf.iterations;
  if (
    typeof iterations !== 'number' ||
    !Number.isInteger(iterations) ||
    iterations < BACKUP_CRYPTO_MIN_ITERATIONS ||
    iterations > BACKUP_CRYPTO_MAX_ITERATIONS
  ) {
    return {
      ok: false,
      error: `Número de iterações PBKDF2 inválido (${String(iterations)}). Permitido entre ${BACKUP_CRYPTO_MIN_ITERATIONS.toLocaleString('pt-BR')} e ${BACKUP_CRYPTO_MAX_ITERATIONS.toLocaleString('pt-BR')}.`,
    };
  }

  if (raw.cipher.name !== 'AES-GCM' || raw.cipher.keyLength !== 256) {
    return { ok: false, error: 'Algoritmo de cifra não suportado (esperado AES-256-GCM).' };
  }

  const tagLength = raw.cipher.tagLength;
  if (formatVersion === 2 && tagLength !== BACKUP_CRYPTO_TAG_BITS) {
    return { ok: false, error: 'Tamanho de tag GCM inválido para formato v2 (esperado 128 bits).' };
  }
  if (formatVersion === 1 && tagLength !== undefined && tagLength !== BACKUP_CRYPTO_TAG_BITS) {
    return { ok: false, error: 'Tamanho de tag GCM inválido (esperado 128 bits).' };
  }

  if (
    typeof raw.kdf.salt !== 'string' ||
    typeof raw.cipher.iv !== 'string' ||
    typeof raw.ciphertext !== 'string'
  ) {
    return { ok: false, error: 'Campos binários (salt, IV ou conteúdo cifrado) inválidos.' };
  }

  let saltBytes: Uint8Array<ArrayBuffer>;
  let ivBytes: Uint8Array<ArrayBuffer>;
  let cipherBytes: Uint8Array<ArrayBuffer>;
  try {
    saltBytes = base64ToBytes(raw.kdf.salt);
    ivBytes = base64ToBytes(raw.cipher.iv);
    cipherBytes = base64ToBytes(raw.ciphertext);
  } catch {
    return { ok: false, error: 'Codificação Base64 inválida no arquivo protegido.' };
  }

  if (saltBytes.byteLength < BACKUP_CRYPTO_SALT_BYTES) {
    return { ok: false, error: `Salt inválido (mínimo ${BACKUP_CRYPTO_SALT_BYTES} bytes).` };
  }
  if (ivBytes.byteLength !== BACKUP_CRYPTO_IV_BYTES) {
    return { ok: false, error: `IV inválido para AES-GCM (esperado ${BACKUP_CRYPTO_IV_BYTES} bytes).` };
  }
  if (cipherBytes.byteLength <= BACKUP_CRYPTO_TAG_BYTES) {
    return { ok: false, error: 'Conteúdo cifrado truncado ou sem tag de autenticação GCM.' };
  }

  return { ok: true, envelope: raw as unknown as EncryptedBackupFile };
}

export function isEncryptedBackupPayload(raw: unknown): raw is EncryptedBackupFile {
  return validateEncryptedBackupEnvelope(raw).ok;
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  const cryptoApi = getCrypto();
  const encoder = new TextEncoder();
  const passwordKey = await cryptoApi.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  return cryptoApi.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    passwordKey,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    usages,
  );
}

/**
 * Criptografa um backup JSON no formato v2:
 * - AES-256-GCM com tag de 128 bits incluída no ciphertext
 * - PBKDF2-SHA-256 (600.000 iterações padrão)
 * - Salt (16 bytes) e IV (12 bytes) aleatórios via crypto.getRandomValues a cada exportação
 * - Cabeçalho público autenticado como AAD (Additional Authenticated Data)
 * A senha nunca é armazenada no arquivo.
 */
export async function encryptBackupFile(
  backup: BackupFile,
  password: string,
  iterations: number = BACKUP_CRYPTO_ITERATIONS,
): Promise<EncryptedBackupFile> {
  const pwdEval = evaluateBackupPassword(password);
  if (!pwdEval.accepted) {
    throw new Error(pwdEval.rejectionReason ?? 'Escolha uma senha mais forte para o backup.');
  }
  if (
    !Number.isInteger(iterations) ||
    iterations < BACKUP_CRYPTO_MIN_ITERATIONS ||
    iterations > BACKUP_CRYPTO_MAX_ITERATIONS
  ) {
    throw new Error(
      `Iterações PBKDF2 fora do limite permitido (${BACKUP_CRYPTO_MIN_ITERATIONS} a ${BACKUP_CRYPTO_MAX_ITERATIONS}).`,
    );
  }

  const cryptoApi = getCrypto();
  const salt = cryptoApi.getRandomValues(new Uint8Array(new ArrayBuffer(BACKUP_CRYPTO_SALT_BYTES)));
  const iv = cryptoApi.getRandomValues(new Uint8Array(new ArrayBuffer(BACKUP_CRYPTO_IV_BYTES)));
  const key = await deriveAesKey(password, salt, iterations, ['encrypt']);

  const header: Omit<EncryptedBackupFile, 'ciphertext'> = {
    app: 'financas-pessoais',
    encrypted: true,
    formatVersion: BACKUP_CRYPTO_FORMAT_VERSION,
    appVersion: backup.appVersion,
    exportedAt: backup.exportedAt,
    kdf: {
      name: 'PBKDF2',
      hash: 'SHA-256',
      iterations,
      salt: bytesToBase64(salt),
    },
    cipher: {
      name: 'AES-GCM',
      keyLength: 256,
      tagLength: BACKUP_CRYPTO_TAG_BITS,
      iv: bytesToBase64(iv),
    },
  };

  const aadBytes = buildHeaderAadBytes(header);
  const plaintext = new TextEncoder().encode(JSON.stringify(backup));
  const encryptedBuffer = await cryptoApi.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      tagLength: BACKUP_CRYPTO_TAG_BITS,
      additionalData: aadBytes,
    },
    key,
    plaintext,
  );

  return {
    ...header,
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
  };
}

/**
 * Descriptografa um envelope de backup AES-256-GCM (v1 sem AAD e v2 com AAD autenticado).
 * Valida rigorosamente algoritmos, tamanhos de salt/IV/tag e faixa de iterações antes de derivar a chave.
 */
export async function decryptBackupFile(
  envelope: EncryptedBackupFile,
  password: string,
): Promise<unknown> {
  const checked = validateEncryptedBackupEnvelope(envelope);
  if (!checked.ok) {
    throw new Error(checked.error);
  }
  if (!password) {
    throw new Error('Digite a senha para desbloquear o backup.');
  }

  const valid = checked.envelope;
  const salt = base64ToBytes(valid.kdf.salt);
  const iv = base64ToBytes(valid.cipher.iv);
  const ciphertext = base64ToBytes(valid.ciphertext);
  const key = await deriveAesKey(password, salt, valid.kdf.iterations, ['decrypt']);

  const decryptParams: AesGcmParams =
    valid.formatVersion === 2
      ? {
          name: 'AES-GCM',
          iv,
          tagLength: BACKUP_CRYPTO_TAG_BITS,
          additionalData: buildHeaderAadBytes(valid),
        }
      : {
          name: 'AES-GCM',
          iv,
          tagLength: BACKUP_CRYPTO_TAG_BITS,
        };

  try {
    const decryptedBuffer = await getCrypto().subtle.decrypt(decryptParams, key, ciphertext);
    const jsonText = new TextDecoder().decode(decryptedBuffer);
    return JSON.parse(jsonText) as unknown;
  } catch {
    throw new Error('Senha incorreta ou arquivo de backup corrompido.');
  }
}
