import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  EyeOff,
  KeyRound,
  Lock,
  Plus,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AndroidShortcutAction,
  BiometricMetadata,
  BruteForceState,
  EncryptedVaultEnvelope,
  QuickPinMetadata,
  VaultCategory,
  VaultItem,
  VaultPayload,
  VaultSettings,
} from './types/vault';
import {
  base64ToBytes,
  createInitialVault,
  decryptVaultEnvelope,
  deriveMasterKey,
  encryptVaultPayload,
  rotateMasterPassword,
} from './lib/crypto';
import {
  clearBiometricMetadata,
  clearQuickPinMetadata,
  loadBiometricAutoPromptPref,
  loadBiometricMetadata,
  loadBruteForceState,
  loadEncryptedEnvelope,
  loadQuickPinMetadata,
  panicWipeStorage,
  recordFailedPinAttempt,
  recordFailedUnlockAttempt,
  resetBruteForceState,
  resetFailedPinAttempts,
  saveBiometricAutoPromptPref,
  saveBiometricMetadata,
  saveBruteForceConfig,
  saveEncryptedEnvelope,
  saveQuickPinMetadata,
} from './lib/storage';
import {
  clearDeviceBiometrics,
  enrollDeviceBiometrics,
  isPlatformBiometricAvailable,
  unlockKeyWithBiometrics,
} from './lib/webauthn';
import {
  enrollQuickPin,
  MAX_QUICK_PIN_ATTEMPTS,
  unlockKeyWithQuickPin,
} from './lib/quickPin';
import {
  type AndroidSecurityCapabilities,
  clearSystemClipboard,
  configureAndroidStatusBar,
  consumeLaunchShortcut,
  copySensitiveToClipboard,
  getAndroidSecurityCapabilities,
  isNativeAndroidRuntime,
  minimizeAndroidApp,
  setAndroidFlagSecure,
  subscribeAndroidAppEvents,
  triggerHaptic,
} from './lib/androidBridge';
import { runOfflineVaultAudit } from './lib/passwordUtils';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { LockScreen } from './components/LockScreen';
import { PrivacyCurtain } from './components/PrivacyCurtain';
import { PWAInstallButton } from './components/PWAInstallButton';
import { type CategoryFilter, VaultList } from './components/VaultList';
import { ItemDetail } from './components/ItemDetail';
import { ItemEditor } from './components/ItemEditor';
import { PasswordGenerator } from './components/PasswordGenerator';
import { SecurityAudit } from './components/SecurityAudit';
import { SecuritySettings } from './components/SecuritySettings';

type AppTab = 'vault' | 'generator' | 'audit' | 'security';

interface ClipboardTimer {
  label: string;
  secondsLeft: number;
  maskedNative: boolean;
}

const DEFAULT_ANDROID_CAPS: AndroidSecurityCapabilities = {
  isNativeAndroid: false,
  isAndroidBrowser: false,
  isStandalonePwa: false,
  sdkInt: null,
  flagSecureActive: false,
  hasInternetPermission: false,
  biometricAvailable: false,
  biometricLabel: 'Platform Biometrics',
  supportsSensitiveClipboard: false,
};

const TAB_TITLES: Record<AppTab, string> = {
  vault: 'Aegis Vault',
  generator: 'Generator',
  audit: 'Security Audit',
  security: 'Security',
};

export default function App() {
  const isOnline = useOnlineStatus();

  // Persistent encrypted metadata (safe when locked)
  const [booting, setBooting] = useState(true);
  const [envelope, setEnvelope] = useState<EncryptedVaultEnvelope | null>(null);
  const [bruteForceState, setBruteForceState] = useState<BruteForceState>({
    failedAttempts: 0,
    lockoutUntil: 0,
    maxFailedAttempts: 10,
  });
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricMeta, setBiometricMeta] = useState<BiometricMetadata | null>(
    null,
  );
  const [quickPinMeta, setQuickPinMeta] = useState<QuickPinMetadata | null>(null);
  const [biometricAutoPromptPref, setBiometricAutoPromptPref] = useState(true);
  const [androidCaps, setAndroidCaps] =
    useState<AndroidSecurityCapabilities>(DEFAULT_ANDROID_CAPS);
  const [pendingShortcut, setPendingShortcut] =
    useState<AndroidShortcutAction | null>(null);
  const [lockStatusBanner, setLockStatusBanner] = useState<string | null>(null);

  // Strictly volatile in-memory unlocked session (wiped immediately on lock)
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);
  const [payload, setPayload] = useState<VaultPayload | null>(null);

  // Workspace UI state
  const [activeTab, setActiveTab] = useState<AppTab>('vault');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<CategoryFilter>('all');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  // Item editor state
  const [editorState, setEditorState] = useState<{
    open: boolean;
    item: VaultItem | null;
    defaultCategory?: VaultCategory;
    prefillPassword?: string;
  }>({ open: false, item: null });

  // Privacy curtain & clipboard wiper state
  const [privacyShieldOpen, setPrivacyShieldOpen] = useState(false);
  const [clipboardTimer, setClipboardTimer] = useState<ClipboardTimer | null>(
    null,
  );
  const lastActivityRef = useRef<number>(Date.now());
  const suppressBlurUntilRef = useRef<number>(0);
  const autoPromptAttemptedRef = useRef<boolean>(false);
  const [idleSecondsLeft, setIdleSecondsLeft] = useState<number>(300);

  const isUnlocked = vaultKey !== null && payload !== null && envelope !== null;
  const hapticsEnabled = payload?.settings.hapticsEnabled ?? true;

  const suppressNextBlur = useCallback((durationMs: number = 15_000) => {
    suppressBlurUntilRef.current = Date.now() + durationMs;
  }, []);

  // Initial local-only boot from IndexedDB + Android native bridge setup
  useEffect(() => {
    let active = true;
    async function boot() {
      try {
        void configureAndroidStatusBar();
        const [
          storedEnvelope,
          bfState,
          bioAvail,
          bioMeta,
          pinMeta,
          autoPromptPref,
          caps,
          launchShortcut,
        ] = await Promise.all([
          loadEncryptedEnvelope(),
          loadBruteForceState(),
          isPlatformBiometricAvailable(),
          loadBiometricMetadata(),
          loadQuickPinMetadata(),
          loadBiometricAutoPromptPref(),
          getAndroidSecurityCapabilities(),
          consumeLaunchShortcut(),
        ]);
        if (!active) return;
        setEnvelope(storedEnvelope);
        setBruteForceState(bfState);
        setBiometricAvailable(bioAvail);
        setBiometricMeta(bioMeta);
        setQuickPinMeta(pinMeta);
        setBiometricAutoPromptPref(autoPromptPref);
        setAndroidCaps(caps);
        if (launchShortcut) {
          setPendingShortcut(launchShortcut);
        }
      } finally {
        if (active) setBooting(false);
      }
    }
    boot();
    return () => {
      active = false;
    };
  }, []);

  const clearClipboardNow = useCallback(async () => {
    setClipboardTimer(null);
    await clearSystemClipboard();
  }, []);

  const lockVault = useCallback(
    (reason?: string) => {
      void clearClipboardNow();
      setVaultKey(null);
      setPayload(null);
      setSelectedItemId(null);
      setMobileDetailOpen(false);
      setEditorState({ open: false, item: null });
      setPrivacyShieldOpen(false);
      setSearchQuery('');
      autoPromptAttemptedRef.current = false;
      if (reason) {
        setLockStatusBanner(reason);
      }
    },
    [clearClipboardNow],
  );

  // Execute Android launcher shortcut action once unlocked
  const applyShortcutAction = useCallback(
    (action: AndroidShortcutAction) => {
      void triggerHaptic('selection', hapticsEnabled);
      if (action === 'lock') {
        lockVault('Vault locked from launcher shortcut.');
        return;
      }
      if (action === 'new-login') {
        setActiveTab('vault');
        setMobileDetailOpen(false);
        setEditorState({
          open: true,
          item: null,
          defaultCategory: 'login',
        });
        return;
      }
      if (action === 'generator') {
        setActiveTab('generator');
        setMobileDetailOpen(false);
        return;
      }
      if (action === 'audit') {
        setActiveTab('audit');
        setMobileDetailOpen(false);
      }
    },
    [hapticsEnabled, lockVault],
  );

  // Drain any pending launcher shortcut immediately after unlocking
  useEffect(() => {
    if (!isUnlocked || !pendingShortcut) return;
    const action = pendingShortcut;
    setPendingShortcut(null);
    applyShortcutAction(action);
  }, [isUnlocked, pendingShortcut, applyShortcutAction]);

  // Sync Android FLAG_SECURE with unlocked user preference (always enabled when locked)
  const flagSecureSetting = payload?.settings.flagSecureEnabled ?? true;
  useEffect(() => {
    void setAndroidFlagSecure(isUnlocked ? flagSecureSetting : true);
  }, [isUnlocked, flagSecureSetting]);

  // Clipboard countdown interval
  useEffect(() => {
    if (!clipboardTimer) return;
    const id = window.setInterval(() => {
      setClipboardTimer((prev) => {
        if (!prev) return null;
        if (prev.secondsLeft <= 1) {
          void clearClipboardNow();
          return null;
        }
        return { ...prev, secondsLeft: prev.secondsLeft - 1 };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [clipboardTimer, clearClipboardNow]);

  // Idle auto-lock tracker
  const autoLockMinutes = payload?.settings.autoLockMinutes ?? 5;
  useEffect(() => {
    if (!isUnlocked) return;
    const timeoutSeconds = autoLockMinutes * 60;
    lastActivityRef.current = Date.now();
    setIdleSecondsLeft(timeoutSeconds);

    const markActivity = () => {
      lastActivityRef.current = Date.now();
    };

    const events = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const;
    events.forEach((evt) =>
      window.addEventListener(evt, markActivity, { passive: true }),
    );

    const interval = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - lastActivityRef.current) / 1000);
      const remaining = Math.max(0, timeoutSeconds - elapsed);
      setIdleSecondsLeft(remaining);
      if (remaining === 0) {
        lockVault('Vault locked automatically after idle timeout.');
      }
    }, 1000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, markActivity));
      window.clearInterval(interval);
    };
  }, [isUnlocked, autoLockMinutes, lockVault]);

  // Visibility, window blur, and native Android lifecycle & hardware Back button defense
  const blurOnInactive = payload?.settings.blurOnInactive ?? true;
  const lockOnTabHide = payload?.settings.lockOnTabHide ?? false;
  useEffect(() => {
    const handleVisibility = () => {
      if (!isUnlocked) return;
      if (document.hidden) {
        if (lockOnTabHide) {
          lockVault('Vault locked automatically when moved to background.');
        } else if (blurOnInactive) {
          setPrivacyShieldOpen(true);
        }
      }
    };

    const handleBlur = () => {
      if (!isUnlocked) return;
      if (Date.now() < suppressBlurUntilRef.current) {
        return;
      }
      if (blurOnInactive && !document.hidden) {
        setPrivacyShieldOpen(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);

    const unsubscribeAndroid = subscribeAndroidAppEvents({
      onAppStateChange: (isActive) => {
        if (!isActive && isUnlocked) {
          if (lockOnTabHide) {
            lockVault('Vault locked automatically on Android background switch.');
          } else if (blurOnInactive) {
            setPrivacyShieldOpen(true);
          }
        }
      },
      onBackButton: () => {
        if (!isUnlocked) {
          void minimizeAndroidApp();
          return;
        }
        if (privacyShieldOpen) {
          setPrivacyShieldOpen(false);
          return;
        }
        if (editorState.open) {
          setEditorState({ open: false, item: null });
          return;
        }
        if (mobileDetailOpen) {
          setMobileDetailOpen(false);
          return;
        }
        if (activeTab !== 'vault') {
          setActiveTab('vault');
          return;
        }
        void minimizeAndroidApp();
      },
      onShortcut: (action) => {
        if (isUnlocked) {
          applyShortcutAction(action);
        } else {
          setPendingShortcut(action);
        }
      },
    });

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      unsubscribeAndroid();
    };
  }, [
    isUnlocked,
    blurOnInactive,
    lockOnTabHide,
    lockVault,
    privacyShieldOpen,
    editorState.open,
    mobileDetailOpen,
    activeTab,
    applyShortcutAction,
  ]);

  // Commit encrypted vault atomically on every mutation
  const persistPayload = useCallback(
    async (nextPayload: VaultPayload, keyOverride?: CryptoKey) => {
      const activeKey = keyOverride ?? vaultKey;
      if (!activeKey || !envelope) {
        throw new Error('Vault session is locked.');
      }
      const nextEnvelope = await encryptVaultPayload(
        nextPayload,
        activeKey,
        envelope.kdf.salt,
        envelope.kdf.iterations,
      );
      await saveEncryptedEnvelope(nextEnvelope);
      setEnvelope(nextEnvelope);
      setPayload(nextPayload);
    },
    [vaultKey, envelope],
  );

  // First-run vault creation (with optional BiometricPrompt + optional 6-Digit Quick PIN)
  const handleCreateVault = async (
    masterPassword: string,
    shouldEnrollBio: boolean,
    initialAutoLockMinutes: 1 | 3 | 5 | 15,
    initialQuickPin?: string,
  ) => {
    const created = await createInitialVault(masterPassword);
    let nextPayload: VaultPayload = {
      ...created.payload,
      settings: {
        ...created.payload.settings,
        autoLockMinutes: initialAutoLockMinutes,
      },
    };
    let nextEnvelope = await encryptVaultPayload(
      nextPayload,
      created.key,
      created.envelope.kdf.salt,
      created.envelope.kdf.iterations,
    );
    await saveEncryptedEnvelope(nextEnvelope);
    await saveBruteForceConfig(nextPayload.settings.maxFailedAttempts);
    await resetBruteForceState();

    if (initialQuickPin) {
      const pinMeta = await enrollQuickPin(
        initialQuickPin,
        masterPassword,
        nextEnvelope,
      );
      await saveQuickPinMetadata(pinMeta);
      setQuickPinMeta(pinMeta);
      nextPayload = {
        ...nextPayload,
        settings: {
          ...nextPayload.settings,
          quickPinEnabled: true,
        },
      };
    }

    if (shouldEnrollBio && biometricAvailable) {
      try {
        suppressNextBlur(60_000);
        const meta = await enrollDeviceBiometrics(masterPassword, nextEnvelope);
        await saveBiometricMetadata(meta);
        setBiometricMeta(meta);
        nextPayload = {
          ...nextPayload,
          settings: {
            ...nextPayload.settings,
            biometricEnabled: true,
          },
        };
      } catch {
        // Vault is still securely created even if user cancels optional biometric prompt
      } finally {
        suppressBlurUntilRef.current = 0;
      }
    }

    nextEnvelope = await encryptVaultPayload(
      nextPayload,
      created.key,
      nextEnvelope.kdf.salt,
      nextEnvelope.kdf.iterations,
    );
    await saveEncryptedEnvelope(nextEnvelope);

    setEnvelope(nextEnvelope);
    setVaultKey(created.key);
    setPayload(nextPayload);
    setBruteForceState(await loadBruteForceState());
    setLockStatusBanner(null);
  };

  // Master password unlock with brute-force backoff & auto-wipe enforcement
  const handleUnlockWithPassword = async (masterPassword: string) => {
    if (!envelope) throw new Error('No local vault found.');

    const saltBytes = base64ToBytes(envelope.kdf.salt);
    const derivedKey = await deriveMasterKey(
      masterPassword,
      saltBytes,
      envelope.kdf.iterations,
      false,
    );

    try {
      const decrypted = await decryptVaultEnvelope(envelope, derivedKey);
      await resetBruteForceState();
      const resetPin = await resetFailedPinAttempts();
      if (resetPin) setQuickPinMeta(resetPin);
      setBruteForceState(await loadBruteForceState());
      setVaultKey(derivedKey);
      setPayload(decrypted);
      setLockStatusBanner(null);
      if (decrypted.items.length > 0) {
        setSelectedItemId(decrypted.items[0].id);
      }
    } catch {
      const result = await recordFailedUnlockAttempt();
      if (result.shouldAutoWipe) {
        await clearDeviceBiometrics();
        await panicWipeStorage();
        setEnvelope(null);
        setBiometricMeta(null);
        setQuickPinMeta(null);
        setVaultKey(null);
        setPayload(null);
        setBruteForceState({
          failedAttempts: 0,
          lockoutUntil: 0,
          maxFailedAttempts: 10,
        });
        setLockStatusBanner(
          'Maximum failed attempts reached. Local vault was automatically wiped.',
        );
        throw new Error(
          'Maximum failed unlock attempts reached. Local vault was wiped for safety.',
        );
      }
      setBruteForceState(result.state);
      throw new Error('Incorrect Master Password. Local decryption failed.');
    }
  };

  // 6-Digit Quick PIN unlock (enforces both 3-try PIN cutoff and global brute-force protection)
  const handleUnlockWithQuickPin = async (pin: string) => {
    if (!envelope || !quickPinMeta) {
      throw new Error('Quick PIN is not configured on this device.');
    }
    try {
      const unwrappedKey = await unlockKeyWithQuickPin(pin, quickPinMeta);
      const decrypted = await decryptVaultEnvelope(envelope, unwrappedKey);
      await resetBruteForceState();
      const resetPin = await resetFailedPinAttempts();
      if (resetPin) setQuickPinMeta(resetPin);
      setBruteForceState(await loadBruteForceState());
      setVaultKey(unwrappedKey);
      setPayload(decrypted);
      setLockStatusBanner(null);
      if (decrypted.items.length > 0) {
        setSelectedItemId(decrypted.items[0].id);
      }
    } catch {
      const updatedPin = await recordFailedPinAttempt();
      if (updatedPin) setQuickPinMeta(updatedPin);
      const bfResult = await recordFailedUnlockAttempt();
      if (bfResult.shouldAutoWipe) {
        await clearDeviceBiometrics();
        await panicWipeStorage();
        setEnvelope(null);
        setBiometricMeta(null);
        setQuickPinMeta(null);
        setVaultKey(null);
        setPayload(null);
        setBruteForceState({
          failedAttempts: 0,
          lockoutUntil: 0,
          maxFailedAttempts: 10,
        });
        setLockStatusBanner(
          'Maximum failed attempts reached. Local vault was automatically wiped.',
        );
        throw new Error(
          'Maximum failed unlock attempts reached. Local vault was wiped for safety.',
        );
      }
      setBruteForceState(bfResult.state);
      if (updatedPin && updatedPin.failedPinAttempts >= MAX_QUICK_PIN_ATTEMPTS) {
        throw new Error(
          'Quick PIN locked after 3 failed tries. Use your Master Password to unlock.',
        );
      }
      const left = updatedPin
        ? Math.max(0, MAX_QUICK_PIN_ATTEMPTS - updatedPin.failedPinAttempts)
        : 0;
      throw new Error(
        `Incorrect 6-digit Quick PIN. ${left} ${left === 1 ? 'try' : 'tries'} left before Master Password is required.`,
      );
    }
  };

  // Biometric unlock (Native Android BiometricPrompt + Keystore OR WebAuthn)
  const handleUnlockWithBiometrics = useCallback(async () => {
    if (!envelope || !biometricMeta) {
      throw new Error('Biometrics are not enrolled on this device.');
    }
    const unwrappedKey = await unlockKeyWithBiometrics(biometricMeta);
    const decrypted = await decryptVaultEnvelope(envelope, unwrappedKey);
    await resetBruteForceState();
    const resetPin = await resetFailedPinAttempts();
    if (resetPin) setQuickPinMeta(resetPin);
    setBruteForceState(await loadBruteForceState());
    setVaultKey(unwrappedKey);
    setPayload(decrypted);
    setLockStatusBanner(null);
    if (decrypted.items.length > 0) {
      setSelectedItemId(decrypted.items[0].id);
    }
  }, [envelope, biometricMeta]);

  // Auto-trigger native Android BiometricPrompt once on launch if enrolled & enabled
  useEffect(() => {
    if (
      booting ||
      isUnlocked ||
      !envelope ||
      !biometricMeta ||
      !biometricAutoPromptPref ||
      !isNativeAndroidRuntime() ||
      autoPromptAttemptedRef.current ||
      bruteForceState.lockoutUntil > Date.now()
    ) {
      return;
    }
    autoPromptAttemptedRef.current = true;
    void handleUnlockWithBiometrics().catch(() => {
      // User cancelled or opted for Quick PIN / Master Password
    });
  }, [
    booting,
    isUnlocked,
    envelope,
    biometricMeta,
    biometricAutoPromptPref,
    bruteForceState.lockoutUntil,
    handleUnlockWithBiometrics,
  ]);

  // Import & verify encrypted .aegis backup
  const handleImportBackup = async (
    importedEnvelope: EncryptedVaultEnvelope,
    backupMasterPassword: string,
  ) => {
    const saltBytes = base64ToBytes(importedEnvelope.kdf.salt);
    const derivedKey = await deriveMasterKey(
      backupMasterPassword,
      saltBytes,
      importedEnvelope.kdf.iterations,
      false,
    );
    const decrypted = await decryptVaultEnvelope(importedEnvelope, derivedKey);

    const sanitizedPayload: VaultPayload = {
      ...decrypted,
      settings: {
        ...decrypted.settings,
        biometricEnabled: false,
        quickPinEnabled: false,
      },
    };
    const reEncryptedEnvelope = await encryptVaultPayload(
      sanitizedPayload,
      derivedKey,
      importedEnvelope.kdf.salt,
      importedEnvelope.kdf.iterations,
    );

    await clearDeviceBiometrics();
    await clearBiometricMetadata();
    await clearQuickPinMetadata();
    setBiometricMeta(null);
    setQuickPinMeta(null);
    await saveEncryptedEnvelope(reEncryptedEnvelope);
    await saveBruteForceConfig(sanitizedPayload.settings.maxFailedAttempts);
    await resetBruteForceState();

    setBruteForceState(await loadBruteForceState());
    setEnvelope(reEncryptedEnvelope);
    setVaultKey(derivedKey);
    setPayload(sanitizedPayload);
    setSelectedItemId(sanitizedPayload.items[0]?.id ?? null);
    setLockStatusBanner(null);
    setActiveTab('vault');
  };

  // Emergency panic wipe
  const handlePanicWipe = async () => {
    await clearClipboardNow();
    await clearDeviceBiometrics();
    await panicWipeStorage();
    setEnvelope(null);
    setBiometricMeta(null);
    setQuickPinMeta(null);
    setVaultKey(null);
    setPayload(null);
    setSelectedItemId(null);
    setMobileDetailOpen(false);
    setEditorState({ open: false, item: null });
    setPrivacyShieldOpen(false);
    setBruteForceState({
      failedAttempts: 0,
      lockoutUntil: 0,
      maxFailedAttempts: 10,
    });
    setLockStatusBanner('Panic wipe complete. All local vault data was destroyed.');
  };

  // Vault item CRUD
  const handleSaveItem = async (savedItem: VaultItem) => {
    if (!payload) return;
    const exists = payload.items.some((it) => it.id === savedItem.id);
    const nextItems = exists
      ? payload.items.map((it) => (it.id === savedItem.id ? savedItem : it))
      : [savedItem, ...payload.items];
    await persistPayload({
      ...payload,
      items: nextItems,
    });
    void triggerHaptic('success', hapticsEnabled);
    setSelectedItemId(savedItem.id);
    setEditorState({ open: false, item: null });
    setActiveTab('vault');
  };

  const handleDeleteItem = async (itemId: string) => {
    if (!payload) return;
    const nextItems = payload.items.filter((it) => it.id !== itemId);
    await persistPayload({
      ...payload,
      items: nextItems,
    });
    void triggerHaptic('warning', hapticsEnabled);
    setSelectedItemId(nextItems[0]?.id ?? null);
    setMobileDetailOpen(false);
  };

  const handleToggleFavorite = async (item: VaultItem) => {
    if (!payload) return;
    void triggerHaptic('selection', hapticsEnabled);
    const nextItems = payload.items.map((it) =>
      it.id === item.id ? { ...it, favorite: !it.favorite } : it,
    );
    await persistPayload({
      ...payload,
      items: nextItems,
    });
  };

  // Copy secret with Android 13+ EXTRA_IS_SENSITIVE masking & auto-clear countdown
  const handleCopySecret = async (value: string, label: string) => {
    if (!value) return;
    const seconds = payload?.settings.clipboardClearSeconds ?? 30;
    const result = await copySensitiveToClipboard(value, label, seconds);
    if (result.copied) {
      void triggerHaptic('tap', hapticsEnabled);
      setClipboardTimer({
        label,
        secondsLeft: seconds,
        maskedNative: result.maskedNative,
      });
    }
  };

  // Settings updates
  const handleUpdateSettings = async (partial: Partial<VaultSettings>) => {
    if (!payload) return;
    const nextSettings: VaultSettings = {
      ...payload.settings,
      ...partial,
    };
    await persistPayload({
      ...payload,
      settings: nextSettings,
    });
    if (partial.flagSecureEnabled !== undefined) {
      const applied = await setAndroidFlagSecure(partial.flagSecureEnabled);
      setAndroidCaps((prev) => ({ ...prev, flagSecureActive: applied }));
    }
    if (partial.biometricAutoPrompt !== undefined) {
      await saveBiometricAutoPromptPref(partial.biometricAutoPrompt);
      setBiometricAutoPromptPref(partial.biometricAutoPrompt);
    }
    if (partial.maxFailedAttempts !== undefined) {
      await saveBruteForceConfig(partial.maxFailedAttempts);
      setBruteForceState(await loadBruteForceState());
    }
  };

  const handleEnrollBiometrics = async (masterPassword: string) => {
    if (!envelope || !payload) return;
    const saltBytes = base64ToBytes(envelope.kdf.salt);
    const verifyKey = await deriveMasterKey(
      masterPassword,
      saltBytes,
      envelope.kdf.iterations,
      false,
    );
    try {
      await decryptVaultEnvelope(envelope, verifyKey);
    } catch {
      throw new Error('Incorrect Master Password. Biometric enrollment aborted.');
    }

    suppressNextBlur(60_000);
    try {
      const meta = await enrollDeviceBiometrics(masterPassword, envelope);
      await saveBiometricMetadata(meta);
      setBiometricMeta(meta);
      await persistPayload({
        ...payload,
        settings: {
          ...payload.settings,
          biometricEnabled: true,
        },
      });
    } finally {
      suppressBlurUntilRef.current = 0;
    }
  };

  const handleDisableBiometrics = async () => {
    await clearDeviceBiometrics();
    await clearBiometricMetadata();
    setBiometricMeta(null);
    if (payload) {
      await persistPayload({
        ...payload,
        settings: {
          ...payload.settings,
          biometricEnabled: false,
        },
      });
    }
  };

  const handleEnrollQuickPin = async (masterPassword: string, pin: string) => {
    if (!envelope || !payload) return;
    const saltBytes = base64ToBytes(envelope.kdf.salt);
    const verifyKey = await deriveMasterKey(
      masterPassword,
      saltBytes,
      envelope.kdf.iterations,
      false,
    );
    try {
      await decryptVaultEnvelope(envelope, verifyKey);
    } catch {
      throw new Error('Incorrect Master Password. Quick PIN enrollment aborted.');
    }

    const pinMeta = await enrollQuickPin(pin, masterPassword, envelope);
    await saveQuickPinMetadata(pinMeta);
    setQuickPinMeta(pinMeta);
    await persistPayload({
      ...payload,
      settings: {
        ...payload.settings,
        quickPinEnabled: true,
      },
    });
  };

  const handleDisableQuickPin = async () => {
    await clearQuickPinMetadata();
    setQuickPinMeta(null);
    if (payload) {
      await persistPayload({
        ...payload,
        settings: {
          ...payload.settings,
          quickPinEnabled: false,
        },
      });
    }
  };

  const handleRotateMasterPassword = async (
    currentPassword: string,
    newPassword: string,
  ) => {
    if (!envelope || !payload) return;
    const saltBytes = base64ToBytes(envelope.kdf.salt);
    const verifyKey = await deriveMasterKey(
      currentPassword,
      saltBytes,
      envelope.kdf.iterations,
      false,
    );
    try {
      await decryptVaultEnvelope(envelope, verifyKey);
    } catch {
      throw new Error('Current Master Password is incorrect.');
    }

    const rotatedPayload: VaultPayload = {
      ...payload,
      settings: {
        ...payload.settings,
        biometricEnabled: false,
        quickPinEnabled: false,
      },
    };
    const rotated = await rotateMasterPassword(rotatedPayload, newPassword);
    await saveEncryptedEnvelope(rotated.envelope);
    await clearDeviceBiometrics();
    await clearBiometricMetadata();
    await clearQuickPinMetadata();
    setBiometricMeta(null);
    setQuickPinMeta(null);
    setEnvelope(rotated.envelope);
    setVaultKey(rotated.key);
    setPayload(rotatedPayload);
  };

  const handleCreateLoginFromGenerator = (generatedPassword: string) => {
    void triggerHaptic('selection', hapticsEnabled);
    setEditorState({
      open: true,
      item: null,
      defaultCategory: 'login',
      prefillPassword: generatedPassword,
    });
  };

  const handleFixAuditItem = (itemId: string) => {
    if (!payload) return;
    const target = payload.items.find((it) => it.id === itemId);
    if (!target) return;
    void triggerHaptic('selection', hapticsEnabled);
    setSelectedItemId(target.id);
    setActiveTab('vault');
    setEditorState({ open: true, item: target });
  };

  const selectedItem = useMemo(
    () => payload?.items.find((it) => it.id === selectedItemId) ?? null,
    [payload, selectedItemId],
  );

  const auditCriticalCount = useMemo(() => {
    if (!payload) return 0;
    return runOfflineVaultAudit(payload.items).criticalCount;
  }, [payload]);

  if (booting) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#F6F7F9] text-sm font-medium text-[#475569]">
        Loading local encrypted store...
      </div>
    );
  }

  if (!isUnlocked) {
    return (
      <LockScreen
        hasExistingVault={envelope !== null}
        bruteForceState={bruteForceState}
        biometricAvailable={biometricAvailable}
        biometricMeta={biometricMeta}
        quickPinMeta={quickPinMeta}
        pendingShortcut={pendingShortcut}
        statusBanner={lockStatusBanner}
        onCreateVault={handleCreateVault}
        onUnlockWithPassword={handleUnlockWithPassword}
        onUnlockWithBiometrics={handleUnlockWithBiometrics}
        onUnlockWithQuickPin={handleUnlockWithQuickPin}
        onImportBackup={handleImportBackup}
        onPanicWipe={handlePanicWipe}
      />
    );
  }

  const navItems: {
    id: AppTab;
    label: string;
    icon: React.FC<{ className?: string }>;
    alertCount?: number;
  }[] = [
    { id: 'vault', label: 'Vault', icon: KeyRound },
    { id: 'generator', label: 'Generator', icon: Sparkles },
    {
      id: 'audit',
      label: 'Audit',
      icon: ShieldAlert,
      alertCount: auditCriticalCount,
    },
    { id: 'security', label: 'Security', icon: Settings },
  ];

  const idleMins = Math.floor(idleSecondsLeft / 60);
  const idleSecs = String(idleSecondsLeft % 60).padStart(2, '0');

  return (
    <div className="flex h-dvh flex-col bg-[#F6F7F9] text-[#0F172A] lg:flex-row">
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-[#E2E6EC] lg:bg-white">
        <div className="p-5">
          <div className="flex items-center gap-2.5">
            <img
              src="/icon.svg"
              alt="Aegis Vault emblem"
              className="h-8 w-8 rounded-lg"
            />
            <span className="text-base font-bold tracking-tight text-[#0F172A]">
              Aegis Vault
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              void triggerHaptic('tap', hapticsEnabled);
              setEditorState({
                open: true,
                item: null,
                defaultCategory:
                  activeFilter !== 'all' && activeFilter !== 'favorites'
                    ? activeFilter
                    : 'login',
              });
            }}
            className="mt-6 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C8102E] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#A50D26]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New Entry</span>
          </button>

          <nav className="mt-6 space-y-1" aria-label="Primary vault navigation">
            {navItems.map(({ id, label, icon: Icon, alertCount }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`flex min-h-[44px] w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors ${
                    active
                      ? 'bg-[#0F172A] text-white'
                      : 'text-[#475569] hover:bg-[#F6F7F9] hover:text-[#0F172A]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    <span>{label}</span>
                  </span>
                  {alertCount !== undefined && alertCount > 0 && (
                    <span
                      className={`font-mono text-xs tabular-nums ${
                        active ? 'text-white/90' : 'text-[#C8102E]'
                      }`}
                    >
                      {alertCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2.5 border-t border-[#E2E6EC] p-5">
          <div className="flex items-center justify-between text-xs text-[#475569] tabular-nums">
            <span>Auto-lock in</span>
            <span className="font-mono font-semibold text-[#0F172A]">
              {idleMins}:{idleSecs}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setPrivacyShieldOpen(true)}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#E2E6EC] bg-white px-2.5 text-xs font-semibold text-[#475569] hover:bg-[#F6F7F9] hover:text-[#0F172A]"
            >
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Shield</span>
            </button>
            <button
              type="button"
              onClick={() => lockVault('Vault locked manually.')}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#E2E6EC] bg-white px-2.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F6F7F9]"
            >
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Lock</span>
            </button>
          </div>

          {!androidCaps.isNativeAndroid && <PWAInstallButton compact />}

          {!isOnline && (
            <div className="flex items-center gap-1.5 pt-1 text-[11px] font-medium text-[#047857]">
              <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Offline Custody Active</span>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Android Material 3 Compact Top App Bar (52px — strictly inside 15% mobile sticky cap with bottom nav) */}
      <header className="sticky top-0 z-30 flex h-[52px] shrink-0 items-center justify-between border-b border-[#E2E6EC] bg-white/95 px-4 pt-safe backdrop-blur-md lg:hidden">
        <div className="flex min-w-0 items-center gap-2.5 whitespace-nowrap">
          <img
            src="/icon.svg"
            alt="Aegis Vault emblem"
            className="h-6 w-6 shrink-0 rounded-md"
          />
          <span className="truncate text-sm font-bold tracking-tight text-[#0F172A]">
            {TAB_TITLES[activeTab]}
          </span>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              void triggerHaptic('selection', hapticsEnabled);
              setPrivacyShieldOpen(true);
            }}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#475569] hover:bg-[#F6F7F9] active:scale-95"
            aria-label="Activate privacy screen shield"
          >
            <EyeOff className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              void triggerHaptic('heavy', hapticsEnabled);
              lockVault('Vault locked manually.');
            }}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#0F172A] hover:bg-[#F6F7F9] active:scale-95"
            aria-label="Lock vault immediately"
          >
            <Lock className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Content Stage */}
      <main
        className={`relative flex-1 pb-[68px] lg:pb-0 ${
          activeTab === 'vault' ? 'overflow-hidden' : 'overflow-y-auto'
        }`}
      >
        {activeTab === 'vault' && (
          <div className="grid h-full grid-cols-1 overflow-hidden lg:grid-cols-12">
            {/* Vault Item List */}
            <div className="h-full overflow-hidden border-r border-[#E2E6EC] lg:col-span-5 xl:col-span-4">
              <VaultList
                items={payload.items}
                selectedItemId={selectedItemId}
                searchQuery={searchQuery}
                activeFilter={activeFilter}
                hapticsEnabled={hapticsEnabled}
                onSearchChange={setSearchQuery}
                onFilterChange={setActiveFilter}
                onSelectItem={(item) => {
                  setSelectedItemId(item.id);
                  setMobileDetailOpen(true);
                }}
                onCreateNew={(cat) =>
                  setEditorState({
                    open: true,
                    item: null,
                    defaultCategory: cat ?? 'login',
                  })
                }
                onPullToLock={() =>
                  lockVault('Vault locked via pull-to-lock gesture.')
                }
              />
            </div>

            {/* Desktop Right-Hand Detail Inspector */}
            <div className="hidden h-full overflow-hidden bg-white lg:col-span-7 lg:block xl:col-span-8">
              {selectedItem ? (
                <ItemDetail
                  item={selectedItem}
                  hapticsEnabled={hapticsEnabled}
                  onEdit={(it) => setEditorState({ open: true, item: it })}
                  onDelete={handleDeleteItem}
                  onToggleFavorite={handleToggleFavorite}
                  onCopySecret={handleCopySecret}
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center px-8 text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#E2E6EC] bg-[#F6F7F9] text-[#475569]">
                    <Shield className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <h2 className="mt-4 text-base font-bold text-[#0F172A]">
                    Select a vault entry to inspect
                  </h2>
                  <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[#475569]">
                    All fields remain sealed until unlocked in memory. Sensitive values stay excluded from the page DOM until you tap Reveal.
                  </p>
                </div>
              )}
            </div>

            {/* Mobile Android Material 3 Extended FAB */}
            <button
              type="button"
              onClick={() => {
                void triggerHaptic('tap', hapticsEnabled);
                setEditorState({
                  open: true,
                  item: null,
                  defaultCategory:
                    activeFilter !== 'all' && activeFilter !== 'favorites'
                      ? activeFilter
                      : 'login',
                });
              }}
              className="fixed bottom-[78px] right-4 z-30 inline-flex h-13 items-center gap-2 rounded-2xl bg-[#C8102E] px-4.5 text-xs font-semibold text-white shadow-lg shadow-[#0F172A]/20 transition-transform duration-150 active:scale-95 lg:hidden"
              aria-label="Add new encrypted vault entry"
            >
              <Plus className="h-4.5 w-4.5" aria-hidden="true" />
              <span className="whitespace-nowrap">New Entry</span>
            </button>
          </div>
        )}

        {activeTab === 'generator' && (
          <PasswordGenerator
            onCopySecret={handleCopySecret}
            onCreateLoginWithPassword={handleCreateLoginFromGenerator}
          />
        )}

        {activeTab === 'audit' && (
          <SecurityAudit
            items={payload.items}
            onFixItem={handleFixAuditItem}
          />
        )}

        {activeTab === 'security' && (
          <SecuritySettings
            settings={payload.settings}
            envelope={envelope}
            biometricAvailable={biometricAvailable}
            biometricMeta={biometricMeta}
            quickPinMeta={quickPinMeta}
            androidCapabilities={androidCaps}
            itemCount={payload.items.length}
            onBeforeNativeDialog={() => suppressNextBlur(25_000)}
            onUpdateSettings={handleUpdateSettings}
            onEnrollBiometrics={handleEnrollBiometrics}
            onDisableBiometrics={handleDisableBiometrics}
            onEnrollQuickPin={handleEnrollQuickPin}
            onDisableQuickPin={handleDisableQuickPin}
            onRotateMasterPassword={handleRotateMasterPassword}
            onImportBackup={handleImportBackup}
            onTriggerShortcutAction={applyShortcutAction}
            onCopyText={handleCopySecret}
            onPanicWipe={handlePanicWipe}
          />
        )}
      </main>

      {/* Mobile Material 3 Modal Bottom Sheet Item Inspector */}
      {mobileDetailOpen && selectedItem && activeTab === 'vault' && (
        <div
          className="fixed inset-0 z-40 flex flex-col justify-end bg-[#0F172A]/45 backdrop-blur-xs lg:hidden"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setMobileDetailOpen(false);
            }
          }}
        >
          <div className="m3-sheet-enter flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl pb-safe">
            <button
              type="button"
              onClick={() => setMobileDetailOpen(false)}
              className="mx-auto flex w-full justify-center py-2.5"
              aria-label="Close item sheet"
            >
              <span className="h-1.5 w-10 rounded-full bg-[#CBD5E1]" />
            </button>
            <div className="flex-1 overflow-hidden">
              <ItemDetail
                item={selectedItem}
                hapticsEnabled={hapticsEnabled}
                onEdit={(it) => {
                  setMobileDetailOpen(false);
                  setEditorState({ open: true, item: it });
                }}
                onDelete={handleDeleteItem}
                onToggleFavorite={handleToggleFavorite}
                onCopySecret={handleCopySecret}
                onCloseMobile={() => setMobileDetailOpen(false)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Mobile Material 3 Bottom Navigation Bar (62px — tonal active indicator capsules) */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-[#E2E6EC] bg-white/95 backdrop-blur-md pb-safe lg:hidden"
        aria-label="Mobile vault navigation"
      >
        <div className="grid h-[62px] grid-cols-4 items-center px-2">
          {navItems.map(({ id, label, icon: Icon, alertCount }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  void triggerHaptic('selection', hapticsEnabled);
                  setActiveTab(id);
                  setMobileDetailOpen(false);
                }}
                className="flex h-full flex-col items-center justify-center gap-0.5 transition-colors"
                aria-current={active ? 'page' : undefined}
              >
                <span
                  className={`flex h-7 w-14 items-center justify-center rounded-full transition-colors ${
                    active
                      ? 'bg-[#C8102E]/12 text-[#C8102E]'
                      : 'text-[#475569]'
                  }`}
                >
                  <Icon className="h-[19px] w-[19px]" aria-hidden="true" />
                </span>
                <span
                  className={`text-[10px] tracking-tight whitespace-nowrap ${
                    active
                      ? 'font-bold text-[#0F172A]'
                      : 'font-medium text-[#475569]'
                  }`}
                >
                  {label}
                  {alertCount !== undefined && alertCount > 0
                    ? ` (${alertCount})`
                    : ''}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Material 3 Floating Clipboard Auto-Clear Countdown Snackbar */}
      {clipboardTimer && (
        <div
          role="status"
          className="fixed bottom-[78px] left-4 right-4 z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl border border-[#0F172A] bg-[#0F172A] px-4 py-3 text-xs text-white shadow-lg lg:bottom-5 lg:left-auto lg:right-6"
        >
          <div className="min-w-0 truncate">
            <span className="font-semibold">{clipboardTimer.label} copied</span>
            {clipboardTimer.maskedNative && (
              <span className="ml-1.5 text-white/75">· Masked</span>
            )}
            <span className="ml-1.5 font-mono text-white/85 tabular-nums">
              · Clears in {clipboardTimer.secondsLeft}s
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              void triggerHaptic('selection', hapticsEnabled);
              void clearClipboardNow();
            }}
            className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg bg-white/15 px-2.5 text-[11px] font-semibold text-white hover:bg-white/25"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>
      )}

      {/* Item Create / Edit Sheet */}
      {editorState.open && (
        <ItemEditor
          existingItem={editorState.item}
          defaultCategory={editorState.defaultCategory}
          prefillPassword={editorState.prefillPassword}
          onSave={handleSaveItem}
          onCancel={() => setEditorState({ open: false, item: null })}
        />
      )}

      {/* Full-Viewport Privacy Curtain */}
      <PrivacyCurtain
        visible={privacyShieldOpen}
        onDismiss={() => setPrivacyShieldOpen(false)}
        onLockNow={() => lockVault('Vault locked from privacy shield.')}
      />
    </div>
  );
}
