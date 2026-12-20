export type VaultCategory = 'login' | 'note' | 'card' | 'identity_wifi';

export interface LoginFields {
  username: string;
  password: string;
  url: string;
  notes: string;
}

export interface NoteFields {
  body: string;
  isRecoveryPhrase: boolean;
  recoveryWords: string[];
  tags: string;
}

export interface CardFields {
  cardholderName: string;
  cardNumber: string;
  expiry: string;
  cvv: string;
  pin: string;
  bankName: string;
  routingOrIban: string;
  notes: string;
}

export interface IdentityWifiFields {
  subtype: 'identity' | 'wifi';
  // Identity fields
  documentType: string;
  fullName: string;
  documentNumber: string;
  issuingAuthority: string;
  issueDate: string;
  expiryDate: string;
  // Wi-Fi fields
  ssid: string;
  wifiSecurity: 'WPA3' | 'WPA2' | 'WPA2/WPA3' | 'WEP' | 'Open';
  wifiPassword: string;
  routerAdminUrl: string;
  notes: string;
}

export interface BaseVaultItem {
  id: string;
  title: string;
  category: VaultCategory;
  favorite: boolean;
  createdAt: string;
  updatedAt: string;
  passwordUpdatedAt?: string;
}

export interface LoginVaultItem extends BaseVaultItem {
  category: 'login';
  fields: LoginFields;
}

export interface NoteVaultItem extends BaseVaultItem {
  category: 'note';
  fields: NoteFields;
}

export interface CardVaultItem extends BaseVaultItem {
  category: 'card';
  fields: CardFields;
}

export interface IdentityWifiVaultItem extends BaseVaultItem {
  category: 'identity_wifi';
  fields: IdentityWifiFields;
}

export type VaultItem =
  | LoginVaultItem
  | NoteVaultItem
  | CardVaultItem
  | IdentityWifiVaultItem;

export interface VaultSettings {
  autoLockMinutes: 1 | 3 | 5 | 15;
  clipboardClearSeconds: 15 | 30 | 60;
  blurOnInactive: boolean;
  lockOnTabHide: boolean;
  maxFailedAttempts: 0 | 5 | 10;
  biometricEnabled: boolean;
  biometricAutoPrompt: boolean;
  flagSecureEnabled: boolean;
  hapticsEnabled: boolean;
  quickPinEnabled: boolean;
}

export interface VaultPayload {
  schemaVersion: 1;
  vaultId: string;
  canary: string;
  items: VaultItem[];
  settings: VaultSettings;
}

export interface EncryptedVaultEnvelope {
  format: 'aegis-vault-v1';
  version: 1;
  kdf: {
    algorithm: 'PBKDF2';
    hash: 'SHA-256';
    iterations: number;
    salt: string; // Base64 32-byte salt
  };
  cipher: {
    algorithm: 'AES-GCM';
    keyLength: 256;
    iv: string; // Base64 12-byte IV
  };
  ciphertext: string; // Base64 encrypted payload + GCM auth tag
  updatedAt: string;
}

export interface BruteForceState {
  failedAttempts: number;
  lockoutUntil: number; // Unix ms
  maxFailedAttempts: 0 | 5 | 10;
}

export interface BiometricMetadata {
  credentialId: string; // Base64 (or 'android-keystore-v1' on native Android)
  mode: 'prf' | 'device-bound' | 'android-keystore';
  prfSalt?: string; // Base64 32-byte salt for WebAuthn PRF
  wrappedMasterKey: string; // Base64 AES-GCM encrypted exported raw AES key
  wrapIv: string; // Base64 12-byte IV
  deviceWrapKey?: CryptoKey; // Non-extractable IndexedDB CryptoKey for device-bound fallback
  enrolledAt: string;
  deviceLabel: string;
}

export interface QuickPinMetadata {
  salt: string; // Base64 32-byte salt
  iterations: number;
  wrappedMasterKey: string; // Base64 AES-256-GCM wrapped raw AES key
  wrapIv: string; // Base64 12-byte IV
  failedPinAttempts: number;
  enrolledAt: string;
}

export type AndroidShortcutAction = 'new-login' | 'generator' | 'audit' | 'lock';

export type AuditSeverity = 'critical' | 'warning' | 'info';

export interface AuditFinding {
  id: string;
  itemId: string;
  itemTitle: string;
  category: VaultCategory;
  severity: AuditSeverity;
  type: 'weak' | 'reused' | 'short' | 'aging' | 'pattern';
  summary: string;
  recommendation: string;
}

export const DEFAULT_VAULT_SETTINGS: VaultSettings = {
  autoLockMinutes: 5,
  clipboardClearSeconds: 30,
  blurOnInactive: true,
  lockOnTabHide: false,
  maxFailedAttempts: 10,
  biometricEnabled: false,
  biometricAutoPrompt: true,
  flagSecureEnabled: true,
  hapticsEnabled: true,
  quickPinEnabled: false,
};

export const VAULT_CANARY = 'AEGIS_ZERO_KNOWLEDGE_CANARY_V1';
