import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Fingerprint,
  Grid3X3,
  KeyRound,
  Lock,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  WifiOff,
} from 'lucide-react';
import type {
  AndroidShortcutAction,
  BiometricMetadata,
  BruteForceState,
  EncryptedVaultEnvelope,
  QuickPinMetadata,
} from '../types/vault';
import {
  DEFAULT_GENERATOR_OPTIONS,
  evaluatePasswordStrength,
  generateSecret,
} from '../lib/passwordUtils';
import { validateEncryptedEnvelope } from '../lib/crypto';
import { isValidQuickPin, MAX_QUICK_PIN_ATTEMPTS } from '../lib/quickPin';
import {
  isNativeAndroidRuntime,
  triggerHaptic,
} from '../lib/androidBridge';
import { PWAInstallButton } from './PWAInstallButton';
import { QuickPinPad } from './QuickPinPad';

interface LockScreenProps {
  hasExistingVault: boolean;
  bruteForceState: BruteForceState;
  biometricAvailable: boolean;
  biometricMeta: BiometricMetadata | null;
  quickPinMeta: QuickPinMetadata | null;
  pendingShortcut: AndroidShortcutAction | null;
  statusBanner: string | null;
  onCreateVault: (
    masterPassword: string,
    enrollBiometrics: boolean,
    initialAutoLockMinutes: 1 | 3 | 5 | 15,
    initialQuickPin?: string,
  ) => Promise<void>;
  onUnlockWithPassword: (masterPassword: string) => Promise<void>;
  onUnlockWithBiometrics: () => Promise<void>;
  onUnlockWithQuickPin: (pin: string) => Promise<void>;
  onImportBackup: (
    envelope: EncryptedVaultEnvelope,
    masterPassword: string,
  ) => Promise<void>;
  onPanicWipe: () => Promise<void>;
}

const SHORTCUT_LABELS: Record<AndroidShortcutAction, string> = {
  'new-login': 'New Login Entry',
  generator: 'Password Generator',
  audit: 'Offline Security Audit',
  lock: 'Lock Vault',
};

export const LockScreen: React.FC<LockScreenProps> = ({
  hasExistingVault,
  bruteForceState,
  biometricAvailable,
  biometricMeta,
  quickPinMeta,
  pendingShortcut,
  statusBanner,
  onCreateVault,
  onUnlockWithPassword,
  onUnlockWithBiometrics,
  onUnlockWithQuickPin,
  onImportBackup,
  onPanicWipe,
}) => {
  const isNativeAndroid = isNativeAndroidRuntime();
  const isPinLockedOut =
    quickPinMeta !== null &&
    quickPinMeta.failedPinAttempts >= MAX_QUICK_PIN_ATTEMPTS;
  const canUseQuickPin =
    hasExistingVault && quickPinMeta !== null && !isPinLockedOut;

  const [unlockMethod, setUnlockMethod] = useState<'pin' | 'password'>(() =>
    canUseQuickPin ? 'pin' : 'password',
  );
  const [pinErrorCount, setPinErrorCount] = useState(0);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [ackZeroKnowledge, setAckZeroKnowledge] = useState(false);
  const [enrollBio, setEnrollBio] = useState(false);
  const [enableInitialPin, setEnableInitialPin] = useState(false);
  const [initialPin, setInitialPin] = useState('');
  const [confirmInitialPin, setConfirmInitialPin] = useState('');
  const [initialAutoLock, setInitialAutoLock] = useState<1 | 3 | 5 | 15>(5);
  const [submitting, setSubmitting] = useState(false);
  const [bioLoading, setBioLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Import backup modal state (available on first-run setup)
  const [pendingBackup, setPendingBackup] =
    useState<EncryptedVaultEnvelope | null>(null);
  const [backupPassword, setBackupPassword] = useState('');
  const [backupModalError, setBackupModalError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Panic wipe confirmation modal state
  const [showWipeModal, setShowWipeModal] = useState(false);
  const [wipeInput, setWipeInput] = useState('');

  const lockoutRemainingMs = Math.max(0, bruteForceState.lockoutUntil - now);
  const isLockedOut = lockoutRemainingMs > 0;
  const lockoutSeconds = Math.ceil(lockoutRemainingMs / 1000);

  // Keep unlock method synced when Quick PIN becomes locked or available
  useEffect(() => {
    if (!canUseQuickPin && unlockMethod === 'pin') {
      setUnlockMethod('password');
    } else if (canUseQuickPin && hasExistingVault && !password) {
      setUnlockMethod('pin');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canUseQuickPin, hasExistingVault]);

  useEffect(() => {
    if (!isLockedOut) return;
    const interval = window.setInterval(() => {
      setNow(Date.now());
    }, 500);
    return () => window.clearInterval(interval);
  }, [isLockedOut]);

  const strength = evaluatePasswordStrength(password);

  const handleGenerateMasterPassphrase = () => {
    void triggerHaptic('selection', true);
    const suggested = generateSecret({
      ...DEFAULT_GENERATOR_OPTIONS,
      mode: 'passphrase',
      wordCount: 5,
      separator: '-',
      capitalizeWords: true,
      includeWordNumber: true,
    });
    setPassword(suggested);
    setConfirmPassword(suggested);
    setShowPassword(true);
    setError(null);
  };

  const handleQuickPinSubmit = async (pin: string) => {
    if (isLockedOut || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await onUnlockWithQuickPin(pin);
      void triggerHaptic('success', true);
    } catch (err) {
      void triggerHaptic('error', true);
      setPinErrorCount((c) => c + 1);
      setError(
        err instanceof Error
          ? err.message
          : 'Incorrect 6-digit Quick PIN.',
      );
      setNow(Date.now());
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (hasExistingVault) {
      if (isLockedOut) return;
      if (!password) {
        setError('Enter your Master Password to decrypt the local vault.');
        return;
      }
      setSubmitting(true);
      try {
        await onUnlockWithPassword(password);
        void triggerHaptic('success', true);
        setPassword('');
      } catch (err) {
        void triggerHaptic('error', true);
        setError(
          err instanceof Error
            ? err.message
            : 'Incorrect Master Password. Decryption failed.',
        );
        setPassword('');
        setNow(Date.now());
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // First-run creation validation
    if (password.length < 10) {
      setError('Master Password must be at least 10 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Master Password entries do not match.');
      return;
    }
    if (enableInitialPin) {
      if (!isValidQuickPin(initialPin)) {
        setError('Quick PIN must be exactly 6 numeric digits.');
        return;
      }
      if (initialPin !== confirmInitialPin) {
        setError('Quick PIN confirmation does not match.');
        return;
      }
    }
    if (!ackZeroKnowledge) {
      setError(
        'Please confirm you understand there is no server-side password recovery.',
      );
      return;
    }

    setSubmitting(true);
    try {
      await onCreateVault(
        password,
        enrollBio && biometricAvailable,
        initialAutoLock,
        enableInitialPin ? initialPin : undefined,
      );
      void triggerHaptic('success', true);
      setPassword('');
      setConfirmPassword('');
      setInitialPin('');
      setConfirmInitialPin('');
    } catch (err) {
      void triggerHaptic('error', true);
      setError(
        err instanceof Error ? err.message : 'Unable to initialize local vault.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleBiometricClick = async () => {
    if (isLockedOut || bioLoading || submitting) return;
    setError(null);
    setBioLoading(true);
    try {
      await onUnlockWithBiometrics();
      void triggerHaptic('success', true);
    } catch (err) {
      void triggerHaptic('warning', true);
      setError(
        err instanceof Error ? err.message : 'Biometric unlock could not complete.',
      );
    } finally {
      setBioLoading(false);
    }
  };

  const handleBackupFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      if (!validateEncryptedEnvelope(parsed)) {
        setError('Selected file is not a valid Aegis Vault encrypted backup.');
        return;
      }
      setPendingBackup(parsed);
      setBackupPassword('');
      setBackupModalError(null);
    } catch {
      setError('Could not read the selected backup file.');
    }
  };

  const handleConfirmBackupImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingBackup || !backupPassword) return;
    setSubmitting(true);
    setBackupModalError(null);
    try {
      await onImportBackup(pendingBackup, backupPassword);
      void triggerHaptic('success', true);
      setPendingBackup(null);
      setBackupPassword('');
      setBackupModalError(null);
    } catch (err) {
      void triggerHaptic('error', true);
      setBackupModalError(
        err instanceof Error
          ? err.message
          : 'Could not decrypt backup. Verify the backup Master Password.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmPanicWipe = async () => {
    if (wipeInput.trim().toUpperCase() !== 'WIPE') return;
    setSubmitting(true);
    try {
      void triggerHaptic('heavy', true);
      await onPanicWipe();
      setShowWipeModal(false);
      setWipeInput('');
      setPassword('');
      setError(null);
    } finally {
      setSubmitting(false);
    }
  };

  const attemptsRemaining =
    bruteForceState.maxFailedAttempts > 0
      ? Math.max(
          0,
          bruteForceState.maxFailedAttempts - bruteForceState.failedAttempts,
        )
      : null;

  const pinAttemptsLeft = quickPinMeta
    ? Math.max(0, MAX_QUICK_PIN_ATTEMPTS - quickPinMeta.failedPinAttempts)
    : 0;

  return (
    <div className="min-h-dvh bg-[#F6F7F9] text-[#0F172A] flex flex-col pt-safe pb-safe">
      {/* Minimal Swiss + Android Material 3 Top App Bar */}
      <header className="w-full border-b border-[#E2E6EC] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-[52px] max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <img
              src="/icon.svg"
              alt="Aegis Vault emblem"
              className="h-7 w-7 rounded-lg"
            />
            <span className="text-base font-bold tracking-tight text-[#0F172A]">
              Aegis Vault
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] whitespace-nowrap">
              {isNativeAndroid ? (
                <>
                  <Smartphone className="h-3.5 w-3.5 text-[#047857]" aria-hidden="true" />
                  Android Air-Gapped Custody
                </>
              ) : (
                <>
                  <WifiOff className="h-3.5 w-3.5 text-[#047857]" aria-hidden="true" />
                  Air-Gapped Local Storage
                </>
              )}
            </span>
            {!isNativeAndroid && <PWAInstallButton compact />}
          </div>
        </div>
      </header>

      {/* Main Split / Responsive Mobile-First Stage */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-4 py-6 sm:px-6 lg:py-12">
        <div className="grid w-full grid-cols-1 items-stretch gap-8 lg:grid-cols-12">
          {/* Left Architectural Context Column (Desktop) */}
          <section className="hidden lg:col-span-5 lg:flex lg:flex-col lg:justify-between rounded-3xl border border-[#E2E6EC] bg-white p-10">
            <div>
              <p className="text-xs font-semibold tracking-wider text-[#C8102E]">
                Dedicated Android Zero-Knowledge Vault
              </p>
              <h1
                className="mt-4 text-3xl font-bold leading-tight tracking-tight text-[#0F172A]"
                style={{ textWrap: 'balance' }}
              >
                Swiss-grade offline custody built for Android security.
              </h1>
              <p className="mt-4 text-sm leading-relaxed text-[#475569]">
                Every login, payment card, recovery phrase, and document is sealed locally with authenticated AES-256-GCM encryption. Zero network permissions, zero telemetry, zero cloud attack surface.
              </p>

              <div className="mt-8 space-y-5 border-t border-[#E2E6EC] pt-8">
                <div>
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    Zero-Internet Manifest &amp; FLAG_SECURE
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                    Strips Android network permissions at the OS manifest level and blocks screenshots, screen recording, and Recents previews automatically.
                  </p>
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    BiometricPrompt &amp; 6-Digit Quick PIN
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                    Hardware-backed Android Keystore biometrics paired with an optional PBKDF2-wrapped 6-digit Quick PIN and 600,000-round Master Password.
                  </p>
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    Masked Clipboard, Haptics &amp; Shortcuts
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                    Android 13+ sensitive clipboard redaction with auto-wipe countdown, tactile haptics, pull-to-lock, and launcher quick actions.
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-8 border-t border-[#E2E6EC] pt-5 text-xs text-[#475569]">
              AES-256-GCM · PBKDF2-SHA256 · Zero Network Permissions
            </div>
          </section>

          {/* Right Vault Gate / Initialization Surface */}
          <section className="lg:col-span-7 flex flex-col justify-center rounded-3xl border border-[#E2E6EC] bg-white p-6 sm:p-10">
            <div className="mx-auto w-full max-w-md">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#0F172A] text-white shrink-0">
                  {hasExistingVault ? (
                    <Lock className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <KeyRound className="h-5 w-5" aria-hidden="true" />
                  )}
                </div>
                <div>
                  <h1
                    className="text-xl font-bold tracking-tight text-[#0F172A] sm:text-2xl"
                    style={{ textWrap: 'balance' }}
                  >
                    {hasExistingVault ? 'Unlock Your Vault' : 'Initialize Local Vault'}
                  </h1>
                  <p className="text-xs text-[#475569]">
                    {hasExistingVault
                      ? 'AES-256-GCM encrypted · Stored only on this device'
                      : 'Create your Master Password to seal your offline Android vault'}
                  </p>
                </div>
              </div>

              {pendingShortcut && hasExistingVault && (
                <p className="mt-4 text-xs font-medium text-[#475569]">
                  Launcher shortcut queued · Opening{' '}
                  <span className="font-semibold text-[#0F172A]">
                    {SHORTCUT_LABELS[pendingShortcut]}
                  </span>{' '}
                  after unlock
                </p>
              )}

              {statusBanner && (
                <div
                  role="status"
                  className="mt-5 rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 py-3 text-xs font-medium text-[#0F172A]"
                >
                  {statusBanner}
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#C8102E]/25 bg-[#C8102E]/5 px-4 py-3 text-xs font-medium text-[#C8102E]"
                >
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{error}</span>
                </div>
              )}

              {hasExistingVault && isPinLockedOut && (
                <div
                  role="status"
                  className="mt-4 rounded-xl border border-[#B45309]/30 bg-[#B45309]/5 px-4 py-3 text-xs text-[#B45309]"
                >
                  Quick PIN locked after {MAX_QUICK_PIN_ATTEMPTS} failed tries. Unlock with your Master Password to re-enable PIN access.
                </div>
              )}

              {hasExistingVault && isLockedOut && (
                <div
                  role="alert"
                  className="mt-5 rounded-xl border border-[#B45309]/30 bg-[#B45309]/5 px-4 py-3.5 text-xs text-[#B45309]"
                >
                  <p className="font-semibold">
                    Brute-Force Protection Delay Active
                  </p>
                  <p className="mt-1 tabular-nums">
                    Retry locked for{' '}
                    <span className="font-mono font-semibold">
                      {Math.floor(lockoutSeconds / 60)}:
                      {String(lockoutSeconds % 60).padStart(2, '0')}
                    </span>{' '}
                    after {bruteForceState.failedAttempts} failed attempts.
                  </p>
                </div>
              )}

              {/* Unlock Mode Switcher (Quick PIN vs Master Password) */}
              {hasExistingVault && canUseQuickPin && (
                <div
                  className="mt-6 grid grid-cols-2 gap-1 rounded-xl bg-[#F6F7F9] p-1"
                  role="tablist"
                  aria-label="Unlock method"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={unlockMethod === 'pin'}
                    onClick={() => {
                      void triggerHaptic('selection', true);
                      setUnlockMethod('pin');
                      setError(null);
                    }}
                    className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      unlockMethod === 'pin'
                        ? 'bg-white text-[#0F172A] shadow-xs'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    <Grid3X3 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>6-Digit PIN</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={unlockMethod === 'password'}
                    onClick={() => {
                      void triggerHaptic('selection', true);
                      setUnlockMethod('password');
                      setError(null);
                    }}
                    className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      unlockMethod === 'password'
                        ? 'bg-white text-[#0F172A] shadow-xs'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Master Password</span>
                  </button>
                </div>
              )}

              {/* Biometric Quick Unlock (Returning Vault — shown above password form) */}
              {hasExistingVault &&
                biometricMeta &&
                unlockMethod === 'password' && (
                  <div className="mt-6">
                    <button
                      type="button"
                      disabled={isLockedOut || bioLoading || submitting}
                      onClick={handleBiometricClick}
                      className="inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-2xl bg-[#0F172A] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E293B] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Fingerprint className="h-5 w-5" aria-hidden="true" />
                      <span>
                        {bioLoading
                          ? 'Verifying Biometrics...'
                          : `Unlock with ${biometricMeta.deviceLabel}`}
                      </span>
                    </button>

                    <div className="my-5 flex items-center gap-3 text-xs text-[#475569]">
                      <div className="h-px flex-1 bg-[#E2E6EC]" />
                      <span>or enter Master Password</span>
                      <div className="h-px flex-1 bg-[#E2E6EC]" />
                    </div>
                  </div>
                )}

              {/* Quick 6-Digit PIN Keypad View */}
              {hasExistingVault && canUseQuickPin && unlockMethod === 'pin' ? (
                <div className="mt-6">
                  <QuickPinPad
                    disabled={isLockedOut}
                    busy={submitting || bioLoading}
                    errorTrigger={pinErrorCount}
                    showBiometricKey={Boolean(biometricMeta)}
                    onBiometricPress={handleBiometricClick}
                    onComplete={handleQuickPinSubmit}
                    caption={
                      submitting
                        ? 'Deriving key & decrypting vault...'
                        : `Enter your 6-digit Quick PIN · ${pinAttemptsLeft} ${
                            pinAttemptsLeft === 1 ? 'try' : 'tries'
                          } left`
                    }
                  />
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="master-password-input"
                        className="text-xs font-semibold text-[#0F172A]"
                      >
                        Master Password
                      </label>
                      {!hasExistingVault && (
                        <button
                          type="button"
                          onClick={handleGenerateMasterPassphrase}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#C8102E] hover:underline"
                        >
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Suggest Passphrase</span>
                        </button>
                      )}
                    </div>
                    <div className="relative mt-1.5">
                      <input
                        id="master-password-input"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        disabled={isLockedOut || submitting}
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-1p-ignore="true"
                        data-lpignore="true"
                        placeholder={
                          hasExistingVault
                            ? 'Enter your Master Password'
                            : 'Minimum 10 characters (passphrase recommended)'
                        }
                        className="min-h-[48px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] py-3 pl-4 pr-12 font-mono text-sm text-[#0F172A] placeholder:font-sans placeholder:text-[#475569]/70 focus:border-[#0F172A] focus:bg-white disabled:opacity-50"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-1 top-1/2 flex min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center rounded-lg text-[#475569] hover:text-[#0F172A]"
                        aria-label={
                          showPassword
                            ? 'Hide Master Password'
                            : 'Reveal Master Password'
                        }
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>

                    {/* Strength Indicator on First Run */}
                    {!hasExistingVault && password.length > 0 && (
                      <div className="mt-2.5 space-y-1.5">
                        <div className="grid grid-cols-4 gap-1.5">
                          {[1, 2, 3, 4].map((level) => {
                            const active = strength.score >= level;
                            const color =
                              strength.score <= 1
                                ? 'bg-[#C8102E]'
                                : strength.score === 2
                                  ? 'bg-[#B45309]'
                                  : 'bg-[#047857]';
                            return (
                              <div
                                key={level}
                                className={`h-1.5 rounded-full transition-colors ${
                                  active ? color : 'bg-[#E2E6EC]'
                                }`}
                              />
                            );
                          })}
                        </div>
                        <div className="flex items-center justify-between text-xs text-[#475569] tabular-nums">
                          <span className="font-medium text-[#0F172A]">
                            {strength.label}
                          </span>
                          <span className="font-mono">
                            {strength.entropyBits} bits · {strength.crackEstimate}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {!hasExistingVault && (
                    <>
                      <div>
                        <label
                          htmlFor="confirm-master-password"
                          className="text-xs font-semibold text-[#0F172A]"
                        >
                          Confirm Master Password
                        </label>
                        <input
                          id="confirm-master-password"
                          type={showPassword ? 'text' : 'password'}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          disabled={submitting}
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="off"
                          spellCheck={false}
                          data-1p-ignore="true"
                          data-lpignore="true"
                          placeholder="Re-enter Master Password"
                          className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 py-3 font-mono text-sm text-[#0F172A] placeholder:font-sans placeholder:text-[#475569]/70 focus:border-[#0F172A] focus:bg-white"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="initial-autolock-select"
                          className="text-xs font-semibold text-[#0F172A]"
                        >
                          Auto-Lock Timeout
                        </label>
                        <select
                          id="initial-autolock-select"
                          value={initialAutoLock}
                          onChange={(e) =>
                            setInitialAutoLock(
                              Number(e.target.value) as 1 | 3 | 5 | 15,
                            )
                          }
                          className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-3.5 text-xs font-medium text-[#0F172A]"
                        >
                          <option value={1}>Lock after 1 minute idle</option>
                          <option value={3}>Lock after 3 minutes idle</option>
                          <option value={5}>Lock after 5 minutes idle</option>
                          <option value={15}>Lock after 15 minutes idle</option>
                        </select>
                      </div>

                      {biometricAvailable && (
                        <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] p-3.5">
                          <input
                            type="checkbox"
                            checked={enrollBio}
                            onChange={(e) => setEnrollBio(e.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded border-[#475569] accent-[#C8102E]"
                          />
                          <span className="text-xs leading-relaxed text-[#0F172A]">
                            <strong className="font-semibold">
                              Enable Biometric Unlock
                            </strong>{' '}
                            <span className="text-[#475569]">
                              — Enroll Android BiometricPrompt or platform biometrics for instant offline unlock.
                            </span>
                          </span>
                        </label>
                      )}

                      {/* Optional 6-Digit Android Quick PIN */}
                      <div className="rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] p-3.5">
                        <label className="flex min-h-[28px] cursor-pointer items-start gap-3">
                          <input
                            type="checkbox"
                            checked={enableInitialPin}
                            onChange={(e) => setEnableInitialPin(e.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded border-[#475569] accent-[#C8102E]"
                          />
                          <span className="text-xs leading-relaxed text-[#0F172A]">
                            <strong className="font-semibold">
                              Set 6-Digit Quick PIN (Optional)
                            </strong>{' '}
                            <span className="text-[#475569]">
                              — Fast one-handed keypad unlock with 3-try brute-force cutoff.
                            </span>
                          </span>
                        </label>
                        {enableInitialPin && (
                          <div className="mt-3 grid grid-cols-2 gap-2.5">
                            <input
                              type="password"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              maxLength={6}
                              value={initialPin}
                              onChange={(e) =>
                                setInitialPin(
                                  e.target.value.replace(/\D/g, '').slice(0, 6),
                                )
                              }
                              autoComplete="off"
                              placeholder="6-digit PIN"
                              className="min-h-[44px] w-full rounded-xl border border-[#E2E6EC] bg-white px-3.5 text-center font-mono text-sm tracking-widest text-[#0F172A] tabular-nums"
                            />
                            <input
                              type="password"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              maxLength={6}
                              value={confirmInitialPin}
                              onChange={(e) =>
                                setConfirmInitialPin(
                                  e.target.value.replace(/\D/g, '').slice(0, 6),
                                )
                              }
                              autoComplete="off"
                              placeholder="Confirm PIN"
                              className="min-h-[44px] w-full rounded-xl border border-[#E2E6EC] bg-white px-3.5 text-center font-mono text-sm tracking-widest text-[#0F172A] tabular-nums"
                            />
                          </div>
                        )}
                      </div>

                      <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border border-[#E2E6EC] bg-white p-3.5">
                        <input
                          type="checkbox"
                          checked={ackZeroKnowledge}
                          onChange={(e) => setAckZeroKnowledge(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-[#475569] accent-[#C8102E]"
                        />
                        <span className="text-xs leading-relaxed text-[#475569]">
                          I understand Aegis Vault uses zero-knowledge offline encryption. If I lose my Master Password, my vault cannot be recovered.
                        </span>
                      </label>
                    </>
                  )}

                  <button
                    type="submit"
                    disabled={isLockedOut || submitting}
                    className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C8102E] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#A50D26] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {submitting
                        ? hasExistingVault
                          ? 'Deriving Key & Decrypting...'
                          : 'Encrypting Local Vault...'
                        : hasExistingVault
                          ? 'Decrypt & Unlock'
                          : 'Create Encrypted Vault'}
                    </span>
                  </button>
                </form>
              )}

              {/* Returning Vault Footer Actions */}
              {hasExistingVault ? (
                <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E6EC] pt-5 text-xs text-[#475569]">
                  <span className="tabular-nums">
                    {attemptsRemaining !== null
                      ? `${attemptsRemaining} attempt${attemptsRemaining === 1 ? '' : 's'} remaining before auto-wipe`
                      : 'Auto-wipe disabled'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowWipeModal(true)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 font-medium text-[#C8102E] hover:underline"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Panic Wipe</span>
                  </button>
                </div>
              ) : (
                <div className="mt-6 border-t border-[#E2E6EC] pt-5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".aegis,.json"
                    onChange={handleBackupFileSelected}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#E2E6EC] bg-white px-4 py-2.5 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#F6F7F9]"
                  >
                    <Upload className="h-4 w-4 text-[#475569]" aria-hidden="true" />
                    <span>Restore from Encrypted Backup (.aegis)</span>
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>

      {/* Restore Backup Password Modal */}
      {pendingBackup && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#0F172A]/40 p-4 backdrop-blur-xs sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="restore-backup-title"
        >
          <form
            onSubmit={handleConfirmBackupImport}
            className="w-full max-w-md rounded-2xl border border-[#E2E6EC] bg-white p-6 shadow-xl"
          >
            <h2
              id="restore-backup-title"
              className="text-base font-bold text-[#0F172A]"
            >
              Decrypt Offline Backup
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[#475569]">
              Enter the Master Password that sealed this `.aegis` archive ({pendingBackup.kdf.iterations.toLocaleString()} PBKDF2 rounds · AES-256-GCM).
            </p>
            {backupModalError && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-xl border border-[#C8102E]/25 bg-[#C8102E]/5 px-3.5 py-2.5 text-xs font-medium text-[#C8102E]"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{backupModalError}</span>
              </div>
            )}
            <input
              type="password"
              value={backupPassword}
              onChange={(e) => setBackupPassword(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder="Backup Master Password"
              className="mt-4 min-h-[48px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 py-3 font-mono text-sm text-[#0F172A]"
              autoFocus
            />
            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setPendingBackup(null);
                  setBackupPassword('');
                  setBackupModalError(null);
                }}
                className="min-h-[44px] rounded-xl border border-[#E2E6EC] px-4 py-2 text-xs font-semibold text-[#475569] hover:bg-[#F6F7F9]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !backupPassword}
                className="min-h-[44px] rounded-xl bg-[#0F172A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1E293B] disabled:opacity-50"
              >
                {submitting ? 'Decrypting...' : 'Verify & Restore'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Emergency Panic Wipe Confirmation Modal */}
      {showWipeModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="panic-wipe-gate-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E2E6EC] bg-white p-6 shadow-xl">
            <h2
              id="panic-wipe-gate-title"
              className="text-base font-bold text-[#C8102E]"
            >
              Confirm Permanent Panic Wipe
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#475569]">
              This irreversibly destroys the encrypted vault, Quick PIN, biometric keys, and all stored secrets on this device. Type <strong className="font-mono font-semibold text-[#0F172A]">WIPE</strong> to proceed.
            </p>
            <input
              type="text"
              value={wipeInput}
              onChange={(e) => setWipeInput(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder="Type WIPE to confirm"
              className="mt-4 min-h-[48px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 py-3 font-mono text-sm uppercase text-[#0F172A]"
            />
            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowWipeModal(false);
                  setWipeInput('');
                }}
                className="min-h-[44px] rounded-xl border border-[#E2E6EC] px-4 py-2 text-xs font-semibold text-[#475569] hover:bg-[#F6F7F9]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={wipeInput.trim().toUpperCase() !== 'WIPE' || submitting}
                onClick={handleConfirmPanicWipe}
                className="min-h-[44px] rounded-xl bg-[#C8102E] px-5 py-2 text-xs font-semibold text-white hover:bg-[#A50D26] disabled:opacity-40"
              >
                Destroy Local Vault
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
