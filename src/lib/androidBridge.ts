import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { AndroidShortcutAction } from '../types/vault';

export interface AndroidSecurityCapabilities {
  isNativeAndroid: boolean;
  isAndroidBrowser: boolean;
  isStandalonePwa: boolean;
  sdkInt: number | null;
  flagSecureActive: boolean;
  hasInternetPermission: boolean;
  biometricAvailable: boolean;
  biometricLabel: string;
  supportsSensitiveClipboard: boolean;
}

interface AegisAndroidSecurityPlugin {
  setSecureScreen(options: { enabled: boolean }): Promise<{ enabled: boolean }>;
  getSecurityCapabilities(): Promise<{
    isNativeAndroid: boolean;
    sdkInt: number;
    flagSecureActive: boolean;
    hasInternetPermission: boolean;
    biometricAvailable: boolean;
    biometricLabel: string;
    supportsSensitiveClipboard: boolean;
  }>;
  copySensitiveText(options: {
    text: string;
    label?: string;
    clearAfterSeconds?: number;
  }): Promise<{ masked: boolean }>;
  clearSensitiveClipboard(): Promise<void>;
  enrollAndroidBiometricKey(options: {
    rawKeyBase64: string;
    title?: string;
    subtitle?: string;
  }): Promise<{
    wrappedKeyBase64: string;
    ivBase64: string;
    deviceLabel: string;
  }>;
  unlockAndroidBiometricKey(options: {
    wrappedKeyBase64: string;
    ivBase64: string;
    title?: string;
    subtitle?: string;
  }): Promise<{ rawKeyBase64: string }>;
  clearAndroidBiometricKey(): Promise<void>;
  getLaunchShortcut(): Promise<{ action: string | null }>;
  clearLaunchShortcut(): Promise<void>;
  minimizeApp(): Promise<void>;
}

const AegisAndroidSecurity = registerPlugin<AegisAndroidSecurityPlugin>(
  'AegisAndroidSecurity',
);

export type HapticKind =
  | 'tap'
  | 'selection'
  | 'success'
  | 'warning'
  | 'error'
  | 'heavy';

export function isNativeAndroidRuntime(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function isAndroidUserAgent(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent);
}

export function isStandaloneDisplayMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function parseShortcutAction(raw: string | null | undefined): AndroidShortcutAction | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase();
  if (
    cleaned === 'new-login' ||
    cleaned === 'generator' ||
    cleaned === 'audit' ||
    cleaned === 'lock'
  ) {
    return cleaned;
  }
  return null;
}

/**
 * Configures Android native status bar appearance to match Swiss Vault light mode.
 */
export async function configureAndroidStatusBar(): Promise<void> {
  if (!isNativeAndroidRuntime()) return;
  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setBackgroundColor({ color: '#F6F7F9' });
    await StatusBar.setStyle({ style: Style.Light });
  } catch {
    // Ignore when running outside native Android shell
  }
}

/**
 * Queries real OS-level Android security capabilities when running in Capacitor APK,
 * or reports accurate mobile web/PWA runtime status in the browser preview.
 */
export async function getAndroidSecurityCapabilities(): Promise<AndroidSecurityCapabilities> {
  const nativeAndroid = isNativeAndroidRuntime();
  const androidBrowser = isAndroidUserAgent();
  const standalonePwa = isStandaloneDisplayMode();

  if (nativeAndroid) {
    try {
      const nativeCaps = await AegisAndroidSecurity.getSecurityCapabilities();
      return {
        isNativeAndroid: true,
        isAndroidBrowser: true,
        isStandalonePwa: true,
        sdkInt: nativeCaps.sdkInt,
        flagSecureActive: nativeCaps.flagSecureActive,
        hasInternetPermission: nativeCaps.hasInternetPermission,
        biometricAvailable: nativeCaps.biometricAvailable,
        biometricLabel: nativeCaps.biometricLabel || 'Android BiometricPrompt',
        supportsSensitiveClipboard: nativeCaps.supportsSensitiveClipboard,
      };
    } catch {
      return {
        isNativeAndroid: true,
        isAndroidBrowser: true,
        isStandalonePwa: true,
        sdkInt: null,
        flagSecureActive: true,
        hasInternetPermission: false,
        biometricAvailable: true,
        biometricLabel: 'Android BiometricPrompt',
        supportsSensitiveClipboard: true,
      };
    }
  }

  let webBio = false;
  try {
    if (
      typeof window !== 'undefined' &&
      window.PublicKeyCredential &&
      typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function'
    ) {
      webBio = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
  } catch {
    webBio = false;
  }

  return {
    isNativeAndroid: false,
    isAndroidBrowser: androidBrowser,
    isStandalonePwa: standalonePwa,
    sdkInt: null,
    flagSecureActive: false,
    hasInternetPermission: false,
    biometricAvailable: webBio,
    biometricLabel: androidBrowser
      ? 'Android WebAuthn Biometrics'
      : 'Platform Biometrics (WebAuthn)',
    supportsSensitiveClipboard: false,
  };
}

/**
 * Toggles Android WindowManager.LayoutParams.FLAG_SECURE (blocks screenshots & recents preview).
 */
export async function setAndroidFlagSecure(enabled: boolean): Promise<boolean> {
  if (!isNativeAndroidRuntime()) return enabled;
  try {
    const res = await AegisAndroidSecurity.setSecureScreen({ enabled });
    return res.enabled;
  } catch {
    return enabled;
  }
}

/**
 * Triggers native Android haptics via Capacitor Haptics, with graceful Vibration API fallback
 * on mobile Android browsers. Respects user toggle and prefers-reduced-motion.
 */
export async function triggerHaptic(
  kind: HapticKind,
  enabled: boolean = true,
): Promise<void> {
  if (!enabled) return;
  if (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  ) {
    return;
  }

  if (isNativeAndroidRuntime()) {
    try {
      switch (kind) {
        case 'tap':
          await Haptics.impact({ style: ImpactStyle.Light });
          return;
        case 'selection':
          await Haptics.selectionStart();
          await Haptics.selectionChanged();
          await Haptics.selectionEnd();
          return;
        case 'heavy':
          await Haptics.impact({ style: ImpactStyle.Heavy });
          return;
        case 'success':
          await Haptics.notification({ type: NotificationType.Success });
          return;
        case 'warning':
          await Haptics.notification({ type: NotificationType.Warning });
          return;
        case 'error':
          await Haptics.notification({ type: NotificationType.Error });
          return;
      }
    } catch {
      // Fall through to vibration fallback if plugin unavailable
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      const patterns: Record<HapticKind, number | number[]> = {
        tap: 10,
        selection: 8,
        heavy: 24,
        success: [14, 36, 20],
        warning: [22, 40, 22],
        error: [30, 40, 30, 40, 40],
      };
      navigator.vibrate(patterns[kind]);
    } catch {
      // Ignore restricted browser contexts
    }
  }
}

/**
 * Copies a secret to the system clipboard.
 * On Android APK (API 33+), uses ClipDescription.EXTRA_IS_SENSITIVE = true so Android masks
 * the clipboard preview popup and schedules automatic native clipboard clearance.
 */
export async function copySensitiveToClipboard(
  value: string,
  label: string,
  clearAfterSeconds: number,
): Promise<{ copied: boolean; maskedNative: boolean }> {
  if (!value) return { copied: false, maskedNative: false };

  if (isNativeAndroidRuntime()) {
    try {
      const res = await AegisAndroidSecurity.copySensitiveText({
        text: value,
        label,
        clearAfterSeconds,
      });
      return { copied: true, maskedNative: res.masked };
    } catch {
      // Fall through to web clipboard fallback
    }
  }

  let copiedOk = false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(value);
      copiedOk = true;
    }
  } catch {
    copiedOk = false;
  }

  if (!copiedOk) {
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      copiedOk = document.execCommand('copy');
    } finally {
      textarea.value = '';
      document.body.removeChild(textarea);
    }
  }

  return { copied: copiedOk, maskedNative: false };
}

export async function clearSystemClipboard(): Promise<void> {
  if (isNativeAndroidRuntime()) {
    try {
      await AegisAndroidSecurity.clearSensitiveClipboard();
      return;
    } catch {
      // Fall through
    }
  }
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText('');
    }
  } catch {
    // Clipboard clearing may require window focus in browsers
  }
}

export async function enrollNativeAndroidBiometricKey(
  rawKeyBase64: string,
): Promise<{ wrappedKeyBase64: string; ivBase64: string; deviceLabel: string }> {
  return AegisAndroidSecurity.enrollAndroidBiometricKey({
    rawKeyBase64,
    title: 'Enroll Aegis Vault Biometrics',
    subtitle: 'Protect your AES-256 vault key with Android Keystore',
  });
}

export async function unlockNativeAndroidBiometricKey(
  wrappedKeyBase64: string,
  ivBase64: string,
): Promise<{ rawKeyBase64: string }> {
  return AegisAndroidSecurity.unlockAndroidBiometricKey({
    wrappedKeyBase64,
    ivBase64,
    title: 'Unlock Aegis Vault',
    subtitle: 'Verify your identity to decrypt your offline vault',
  });
}

export async function clearNativeAndroidBiometricKey(): Promise<void> {
  if (!isNativeAndroidRuntime()) return;
  try {
    await AegisAndroidSecurity.clearAndroidBiometricKey();
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Reads any pending Android Launcher Shortcut intent extra or PWA shortcut query param (?shortcut=...).
 */
export async function consumeLaunchShortcut(): Promise<AndroidShortcutAction | null> {
  if (isNativeAndroidRuntime()) {
    try {
      const res = await AegisAndroidSecurity.getLaunchShortcut();
      const action = parseShortcutAction(res.action);
      if (action) {
        await AegisAndroidSecurity.clearLaunchShortcut();
        return action;
      }
    } catch {
      // Fall through to URL check
    }
  }

  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const shortcut = parseShortcutAction(params.get('shortcut'));
    if (shortcut) {
      params.delete('shortcut');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', nextUrl);
      return shortcut;
    }
  }

  return null;
}

export async function minimizeAndroidApp(): Promise<void> {
  if (!isNativeAndroidRuntime()) return;
  try {
    await AegisAndroidSecurity.minimizeApp();
  } catch {
    try {
      await CapApp.minimizeApp();
    } catch {
      // Ignore
    }
  }
}

export function subscribeAndroidAppEvents(handlers: {
  onAppStateChange?: (isActive: boolean) => void;
  onBackButton?: () => void;
  onShortcut?: (action: AndroidShortcutAction) => void;
}): () => void {
  if (!isNativeAndroidRuntime()) {
    return () => {};
  }

  const handles: Promise<{ remove: () => Promise<void> }>[] = [];

  if (handlers.onAppStateChange) {
    handles.push(
      CapApp.addListener('appStateChange', ({ isActive }) => {
        handlers.onAppStateChange?.(isActive);
      }),
    );
  }

  if (handlers.onBackButton) {
    handles.push(
      CapApp.addListener('backButton', () => {
        handlers.onBackButton?.();
      }),
    );
  }

  if (handlers.onShortcut) {
    handles.push(
      CapApp.addListener('appUrlOpen', ({ url }) => {
        try {
          const parsed = new URL(url);
          const action = parseShortcutAction(
            parsed.searchParams.get('shortcut') || parsed.hostname,
          );
          if (action) handlers.onShortcut?.(action);
        } catch {
          // Ignore malformed deep links
        }
      }),
    );
    handles.push(
      CapApp.addListener('resume', async () => {
        const action = await consumeLaunchShortcut();
        if (action) handlers.onShortcut?.(action);
      }),
    );
  }

  return () => {
    handles.forEach((p) => {
      void p.then((h) => h.remove()).catch(() => {});
    });
  };
}
