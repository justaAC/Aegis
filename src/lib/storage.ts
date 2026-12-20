import type {
  BiometricMetadata,
  BruteForceState,
  EncryptedVaultEnvelope,
  QuickPinMetadata,
} from '../types/vault';

const DB_NAME = 'aegis_vault_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'vault_records';

const KEY_ENVELOPE = 'encrypted_envelope';
const KEY_BRUTE_FORCE = 'brute_force_state';
const KEY_BIOMETRIC = 'biometric_metadata';
const KEY_QUICK_PIN = 'quick_pin_metadata';
const KEY_BIO_AUTO_PROMPT = 'biometric_auto_prompt_pref';

const DEFAULT_BRUTE_FORCE: BruteForceState = {
  failedAttempts: 0,
  lockoutUntil: 0,
  maxFailedAttempts: 10,
};

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open local IndexedDB'));
  });
}

async function getRecord<T>(key: string): Promise<T | null> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(key);
    req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
    req.onerror = () => reject(req.error ?? new Error('Failed to read local vault storage'));
    tx.oncomplete = () => db.close();
    tx.onerror = () => db.close();
    tx.onabort = () => db.close();
  });
}

async function putRecord<T>(key: string, value: T): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(value, key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to write local vault storage'));
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error ?? new Error('Local vault storage write aborted'));
    };
  });
}

async function deleteRecord(key: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to delete local vault record'));
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error ?? new Error('Local vault delete aborted'));
    };
  });
}

export async function loadEncryptedEnvelope(): Promise<EncryptedVaultEnvelope | null> {
  return getRecord<EncryptedVaultEnvelope>(KEY_ENVELOPE);
}

export async function saveEncryptedEnvelope(envelope: EncryptedVaultEnvelope): Promise<void> {
  await putRecord(KEY_ENVELOPE, envelope);
}

export async function loadBruteForceState(): Promise<BruteForceState> {
  const stored = await getRecord<BruteForceState>(KEY_BRUTE_FORCE);
  return stored ?? { ...DEFAULT_BRUTE_FORCE };
}

export async function saveBruteForceConfig(maxFailedAttempts: 0 | 5 | 10): Promise<void> {
  const current = await loadBruteForceState();
  await putRecord(KEY_BRUTE_FORCE, {
    ...current,
    maxFailedAttempts,
  });
}

export async function resetBruteForceState(): Promise<void> {
  const current = await loadBruteForceState();
  await putRecord(KEY_BRUTE_FORCE, {
    failedAttempts: 0,
    lockoutUntil: 0,
    maxFailedAttempts: current.maxFailedAttempts,
  });
}

/**
 * Computes progressive brute-force delay:
 * Attempts 1-2: no delay
 * Attempt 3: 5s, Attempt 4: 15s, Attempt 5: 60s, Attempt 6+: 300s (5m)
 */
export async function recordFailedUnlockAttempt(): Promise<{
  state: BruteForceState;
  shouldAutoWipe: boolean;
}> {
  const current = await loadBruteForceState();
  const nextAttempts = current.failedAttempts + 1;

  if (current.maxFailedAttempts > 0 && nextAttempts >= current.maxFailedAttempts) {
    return {
      state: {
        ...current,
        failedAttempts: nextAttempts,
        lockoutUntil: 0,
      },
      shouldAutoWipe: true,
    };
  }

  let delaySeconds = 0;
  if (nextAttempts === 3) delaySeconds = 5;
  else if (nextAttempts === 4) delaySeconds = 15;
  else if (nextAttempts === 5) delaySeconds = 60;
  else if (nextAttempts >= 6) delaySeconds = 300;

  const updated: BruteForceState = {
    ...current,
    failedAttempts: nextAttempts,
    lockoutUntil: delaySeconds > 0 ? Date.now() + delaySeconds * 1000 : 0,
  };
  await putRecord(KEY_BRUTE_FORCE, updated);
  return { state: updated, shouldAutoWipe: false };
}

export async function loadBiometricMetadata(): Promise<BiometricMetadata | null> {
  return getRecord<BiometricMetadata>(KEY_BIOMETRIC);
}

export async function saveBiometricMetadata(meta: BiometricMetadata): Promise<void> {
  await putRecord(KEY_BIOMETRIC, meta);
}

export async function clearBiometricMetadata(): Promise<void> {
  await deleteRecord(KEY_BIOMETRIC);
}

export async function loadQuickPinMetadata(): Promise<QuickPinMetadata | null> {
  return getRecord<QuickPinMetadata>(KEY_QUICK_PIN);
}

export async function saveQuickPinMetadata(meta: QuickPinMetadata): Promise<void> {
  await putRecord(KEY_QUICK_PIN, meta);
}

export async function clearQuickPinMetadata(): Promise<void> {
  await deleteRecord(KEY_QUICK_PIN);
}

export async function recordFailedPinAttempt(): Promise<QuickPinMetadata | null> {
  const current = await loadQuickPinMetadata();
  if (!current) return null;
  const updated: QuickPinMetadata = {
    ...current,
    failedPinAttempts: current.failedPinAttempts + 1,
  };
  await putRecord(KEY_QUICK_PIN, updated);
  return updated;
}

export async function resetFailedPinAttempts(): Promise<QuickPinMetadata | null> {
  const current = await loadQuickPinMetadata();
  if (!current) return null;
  if (current.failedPinAttempts === 0) return current;
  const updated: QuickPinMetadata = {
    ...current,
    failedPinAttempts: 0,
  };
  await putRecord(KEY_QUICK_PIN, updated);
  return updated;
}

export async function loadBiometricAutoPromptPref(): Promise<boolean> {
  const val = await getRecord<boolean>(KEY_BIO_AUTO_PROMPT);
  return val ?? true;
}

export async function saveBiometricAutoPromptPref(enabled: boolean): Promise<void> {
  await putRecord(KEY_BIO_AUTO_PROMPT, enabled);
}

/**
 * Cryptographically clears all vault data, biometric wrappers, and lockout counters.
 */
export async function panicWipeStorage(): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Proceed directly to full DB deletion
  }

  await new Promise<void>((resolve) => {
    const delReq = indexedDB.deleteDatabase(DB_NAME);
    delReq.onsuccess = () => resolve();
    delReq.onerror = () => resolve();
    delReq.onblocked = () => resolve();
  });

  try {
    sessionStorage.clear();
  } catch {
    // Ignore restricted storage contexts
  }
}
