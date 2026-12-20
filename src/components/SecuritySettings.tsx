import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Fingerprint,
  Grid3X3,
  KeyRound,
  Lock,
  Shield,
  Smartphone,
  Trash2,
  Upload,
  Vibrate,
} from 'lucide-react';
import type {
  AndroidShortcutAction,
  BiometricMetadata,
  EncryptedVaultEnvelope,
  QuickPinMetadata,
  VaultSettings,
} from '../types/vault';
import { validateEncryptedEnvelope } from '../lib/crypto';
import { evaluatePasswordStrength } from '../lib/passwordUtils';
import { isValidQuickPin } from '../lib/quickPin';
import {
  type AndroidSecurityCapabilities,
  triggerHaptic,
} from '../lib/androidBridge';
import { PWAInstallButton } from './PWAInstallButton';
import { QuickPinPad } from './QuickPinPad';

interface SecuritySettingsProps {
  settings: VaultSettings;
  envelope: EncryptedVaultEnvelope;
  biometricAvailable: boolean;
  biometricMeta: BiometricMetadata | null;
  quickPinMeta: QuickPinMetadata | null;
  androidCapabilities: AndroidSecurityCapabilities;
  itemCount: number;
  onBeforeNativeDialog: () => void;
  onUpdateSettings: (partial: Partial<VaultSettings>) => Promise<void>;
  onEnrollBiometrics: (masterPassword: string) => Promise<void>;
  onDisableBiometrics: () => Promise<void>;
  onEnrollQuickPin: (masterPassword: string, pin: string) => Promise<void>;
  onDisableQuickPin: () => Promise<void>;
  onRotateMasterPassword: (
    currentPassword: string,
    newPassword: string,
  ) => Promise<void>;
  onImportBackup: (
    envelope: EncryptedVaultEnvelope,
    masterPassword: string,
  ) => Promise<void>;
  onTriggerShortcutAction: (action: AndroidShortcutAction) => void;
  onCopyText: (value: string, label: string) => Promise<void>;
  onPanicWipe: () => Promise<void>;
}

export const SecuritySettings: React.FC<SecuritySettingsProps> = ({
  settings,
  envelope,
  biometricAvailable,
  biometricMeta,
  quickPinMeta,
  androidCapabilities,
  itemCount,
  onBeforeNativeDialog,
  onUpdateSettings,
  onEnrollBiometrics,
  onDisableBiometrics,
  onEnrollQuickPin,
  onDisableQuickPin,
  onRotateMasterPassword,
  onImportBackup,
  onTriggerShortcutAction,
  onCopyText,
  onPanicWipe,
}) => {
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Biometric enrollment modal
  const [showBioPrompt, setShowBioPrompt] = useState(false);
  const [bioMasterPassword, setBioMasterPassword] = useState('');
  const [bioModalError, setBioModalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Quick 6-Digit PIN enrollment modal
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinStep, setPinStep] = useState<'password' | 'choose' | 'confirm'>('password');
  const [pinMasterPassword, setPinMasterPassword] = useState('');
  const [firstPinEntry, setFirstPinEntry] = useState('');
  const [pinModalError, setPinModalError] = useState<string | null>(null);
  const [pinErrorPulse, setPinErrorPulse] = useState(0);

  // Rotate master password form
  const [showRotateForm, setShowRotateForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  // Backup import modal
  const [pendingBackup, setPendingBackup] =
    useState<EncryptedVaultEnvelope | null>(null);
  const [backupPassword, setBackupPassword] = useState('');
  const [backupModalError, setBackupModalError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Panic wipe modal
  const [showWipeModal, setShowWipeModal] = useState(false);
  const [wipeInput, setWipeInput] = useState('');

  // Copied build command indicator
  const [copiedCmd, setCopiedCmd] = useState(false);

  const showMessage = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
  };

  const resetPinModal = () => {
    setShowPinModal(false);
    setPinStep('password');
    setPinMasterPassword('');
    setFirstPinEntry('');
    setPinModalError(null);
    setPinErrorPulse(0);
  };

  const handleExportEncryptedBackup = () => {
    void triggerHaptic('success', settings.hapticsEnabled);
    const json = JSON.stringify(envelope, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().slice(0, 10);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aegis-vault-backup-${stamp}.aegis`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showMessage(
      'success',
      'Encrypted .aegis backup exported. Only AES-256-GCM ciphertext left the app.',
    );
  };

  const handleBackupFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      if (!validateEncryptedEnvelope(parsed)) {
        showMessage(
          'error',
          'Selected file is not a valid Aegis Vault encrypted archive.',
        );
        return;
      }
      setPendingBackup(parsed);
      setBackupPassword('');
      setBackupModalError(null);
    } catch {
      showMessage('error', 'Failed to parse backup archive.');
    }
  };

  const handleConfirmImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingBackup || !backupPassword) return;
    setBusy(true);
    setBackupModalError(null);
    try {
      await onImportBackup(pendingBackup, backupPassword);
      void triggerHaptic('success', settings.hapticsEnabled);
      setPendingBackup(null);
      setBackupPassword('');
      setBackupModalError(null);
      showMessage('success', 'Encrypted offline backup verified and restored.');
    } catch (err) {
      void triggerHaptic('error', settings.hapticsEnabled);
      setBackupModalError(
        err instanceof Error
          ? err.message
          : 'Backup decryption failed. Verify the backup Master Password.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmEnrollBio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bioMasterPassword) return;
    setBusy(true);
    setBioModalError(null);
    try {
      await onEnrollBiometrics(bioMasterPassword);
      void triggerHaptic('success', settings.hapticsEnabled);
      setShowBioPrompt(false);
      setBioMasterPassword('');
      setBioModalError(null);
      showMessage(
        'success',
        'Device biometric authentication enrolled for offline unlock.',
      );
    } catch (err) {
      void triggerHaptic('error', settings.hapticsEnabled);
      setBioModalError(
        err instanceof Error ? err.message : 'Biometric enrollment failed.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDisableBio = async () => {
    setBusy(true);
    try {
      await onDisableBiometrics();
      void triggerHaptic('selection', settings.hapticsEnabled);
      showMessage('success', 'Biometric unlock removed from this device.');
    } finally {
      setBusy(false);
    }
  };

  const handlePinChooseComplete = (pin: string) => {
    if (!isValidQuickPin(pin)) return;
    setFirstPinEntry(pin);
    setPinModalError(null);
    setPinStep('confirm');
  };

  const handlePinConfirmComplete = async (confirmPin: string) => {
    if (confirmPin !== firstPinEntry) {
      void triggerHaptic('error', settings.hapticsEnabled);
      setPinErrorPulse((p) => p + 1);
      setPinModalError('PINs did not match. Please enter the same 6 digits.');
      return;
    }
    setBusy(true);
    setPinModalError(null);
    try {
      await onEnrollQuickPin(pinMasterPassword, confirmPin);
      void triggerHaptic('success', settings.hapticsEnabled);
      resetPinModal();
      showMessage(
        'success',
        '6-digit Quick PIN enrolled with PBKDF2-SHA256 key wrapping.',
      );
    } catch (err) {
      void triggerHaptic('error', settings.hapticsEnabled);
      setPinModalError(
        err instanceof Error ? err.message : 'Quick PIN enrollment failed.',
      );
      setPinStep('password');
    } finally {
      setBusy(false);
    }
  };

  const handleDisableQuickPin = async () => {
    setBusy(true);
    try {
      await onDisableQuickPin();
      void triggerHaptic('selection', settings.hapticsEnabled);
      showMessage('success', '6-digit Quick PIN removed from this device.');
    } finally {
      setBusy(false);
    }
  };

  const handleRotateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      showMessage('error', 'Enter your current Master Password.');
      return;
    }
    if (newPassword.length < 10) {
      showMessage(
        'error',
        'New Master Password must be at least 10 characters long.',
      );
      return;
    }
    if (newPassword === currentPassword) {
      showMessage(
        'error',
        'New Master Password must differ from your current Master Password.',
      );
      return;
    }
    if (newPassword !== confirmNewPassword) {
      showMessage('error', 'New Master Password confirmation does not match.');
      return;
    }
    setBusy(true);
    try {
      await onRotateMasterPassword(currentPassword, newPassword);
      void triggerHaptic('success', settings.hapticsEnabled);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setShowRotateForm(false);
      showMessage(
        'success',
        'Master Password rotated with a fresh salt and AES-256-GCM key. Biometrics and Quick PIN were cleared for safety.',
      );
    } catch (err) {
      void triggerHaptic('error', settings.hapticsEnabled);
      showMessage(
        'error',
        err instanceof Error ? err.message : 'Master Password rotation failed.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handlePanicWipeConfirm = async () => {
    if (wipeInput.trim().toUpperCase() !== 'WIPE') return;
    setBusy(true);
    try {
      void triggerHaptic('heavy', settings.hapticsEnabled);
      await onPanicWipe();
    } finally {
      setBusy(false);
    }
  };

  const handleCopyBuildCommand = async () => {
    await onCopyText('npm run android:sync && npm run android:open', 'Android build command');
    setCopiedCmd(true);
    window.setTimeout(() => setCopiedCmd(false), 1800);
  };

  const newStrength = evaluatePasswordStrength(newPassword);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#0F172A] sm:text-2xl">
            Security &amp; Android Custody
          </h1>
          <p className="mt-1 text-xs text-[#475569] sm:text-sm tabular-nums">
            AES-256-GCM · PBKDF2-SHA256 ({envelope.kdf.iterations.toLocaleString()} rounds) · {itemCount} sealed{' '}
            {itemCount === 1 ? 'entry' : 'entries'}
          </p>
        </div>
        {!androidCapabilities.isNativeAndroid && <PWAInstallButton />}
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.type === 'error'
              ? 'border-[#C8102E]/25 bg-[#C8102E]/5 text-[#C8102E]'
              : 'border-[#047857]/25 bg-[#047857]/5 text-[#047857]'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Native Android BiometricPrompt & 6-Digit Quick PIN */}
      <section className="rounded-2xl border border-[#E2E6EC] bg-white p-5 sm:p-6 space-y-5">
        {/* Biometric Row */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F6F7F9] text-[#0F172A]">
              <Fingerprint className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#0F172A]">
                {androidCapabilities.isNativeAndroid
                  ? 'Android BiometricPrompt (Keystore)'
                  : 'Biometric Unlock (BiometricPrompt / WebAuthn)'}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                {biometricMeta
                  ? `Active on ${biometricMeta.deviceLabel} (${
                      biometricMeta.mode === 'android-keystore'
                        ? 'AndroidKeyStore Hardware TEE'
                        : biometricMeta.mode === 'prf'
                          ? 'Hardware PRF wrapped'
                          : 'Device-bound wrapped key'
                    }).`
                  : biometricAvailable
                    ? 'Enroll Android fingerprint, face unlock, or device biometrics to unwrap your AES-256 key offline.'
                    : 'No platform biometric sensor detected in this browser context. Install the Android APK or use Quick PIN.'}
              </p>
            </div>
          </div>

          {biometricMeta ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleDisableBio}
              className="min-h-[44px] shrink-0 rounded-xl border border-[#E2E6EC] bg-white px-4 py-2 text-xs font-semibold text-[#C8102E] hover:bg-[#F6F7F9]"
            >
              Disable Biometrics
            </button>
          ) : (
            <button
              type="button"
              disabled={!biometricAvailable || busy}
              onClick={() => setShowBioPrompt(true)}
              className="min-h-[44px] shrink-0 rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E293B] disabled:cursor-not-allowed disabled:opacity-40"
            >
              Enroll Biometrics
            </button>
          )}
        </div>

        {/* Auto-Prompt Biometric on Launch Toggle */}
        {biometricMeta && (
          <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 py-2.5">
            <div>
              <span className="block text-xs font-semibold text-[#0F172A]">
                Auto-Prompt Biometrics on App Open
              </span>
              <span className="text-[11px] text-[#475569]">
                Immediately opens Android BiometricPrompt when launching a locked vault
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.biometricAutoPrompt}
              onChange={(e) => {
                void triggerHaptic('selection', settings.hapticsEnabled);
                void onUpdateSettings({ biometricAutoPrompt: e.target.checked });
              }}
              className="h-4 w-4 shrink-0 accent-[#C8102E]"
            />
          </label>
        )}

        <div className="border-t border-[#E2E6EC] pt-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F6F7F9] text-[#0F172A]">
              <Grid3X3 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#0F172A]">
                6-Digit Android Quick PIN
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                {quickPinMeta
                  ? `Active · Enrolled ${new Date(quickPinMeta.enrolledAt).toLocaleDateString()} · PBKDF2-SHA256 wrapped with 3-try cutoff.`
                  : 'Optional one-handed 6-digit numeric keypad unlock. Automatically locks out after 3 wrong PINs and requires Master Password.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {quickPinMeta && (
              <button
                type="button"
                disabled={busy}
                onClick={handleDisableQuickPin}
                className="min-h-[44px] rounded-xl border border-[#E2E6EC] bg-white px-4 py-2 text-xs font-semibold text-[#C8102E] hover:bg-[#F6F7F9]"
              >
                Remove PIN
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setPinModalError(null);
                setPinStep('password');
                setShowPinModal(true);
              }}
              className="min-h-[44px] rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E293B] disabled:opacity-40"
            >
              {quickPinMeta ? 'Change PIN' : 'Set 6-Digit PIN'}
            </button>
          </div>
        </div>
      </section>

      {/* Android OS Defenses, Auto-Lock, Clipboard & Haptics */}
      <section className="rounded-2xl border border-[#E2E6EC] bg-white p-5 sm:p-6">
        <div className="flex items-center gap-2.5">
          <Shield className="h-4 w-4 text-[#0F172A]" aria-hidden="true" />
          <h2 className="text-sm font-bold text-[#0F172A]">
            Android OS Hardening &amp; Session Controls
          </h2>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label
              htmlFor="auto-lock-select"
              className="text-xs font-semibold text-[#0F172A]"
            >
              Idle Auto-Lock Timeout
            </label>
            <select
              id="auto-lock-select"
              value={settings.autoLockMinutes}
              onChange={(e) =>
                onUpdateSettings({
                  autoLockMinutes: Number(e.target.value) as 1 | 3 | 5 | 15,
                })
              }
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-3 text-xs font-medium text-[#0F172A]"
            >
              <option value={1}>1 minute</option>
              <option value={3}>3 minutes</option>
              <option value={5}>5 minutes</option>
              <option value={15}>15 minutes</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="clipboard-clear-select"
              className="text-xs font-semibold text-[#0F172A]"
            >
              Masked Clipboard Auto-Clear
            </label>
            <select
              id="clipboard-clear-select"
              value={settings.clipboardClearSeconds}
              onChange={(e) =>
                onUpdateSettings({
                  clipboardClearSeconds: Number(e.target.value) as 15 | 30 | 60,
                })
              }
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-3 text-xs font-medium text-[#0F172A]"
            >
              <option value={15}>15 seconds</option>
              <option value={30}>30 seconds</option>
              <option value={60}>60 seconds</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="brute-force-wipe-select"
              className="text-xs font-semibold text-[#0F172A]"
            >
              Brute-Force Auto-Wipe
            </label>
            <select
              id="brute-force-wipe-select"
              value={settings.maxFailedAttempts}
              onChange={(e) =>
                onUpdateSettings({
                  maxFailedAttempts: Number(e.target.value) as 0 | 5 | 10,
                })
              }
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-3 text-xs font-medium text-[#0F172A]"
            >
              <option value={5}>Wipe after 5 failed tries</option>
              <option value={10}>Wipe after 10 failed tries</option>
              <option value={0}>Delay only (no auto-wipe)</option>
            </select>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex min-h-[54px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 py-3">
            <div>
              <span className="block text-xs font-semibold text-[#0F172A]">
                Android FLAG_SECURE Screenshot Block
              </span>
              <span className="text-[11px] text-[#475569]">
                Blocks screenshots, screen recording, and blanks Android Recents preview
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.flagSecureEnabled}
              onChange={(e) => {
                void triggerHaptic('selection', settings.hapticsEnabled);
                void onUpdateSettings({ flagSecureEnabled: e.target.checked });
              }}
              className="h-4 w-4 shrink-0 accent-[#C8102E]"
            />
          </label>

          <label className="flex min-h-[54px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 py-3">
            <div>
              <span className="block text-xs font-semibold text-[#0F172A]">
                Android Tactile Haptics
              </span>
              <span className="text-[11px] text-[#475569]">
                Crisp vibration feedback on PIN keys, copy, reveal, and pull-to-lock
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.hapticsEnabled}
              onChange={(e) => {
                const next = e.target.checked;
                if (next) void triggerHaptic('success', true);
                void onUpdateSettings({ hapticsEnabled: next });
              }}
              className="h-4 w-4 shrink-0 accent-[#C8102E]"
            />
          </label>

          <label className="flex min-h-[54px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 py-3">
            <div>
              <span className="block text-xs font-semibold text-[#0F172A]">
                Privacy Screen Shield on Focus Loss
              </span>
              <span className="text-[11px] text-[#475569]">
                Blurs the vault automatically when switching apps or tabs
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.blurOnInactive}
              onChange={(e) => {
                void triggerHaptic('selection', settings.hapticsEnabled);
                void onUpdateSettings({ blurOnInactive: e.target.checked });
              }}
              className="h-4 w-4 shrink-0 accent-[#C8102E]"
            />
          </label>

          <label className="flex min-h-[54px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 py-3">
            <div>
              <span className="block text-xs font-semibold text-[#0F172A]">
                Lock Immediately on Background
              </span>
              <span className="text-[11px] text-[#475569]">
                Purges in-memory AES key whenever app moves to background
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.lockOnTabHide}
              onChange={(e) => {
                void triggerHaptic('selection', settings.hapticsEnabled);
                void onUpdateSettings({ lockOnTabHide: e.target.checked });
              }}
              className="h-4 w-4 shrink-0 accent-[#C8102E]"
            />
          </label>
        </div>
      </section>

      {/* Dedicated Android Native Custody & Launcher Shortcuts */}
      <section className="rounded-2xl border border-[#E2E6EC] bg-white p-5 sm:p-6">
        <div className="flex items-center gap-2.5">
          <Smartphone className="h-4 w-4 text-[#0F172A]" aria-hidden="true" />
          <h2 className="text-sm font-bold text-[#0F172A]">
            Dedicated Android App Custody &amp; Shortcuts
          </h2>
        </div>

        <dl className="mt-4 divide-y divide-[#E2E6EC] text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <dt className="font-medium text-[#475569]">Active Runtime</dt>
            <dd className="font-semibold text-[#0F172A]">
              {androidCapabilities.isNativeAndroid
                ? `Native Android APK${androidCapabilities.sdkInt ? ` · API ${androidCapabilities.sdkInt}` : ''}`
                : androidCapabilities.isStandalonePwa
                  ? 'Installed Standalone Mobile App'
                  : 'Live Mobile Preview · Capacitor Android Project Ready'}
            </dd>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <dt className="font-medium text-[#475569]">Android Network Permission</dt>
            <dd className="font-semibold text-[#047857]">
              {androidCapabilities.hasInternetPermission
                ? 'Restricted'
                : 'Zero INTERNET Permission (Air-Gapped Manifest)'}
            </dd>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <dt className="font-medium text-[#475569]">OS Screenshot &amp; Clipboard Defense</dt>
            <dd className="font-medium text-[#0F172A]">
              {settings.flagSecureEnabled ? 'FLAG_SECURE Enabled' : 'FLAG_SECURE Paused'} · Android 13+ EXTRA_IS_SENSITIVE
            </dd>
          </div>
        </dl>

        {/* Launcher Quick Actions (mirroring Android long-press icon shortcuts) */}
        <div className="mt-4 border-t border-[#E2E6EC] pt-4">
          <p className="text-xs font-semibold text-[#0F172A]">
            Android Launcher Shortcuts
          </p>
          <p className="mt-0.5 text-[11px] text-[#475569]">
            Long-press the Aegis Vault Android icon to jump straight into these actions, or test them now:
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onTriggerShortcutAction('new-login')}
              className="min-h-[40px] rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-3.5 text-xs font-semibold text-[#0F172A] hover:bg-[#E2E6EC]/70 whitespace-nowrap"
            >
              New Login
            </button>
            <button
              type="button"
              onClick={() => onTriggerShortcutAction('generator')}
              className="min-h-[40px] rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-3.5 text-xs font-semibold text-[#0F172A] hover:bg-[#E2E6EC]/70 whitespace-nowrap"
            >
              Password Generator
            </button>
            <button
              type="button"
              onClick={() => onTriggerShortcutAction('audit')}
              className="min-h-[40px] rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-3.5 text-xs font-semibold text-[#0F172A] hover:bg-[#E2E6EC]/70 whitespace-nowrap"
            >
              Security Audit
            </button>
            <button
              type="button"
              onClick={() => void triggerHaptic('success', true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-3.5 text-xs font-semibold text-[#0F172A] hover:bg-[#E2E6EC]/70 whitespace-nowrap"
            >
              <Vibrate className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Test Haptic</span>
            </button>
          </div>
        </div>

        {/* APK Build Command Reference (shown when running in preview) */}
        {!androidCapabilities.isNativeAndroid && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 py-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#0F172A]">
                Compile Signed Android APK in Android Studio
              </p>
              <p className="mt-0.5 truncate font-mono text-xs text-[#475569]">
                npm run android:sync &amp;&amp; npm run android:open
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyBuildCommand}
              className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-[#E2E6EC] bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#F6F7F9]"
            >
              {copiedCmd ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#047857]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy Command</span>
                </>
              )}
            </button>
          </div>
        )}
      </section>

      {/* Encrypted Offline Backup Export / Import */}
      <section className="rounded-2xl border border-[#E2E6EC] bg-white p-5 sm:p-6">
        <div className="flex items-center gap-2.5">
          <Lock className="h-4 w-4 text-[#0F172A]" aria-hidden="true" />
          <h2 className="text-sm font-bold text-[#0F172A]">
            Encrypted Offline Backup (.aegis)
          </h2>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-[#475569]">
          Export a portable encrypted archive to store on a USB hardware key or offline drive. Backups contain strictly AES-256-GCM ciphertext — never plaintext.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExportEncryptedBackup}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1E293B]"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Export Encrypted .aegis File</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".aegis,.json"
            onChange={handleBackupFileSelected}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => {
              onBeforeNativeDialog();
              fileInputRef.current?.click();
            }}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E2E6EC] bg-white px-4 py-2.5 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#F6F7F9]"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>Restore from Backup</span>
          </button>
        </div>
      </section>

      {/* Master Password Rotation */}
      <section className="rounded-2xl border border-[#E2E6EC] bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-4 w-4 text-[#0F172A]" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold text-[#0F172A]">
                Rotate Master Password
              </h2>
              <p className="text-xs text-[#475569]">
                Derives a fresh 256-bit salt and re-encrypts every entry locally.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowRotateForm((v) => !v)}
            className="min-h-[44px] rounded-xl border border-[#E2E6EC] bg-white px-4 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F6F7F9]"
          >
            {showRotateForm ? 'Close' : 'Change Password'}
          </button>
        </div>

        {showRotateForm && (
          <form
            onSubmit={handleRotateSubmit}
            className="mt-5 space-y-3 border-t border-[#E2E6EC] pt-5"
          >
            <div>
              <label className="text-xs font-semibold text-[#0F172A]">
                Current Master Password
              </label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="off"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-3.5 font-mono text-sm text-[#0F172A]"
                required
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold text-[#0F172A]">
                  New Master Password
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="off"
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-3.5 font-mono text-sm text-[#0F172A]"
                  required
                />
                {newPassword.length > 0 && (
                  <p className="mt-1 text-[11px] text-[#475569] tabular-nums">
                    {newStrength.label} · {newStrength.entropyBits} bits
                  </p>
                )}
              </div>
              <div>
                <label className="text-xs font-semibold text-[#0F172A]">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  autoComplete="off"
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-3.5 font-mono text-sm text-[#0F172A]"
                  required
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] rounded-xl bg-[#C8102E] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#A50D26] disabled:opacity-50"
            >
              {busy ? 'Re-Encrypting Vault...' : 'Re-Encrypt with New Password'}
            </button>
          </form>
        )}
      </section>

      {/* Emergency Panic Wipe */}
      <section className="rounded-2xl border border-[#C8102E]/25 bg-white p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-sm font-bold text-[#C8102E]">
              Emergency Panic Wipe
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#475569]">
              Immediately clears all decrypted memory, deletes the IndexedDB ciphertext vault, destroys Quick PIN wrappers, and removes enrolled biometric credentials from this device.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowWipeModal(true)}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#C8102E] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#A50D26]"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>Panic Wipe Device</span>
          </button>
        </div>
      </section>

      {/* Biometric Enrollment Password Verification Modal */}
      {showBioPrompt && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs sm:items-center"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmEnrollBio}
            className="w-full max-w-md rounded-3xl border border-[#E2E6EC] bg-white p-6 shadow-xl"
          >
            <h3 className="text-base font-bold text-[#0F172A]">
              Verify Master Password to Enroll Biometrics
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#475569]">
              Your Master Password is needed once to wrap your AES-256 vault key behind your device&apos;s biometric sensor.
            </p>
            {bioModalError && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-xl border border-[#C8102E]/25 bg-[#C8102E]/5 px-3.5 py-2.5 text-xs font-medium text-[#C8102E]"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{bioModalError}</span>
              </div>
            )}
            <input
              type="password"
              value={bioMasterPassword}
              onChange={(e) => setBioMasterPassword(e.target.value)}
              autoComplete="off"
              placeholder="Current Master Password"
              className="mt-4 min-h-[48px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 font-mono text-sm text-[#0F172A]"
              autoFocus
            />
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowBioPrompt(false);
                  setBioMasterPassword('');
                  setBioModalError(null);
                }}
                className="min-h-[44px] rounded-xl border border-[#E2E6EC] px-4 text-xs font-semibold text-[#475569]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !bioMasterPassword}
                className="min-h-[44px] rounded-xl bg-[#0F172A] px-5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {busy ? 'Enrolling...' : 'Continue to Sensor'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Quick 6-Digit PIN Enrollment Bottom Sheet / Modal */}
      {showPinModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs sm:items-center"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-3xl border border-[#E2E6EC] bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-[#0F172A]">
              {pinStep === 'password'
                ? 'Verify Master Password'
                : pinStep === 'choose'
                  ? 'Choose 6-Digit Quick PIN'
                  : 'Confirm 6-Digit Quick PIN'}
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#475569]">
              {pinStep === 'password'
                ? 'Enter your Master Password once to cryptographically wrap your AES-256 key behind a 6-digit PIN.'
                : pinStep === 'choose'
                  ? 'Tap 6 digits on the keypad below. Your PIN is never stored in plaintext.'
                  : 'Re-enter the same 6 digits to confirm and seal your Quick PIN.'}
            </p>

            {pinModalError && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-xl border border-[#C8102E]/25 bg-[#C8102E]/5 px-3.5 py-2.5 text-xs font-medium text-[#C8102E]"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{pinModalError}</span>
              </div>
            )}

            {pinStep === 'password' ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!pinMasterPassword) return;
                  setPinModalError(null);
                  setPinStep('choose');
                }}
                className="mt-4"
              >
                <input
                  type="password"
                  value={pinMasterPassword}
                  onChange={(e) => setPinMasterPassword(e.target.value)}
                  autoComplete="off"
                  placeholder="Current Master Password"
                  className="min-h-[48px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 font-mono text-sm text-[#0F172A]"
                  autoFocus
                />
                <div className="mt-5 flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={resetPinModal}
                    className="min-h-[44px] rounded-xl border border-[#E2E6EC] px-4 text-xs font-semibold text-[#475569]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!pinMasterPassword}
                    className="min-h-[44px] rounded-xl bg-[#0F172A] px-5 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    Next: Set PIN
                  </button>
                </div>
              </form>
            ) : (
              <div className="mt-4">
                <QuickPinPad
                  key={pinStep}
                  busy={busy}
                  errorTrigger={pinErrorPulse}
                  hapticsEnabled={settings.hapticsEnabled}
                  onComplete={
                    pinStep === 'choose'
                      ? handlePinChooseComplete
                      : handlePinConfirmComplete
                  }
                />
                <div className="mt-5 flex justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setPinModalError(null);
                      setPinStep(pinStep === 'confirm' ? 'choose' : 'password');
                    }}
                    className="min-h-[44px] rounded-xl border border-[#E2E6EC] px-4 text-xs font-semibold text-[#475569]"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={resetPinModal}
                    className="min-h-[44px] rounded-xl border border-[#E2E6EC] px-4 text-xs font-semibold text-[#475569]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Import Backup Password Modal */}
      {pendingBackup && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs sm:items-center"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmImport}
            className="w-full max-w-md rounded-3xl border border-[#E2E6EC] bg-white p-6 shadow-xl"
          >
            <h3 className="text-base font-bold text-[#0F172A]">
              Restore Encrypted Backup
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#475569]">
              Restoring replaces your current local vault once decrypted. Enter the Master Password that protects this backup file.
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
              placeholder="Backup Master Password"
              className="mt-4 min-h-[48px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 font-mono text-sm text-[#0F172A]"
              autoFocus
            />
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setPendingBackup(null);
                  setBackupPassword('');
                  setBackupModalError(null);
                }}
                className="min-h-[44px] rounded-xl border border-[#E2E6EC] px-4 text-xs font-semibold text-[#475569]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !backupPassword}
                className="min-h-[44px] rounded-xl bg-[#0F172A] px-5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {busy ? 'Verifying...' : 'Verify & Replace Vault'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Panic Wipe Confirmation Modal */}
      {showWipeModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs sm:items-center"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-3xl border border-[#E2E6EC] bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-[#C8102E]">
              Confirm Permanent Panic Wipe
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#475569]">
              This irreversibly destroys all {itemCount} encrypted vault entries, Quick PIN wrappers, and biometric credentials on this device. Type{' '}
              <strong className="font-mono font-semibold text-[#0F172A]">
                WIPE
              </strong>{' '}
              to confirm.
            </p>
            <input
              type="text"
              value={wipeInput}
              onChange={(e) => setWipeInput(e.target.value)}
              autoComplete="off"
              placeholder="Type WIPE"
              className="mt-4 min-h-[48px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 font-mono text-sm uppercase text-[#0F172A]"
              autoFocus
            />
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowWipeModal(false);
                  setWipeInput('');
                }}
                className="min-h-[44px] rounded-xl border border-[#E2E6EC] px-4 text-xs font-semibold text-[#475569]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={wipeInput.trim().toUpperCase() !== 'WIPE' || busy}
                onClick={handlePanicWipeConfirm}
                className="min-h-[44px] rounded-xl bg-[#C8102E] px-5 text-xs font-semibold text-white disabled:opacity-40"
              >
                Destroy Vault Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
