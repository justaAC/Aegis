import type { BiometricMetadata, EncryptedVaultEnvelope } from '../types/vault';
import {
  base64ToBytes,
  bytesToBase64,
  deriveMasterKey,
  generateRandomBytes,
} from './crypto';
import {
  clearNativeAndroidBiometricKey,
  enrollNativeAndroidBiometricKey,
  getAndroidSecurityCapabilities,
  isNativeAndroidRuntime,
  unlockNativeAndroidBiometricKey,
} from './androidBridge';

interface PrfExtensionResults {
  prf?: {
    enabled?: boolean;
    results?: {
      first?: ArrayBuffer;
    };
  };
}

export async function isPlatformBiometricAvailable(): Promise<boolean> {
  if (isNativeAndroidRuntime()) {
    const caps = await getAndroidSecurityCapabilities();
    return caps.biometricAvailable;
  }

  if (
    typeof window === 'undefined' ||
    !window.PublicKeyCredential ||
    typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function'
  ) {
    return false;
  }
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function clearDeviceBiometrics(): Promise<void> {
  await clearNativeAndroidBiometricKey();
}

async function deriveWrappingKeyFromPrf(prfOutput: ArrayBuffer): Promise<CryptoKey> {
  const hkdfBase = await crypto.subtle.importKey('raw', prfOutput, 'HKDF', false, [
    'deriveKey',
  ]);
  const info = new TextEncoder().encode('aegis-vault-biometric-wrap-v1');
  const salt = new Uint8Array(32);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt,
      info,
    },
    hkdfBase,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function detectDeviceLabel(): string {
  const ua = navigator.userAgent;
  if (/iphone|ipad/i.test(ua)) return 'Face ID / Touch ID (iOS)';
  if (/macintosh|mac os x/i.test(ua)) return 'Touch ID (macOS)';
  if (/android/i.test(ua)) return 'Biometric Sensor (Android)';
  if (/windows/i.test(ua)) return 'Windows Hello';
  return 'Platform Biometric Authenticator';
}

/**
 * Enrolls either Android native BiometricPrompt + AndroidKeyStore (inside APK)
 * or WebAuthn platform authenticator (in browser/PWA preview).
 */
export async function enrollDeviceBiometrics(
  masterPassword: string,
  envelope: EncryptedVaultEnvelope,
): Promise<BiometricMetadata> {
  if (isNativeAndroidRuntime()) {
    const saltBytes = base64ToBytes(envelope.kdf.salt);
    const extractableVaultKey = await deriveMasterKey(
      masterPassword,
      saltBytes,
      envelope.kdf.iterations,
      true,
    );
    const rawVaultKeyBytes = new Uint8Array(
      await crypto.subtle.exportKey('raw', extractableVaultKey),
    );
    try {
      const wrapped = await enrollNativeAndroidBiometricKey(
        bytesToBase64(rawVaultKeyBytes),
      );
      return {
        credentialId: 'android-keystore-v1',
        mode: 'android-keystore',
        wrappedMasterKey: wrapped.wrappedKeyBase64,
        wrapIv: wrapped.ivBase64,
        enrolledAt: new Date().toISOString(),
        deviceLabel: wrapped.deviceLabel || 'Android BiometricPrompt',
      };
    } finally {
      rawVaultKeyBytes.fill(0);
    }
  }

  const available = await isPlatformBiometricAvailable();
  if (!available) {
    throw new Error(
      'No built-in biometric authenticator was detected on this device or browser.',
    );
  }

  const challenge = generateRandomBytes(32);
  const userId = generateRandomBytes(16);
  const prfSalt = generateRandomBytes(32);

  const createOptions: CredentialCreationOptions = {
    publicKey: {
      challenge: challenge as BufferSource,
      rp: {
        name: 'Aegis Vault',
        id: window.location.hostname || undefined,
      },
      user: {
        id: userId as BufferSource,
        name: 'vault-owner@aegis.local',
        displayName: 'Aegis Vault Owner',
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 }, // ES256
        { type: 'public-key', alg: -257 }, // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60_000,
      attestation: 'none',
      extensions: {
        prf: {
          eval: {
            first: prfSalt as BufferSource,
          },
        },
      } as AuthenticationExtensionsClientInputs,
    },
  };

  let credential: PublicKeyCredential | null;
  try {
    credential = (await navigator.credentials.create(
      createOptions,
    )) as PublicKeyCredential | null;
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    const message = err instanceof Error ? err.message : '';
    const combined = `${name} ${message}`;
    if (/NotAllowedError|AbortError|abort|cancel/i.test(combined)) {
      throw new Error('Biometric verification was cancelled or timed out.');
    }
    if (/SecurityError|NotSupportedError|iframe|permissions/i.test(combined)) {
      throw new Error(
        'Biometric enrollment requires opening Aegis Vault in a top-level browser tab or installed PWA.',
      );
    }
    throw new Error('Could not complete device biometric enrollment.');
  }

  if (!credential) {
    throw new Error('Biometric authenticator did not return a credential.');
  }

  const saltBytes = base64ToBytes(envelope.kdf.salt);
  const extractableVaultKey = await deriveMasterKey(
    masterPassword,
    saltBytes,
    envelope.kdf.iterations,
    true,
  );
  const rawVaultKeyBytes = new Uint8Array(
    await crypto.subtle.exportKey('raw', extractableVaultKey),
  );

  try {
    const extResults = (
      typeof credential.getClientExtensionResults === 'function'
        ? credential.getClientExtensionResults()
        : {}
    ) as PrfExtensionResults;

    const prfFirst = extResults.prf?.results?.first;
    const wrapIv = generateRandomBytes(12);

    if (prfFirst && prfFirst.byteLength >= 16) {
      const prfWrapKey = await deriveWrappingKeyFromPrf(prfFirst);
      const wrapped = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: wrapIv as BufferSource },
        prfWrapKey,
        rawVaultKeyBytes,
      );

      return {
        credentialId: bytesToBase64(new Uint8Array(credential.rawId)),
        mode: 'prf',
        prfSalt: bytesToBase64(prfSalt),
        wrappedMasterKey: bytesToBase64(new Uint8Array(wrapped)),
        wrapIv: bytesToBase64(wrapIv),
        enrolledAt: new Date().toISOString(),
        deviceLabel: detectDeviceLabel(),
      };
    }

    // Device-bound non-extractable key stored in IndexedDB, unlocked only after WebAuthn assertion
    const deviceWrapKey = await crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
    const wrapped = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: wrapIv as BufferSource },
      deviceWrapKey,
      rawVaultKeyBytes,
    );

    return {
      credentialId: bytesToBase64(new Uint8Array(credential.rawId)),
      mode: 'device-bound',
      wrappedMasterKey: bytesToBase64(new Uint8Array(wrapped)),
      wrapIv: bytesToBase64(wrapIv),
      deviceWrapKey,
      enrolledAt: new Date().toISOString(),
      deviceLabel: detectDeviceLabel(),
    };
  } finally {
    rawVaultKeyBytes.fill(0);
  }
}

/**
 * Verifies OS biometrics (Android BiometricPrompt + Keystore in APK, or WebAuthn in browser)
 * and returns a non-extractable AES-256-GCM vault key.
 */
export async function unlockKeyWithBiometrics(
  meta: BiometricMetadata,
): Promise<CryptoKey> {
  if (meta.mode === 'android-keystore') {
    if (!isNativeAndroidRuntime()) {
      throw new Error(
        'Android Keystore biometrics are only available inside the installed Android app.',
      );
    }
    const { rawKeyBase64 } = await unlockNativeAndroidBiometricKey(
      meta.wrappedMasterKey,
      meta.wrapIv,
    );
    const rawKeyBytes = base64ToBytes(rawKeyBase64);
    try {
      return await crypto.subtle.importKey(
        'raw',
        rawKeyBytes as BufferSource,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
      );
    } finally {
      rawKeyBytes.fill(0);
    }
  }

  const challenge = generateRandomBytes(32);
  const credentialIdBytes = base64ToBytes(meta.credentialId);

  const extensions: Record<string, unknown> = {};
  if (meta.mode === 'prf' && meta.prfSalt) {
    extensions.prf = {
      eval: {
        first: base64ToBytes(meta.prfSalt) as BufferSource,
      },
    };
  }

  let assertion: PublicKeyCredential | null;
  try {
    assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: challenge as BufferSource,
        rpId: window.location.hostname || undefined,
        allowCredentials: [
          {
            id: credentialIdBytes as BufferSource,
            type: 'public-key',
            transports: ['internal'],
          },
        ],
        userVerification: 'required',
        timeout: 60_000,
        extensions: extensions as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    const message = err instanceof Error ? err.message : '';
    const combined = `${name} ${message}`;
    if (/NotAllowedError|AbortError|abort|cancel/i.test(combined)) {
      throw new Error('Biometric prompt was cancelled.');
    }
    throw new Error('Biometric verification failed. Use your Master Password instead.');
  }

  if (!assertion) {
    throw new Error('Biometric verification did not succeed.');
  }

  const wrapIv = base64ToBytes(meta.wrapIv);
  const wrappedBytes = base64ToBytes(meta.wrappedMasterKey);

  let unwrapKey: CryptoKey;
  if (meta.mode === 'prf') {
    const extResults = (
      typeof assertion.getClientExtensionResults === 'function'
        ? assertion.getClientExtensionResults()
        : {}
    ) as PrfExtensionResults;
    const prfFirst = extResults.prf?.results?.first;
    if (!prfFirst) {
      throw new Error('Hardware biometric key derivation was unavailable. Use Master Password.');
    }
    unwrapKey = await deriveWrappingKeyFromPrf(prfFirst);
  } else {
    if (!meta.deviceWrapKey) {
      throw new Error('Device biometric key is missing. Please unlock with Master Password and re-enroll.');
    }
    unwrapKey = meta.deviceWrapKey;
  }

  const rawKeyBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: wrapIv as BufferSource },
    unwrapKey,
    wrappedBytes as BufferSource,
  );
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
