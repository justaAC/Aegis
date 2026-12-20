import type { EncryptedVaultEnvelope, QuickPinMetadata } from '../types/vault';
import {
  base64ToBytes,
  bytesToBase64,
  deriveMasterKey,
  generateRandomBytes,
} from './crypto';

export const QUICK_PIN_LENGTH = 6;
export const MAX_QUICK_PIN_ATTEMPTS = 3;
export const QUICK_PIN_KDF_ITERATIONS = 310_000;

export function isValidQuickPin(pin: string): boolean {
  return /^\d{6}$/.test(pin);
}

/**
 * Cryptographically wraps the vault's AES-256-GCM key using a dedicated PBKDF2-SHA256
 * key derived from the user's 6-digit Quick PIN and a unique 256-bit salt.
 * Neither the PIN nor the raw vault key is ever stored in plaintext.
 */
export async function enrollQuickPin(
  pin: string,
  masterPassword: string,
  envelope: EncryptedVaultEnvelope,
): Promise<QuickPinMetadata> {
  if (!isValidQuickPin(pin)) {
    throw new Error('Quick PIN must be exactly 6 numeric digits.');
  }

  const vaultSaltBytes = base64ToBytes(envelope.kdf.salt);
  const extractableVaultKey = await deriveMasterKey(
    masterPassword,
    vaultSaltBytes,
    envelope.kdf.iterations,
    true,
  );
  const rawVaultKeyBytes = new Uint8Array(
    await crypto.subtle.exportKey('raw', extractableVaultKey),
  );

  try {
    const pinSalt = generateRandomBytes(32);
    const wrapIv = generateRandomBytes(12);
    const pinWrapKey = await deriveMasterKey(
      pin,
      pinSalt,
      QUICK_PIN_KDF_ITERATIONS,
      false,
    );

    const wrappedBuffer = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: wrapIv as BufferSource, tagLength: 128 },
      pinWrapKey,
      rawVaultKeyBytes,
    );

    return {
      salt: bytesToBase64(pinSalt),
      iterations: QUICK_PIN_KDF_ITERATIONS,
      wrappedMasterKey: bytesToBase64(new Uint8Array(wrappedBuffer)),
      wrapIv: bytesToBase64(wrapIv),
      failedPinAttempts: 0,
      enrolledAt: new Date().toISOString(),
    };
  } finally {
    rawVaultKeyBytes.fill(0);
  }
}

/**
 * Unwraps the non-extractable AES-256-GCM vault key using the 6-digit Quick PIN.
 */
export async function unlockKeyWithQuickPin(
  pin: string,
  meta: QuickPinMetadata,
): Promise<CryptoKey> {
  if (!isValidQuickPin(pin)) {
    throw new Error('Enter a 6-digit Quick PIN.');
  }
  if (meta.failedPinAttempts >= MAX_QUICK_PIN_ATTEMPTS) {
    throw new Error(
      'Quick PIN locked after 3 failed tries. Unlock with your Master Password to reset PIN access.',
    );
  }

  const pinSaltBytes = base64ToBytes(meta.salt);
  const pinWrapKey = await deriveMasterKey(
    pin,
    pinSaltBytes,
    meta.iterations,
    false,
  );

  const wrapIv = base64ToBytes(meta.wrapIv);
  const wrappedBytes = base64ToBytes(meta.wrappedMasterKey);

  let rawKeyBuffer: ArrayBuffer;
  try {
    rawKeyBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: wrapIv as BufferSource, tagLength: 128 },
      pinWrapKey,
      wrappedBytes as BufferSource,
    );
  } catch {
    throw new Error('Incorrect 6-digit Quick PIN.');
  }

  const rawKeyBytes = new Uint8Array(rawKeyBuffer);
  try {
    return await crypto.subtle.importKey(
      'raw',
      rawKeyBytes,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  } finally {
    rawKeyBytes.fill(0);
  }
}
