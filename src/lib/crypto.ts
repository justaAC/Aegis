import {
  DEFAULT_VAULT_SETTINGS,
  type EncryptedVaultEnvelope,
  type VaultPayload,
  VAULT_CANARY,
} from '../types/vault';

export const PBKDF2_ITERATIONS = 600_000;
const SALT_BYTE_LENGTH = 32;
const IV_BYTE_LENGTH = 12;

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function generateRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

export function generateUuid(): string {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = generateRandomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Derives an AES-256-GCM CryptoKey from a Master Password using PBKDF2-HMAC-SHA256.
 * By default the key is non-extractable so it cannot be serialized out of Web Crypto memory.
 * Only pass `extractable = true` transiently during WebAuthn biometric key wrapping.
 */
export async function deriveMasterKey(
  masterPassword: string,
  saltBytes: Uint8Array,
  iterations: number = PBKDF2_ITERATIONS,
  extractable: boolean = false,
): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const passwordBuffer = encoder.encode(masterPassword);

  try {
    const baseKey = await crypto.subtle.importKey(
      'raw',
      passwordBuffer,
      { name: 'PBKDF2' },
      false,
      ['deriveKey'],
    );

    return await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: saltBytes as BufferSource,
        iterations,
        hash: 'SHA-256',
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      extractable,
      ['encrypt', 'decrypt'],
    );
  } finally {
    // Scrub raw password bytes from transient typed array
    passwordBuffer.fill(0);
  }
}

export async function encryptVaultPayload(
  payload: VaultPayload,
  key: CryptoKey,
  saltBase64: string,
  iterations: number = PBKDF2_ITERATIONS,
): Promise<EncryptedVaultEnvelope> {
  const iv = generateRandomBytes(IV_BYTE_LENGTH);
  const encoder = new TextEncoder();
  const plaintextBytes = encoder.encode(JSON.stringify(payload));

  try {
    const ciphertextBuffer = await crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv: iv as BufferSource,
        tagLength: 128,
      },
      key,
      plaintextBytes,
    );

    return {
      format: 'aegis-vault-v1',
      version: 1,
      kdf: {
        algorithm: 'PBKDF2',
        hash: 'SHA-256',
        iterations,
        salt: saltBase64,
      },
      cipher: {
        algorithm: 'AES-GCM',
        keyLength: 256,
        iv: bytesToBase64(iv),
      },
      ciphertext: bytesToBase64(new Uint8Array(ciphertextBuffer)),
      updatedAt: new Date().toISOString(),
    };
  } finally {
    plaintextBytes.fill(0);
  }
}

export async function decryptVaultEnvelope(
  envelope: EncryptedVaultEnvelope,
  key: CryptoKey,
): Promise<VaultPayload> {
  const ivBytes = base64ToBytes(envelope.cipher.iv);
  const ciphertextBytes = base64ToBytes(envelope.ciphertext);

  const decryptedBuffer = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: ivBytes as BufferSource,
      tagLength: 128,
    },
    key,
    ciphertextBytes as BufferSource,
  );

  const decryptedBytes = new Uint8Array(decryptedBuffer);
  try {
    const decoder = new TextDecoder();
    const parsed = JSON.parse(decoder.decode(decryptedBytes)) as VaultPayload;
    if (parsed.canary !== VAULT_CANARY || !Array.isArray(parsed.items)) {
      throw new Error('Vault integrity check failed');
    }
    return {
      ...parsed,
      settings: {
        ...DEFAULT_VAULT_SETTINGS,
        ...(parsed.settings ?? {}),
      },
    };
  } finally {
    decryptedBytes.fill(0);
  }
}

export async function createInitialVault(masterPassword: string): Promise<{
  envelope: EncryptedVaultEnvelope;
  payload: VaultPayload;
  key: CryptoKey;
}> {
  const saltBytes = generateRandomBytes(SALT_BYTE_LENGTH);
  const saltBase64 = bytesToBase64(saltBytes);
  const key = await deriveMasterKey(masterPassword, saltBytes, PBKDF2_ITERATIONS, false);

  const payload: VaultPayload = {
    schemaVersion: 1,
    vaultId: generateUuid(),
    canary: VAULT_CANARY,
    items: [],
    settings: { ...DEFAULT_VAULT_SETTINGS },
  };

  const envelope = await encryptVaultPayload(payload, key, saltBase64, PBKDF2_ITERATIONS);
  return { envelope, payload, key };
}

export async function rotateMasterPassword(
  payload: VaultPayload,
  newMasterPassword: string,
): Promise<{
  envelope: EncryptedVaultEnvelope;
  key: CryptoKey;
}> {
  const saltBytes = generateRandomBytes(SALT_BYTE_LENGTH);
  const saltBase64 = bytesToBase64(saltBytes);
  const key = await deriveMasterKey(newMasterPassword, saltBytes, PBKDF2_ITERATIONS, false);
  const envelope = await encryptVaultPayload(payload, key, saltBase64, PBKDF2_ITERATIONS);
  return { envelope, key };
}

export function validateEncryptedEnvelope(raw: unknown): raw is EncryptedVaultEnvelope {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (obj.format !== 'aegis-vault-v1' || obj.version !== 1) return false;
  if (typeof obj.ciphertext !== 'string' || obj.ciphertext.length < 24) return false;

  const kdf = obj.kdf as Record<string, unknown> | undefined;
  const cipher = obj.cipher as Record<string, unknown> | undefined;
  if (
    !kdf ||
    kdf.algorithm !== 'PBKDF2' ||
    kdf.hash !== 'SHA-256' ||
    typeof kdf.iterations !== 'number' ||
    !Number.isInteger(kdf.iterations) ||
    kdf.iterations < 100_000 ||
    kdf.iterations > 5_000_000 ||
    typeof kdf.salt !== 'string' ||
    kdf.salt.length < 20
  ) {
    return false;
  }
  if (
    !cipher ||
    cipher.algorithm !== 'AES-GCM' ||
    cipher.keyLength !== 256 ||
    typeof cipher.iv !== 'string' ||
    cipher.iv.length < 16
  ) {
    return false;
  }

  try {
    const saltBytes = base64ToBytes(kdf.salt);
    const ivBytes = base64ToBytes(cipher.iv);
    const ciphertextBytes = base64ToBytes(obj.ciphertext);
    if (saltBytes.length < 16 || ivBytes.length !== IV_BYTE_LENGTH || ciphertextBytes.length < 16) {
      return false;
    }
  } catch {
    return false;
  }

  return true;
}

/**
 * Validates URLs strictly to http(s) schemes with valid hostnames to block javascript:/data: injection and malformed text.
 */
export function sanitizeExternalUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    return null;
  }
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProtocol);
    const hasValidHost =
      parsed.hostname === 'localhost' ||
      parsed.hostname.includes('.') ||
      /^\[[0-9a-fA-F:]+\]$/.test(parsed.hostname);
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      hasValidHost
    ) {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}
