import React, { useState } from 'react';
import {
  CreditCard,
  Eye,
  EyeOff,
  FileKey2,
  IdCard,
  KeyRound,
  RefreshCw,
  X,
} from 'lucide-react';
import type { VaultCategory, VaultItem } from '../types/vault';
import { generateUuid, sanitizeExternalUrl } from '../lib/crypto';
import {
  DEFAULT_GENERATOR_OPTIONS,
  evaluatePasswordStrength,
  formatCardNumberGrouped,
  generateSecret,
} from '../lib/passwordUtils';

const EXPIRY_MONTHS = [
  '01', '02', '03', '04', '05', '06',
  '07', '08', '09', '10', '11', '12',
] as const;

const CURRENT_YEAR = new Date().getFullYear();
const EXPIRY_YEARS = Array.from({ length: 22 }, (_, i) =>
  String(CURRENT_YEAR - 2 + i),
);

function parseCardExpiry(raw: string): { month: string; year: string } {
  const match = /^(\d{2})\/(\d{2,4})$/.exec(raw.trim());
  if (!match) return { month: '', year: '' };
  const month = EXPIRY_MONTHS.includes(match[1] as (typeof EXPIRY_MONTHS)[number])
    ? match[1]
    : '';
  const year = match[2].length === 2 ? `20${match[2]}` : match[2];
  return { month, year: EXPIRY_YEARS.includes(year) ? year : '' };
}

function isValidIsoDate(val: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

interface ItemEditorProps {
  existingItem: VaultItem | null;
  defaultCategory?: VaultCategory;
  prefillPassword?: string;
  onSave: (item: VaultItem) => Promise<void>;
  onCancel: () => void;
}

const CATEGORIES: {
  id: VaultCategory;
  label: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'login', label: 'Login', icon: KeyRound },
  { id: 'note', label: 'Note / Key', icon: FileKey2 },
  { id: 'card', label: 'Card / Bank', icon: CreditCard },
  { id: 'identity_wifi', label: 'ID / Wi-Fi', icon: IdCard },
];

export const ItemEditor: React.FC<ItemEditorProps> = ({
  existingItem,
  defaultCategory = 'login',
  prefillPassword = '',
  onSave,
  onCancel,
}) => {
  const [category, setCategory] = useState<VaultCategory>(
    existingItem?.category ?? defaultCategory,
  );
  const [title, setTitle] = useState(existingItem?.title ?? '');
  const [favorite, setFavorite] = useState(existingItem?.favorite ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSecretInput, setShowSecretInput] = useState(Boolean(prefillPassword));

  // Login fields
  const [username, setUsername] = useState(
    existingItem?.category === 'login' ? existingItem.fields.username : '',
  );
  const [password, setPassword] = useState(
    existingItem?.category === 'login'
      ? existingItem.fields.password
      : prefillPassword,
  );
  const [url, setUrl] = useState(
    existingItem?.category === 'login' ? existingItem.fields.url : '',
  );
  const [loginNotes, setLoginNotes] = useState(
    existingItem?.category === 'login' ? existingItem.fields.notes : '',
  );

  // Note / Recovery Key fields
  const [isRecoveryPhrase, setIsRecoveryPhrase] = useState(
    existingItem?.category === 'note'
      ? existingItem.fields.isRecoveryPhrase
      : false,
  );
  const [noteBody, setNoteBody] = useState(
    existingItem?.category === 'note'
      ? existingItem.fields.isRecoveryPhrase
        ? existingItem.fields.recoveryWords.join(' ')
        : existingItem.fields.body
      : '',
  );
  const [noteTags, setNoteTags] = useState(
    existingItem?.category === 'note' ? existingItem.fields.tags : '',
  );

  // Card / Bank fields
  const initialExpiry = parseCardExpiry(
    existingItem?.category === 'card' ? existingItem.fields.expiry : '',
  );
  const [cardholderName, setCardholderName] = useState(
    existingItem?.category === 'card' ? existingItem.fields.cardholderName : '',
  );
  const [cardNumber, setCardNumber] = useState(
    existingItem?.category === 'card'
      ? formatCardNumberGrouped(existingItem.fields.cardNumber)
      : '',
  );
  const [expiryMonth, setExpiryMonth] = useState(initialExpiry.month);
  const [expiryYear, setExpiryYear] = useState(initialExpiry.year);
  const [cvv, setCvv] = useState(
    existingItem?.category === 'card' ? existingItem.fields.cvv : '',
  );
  const [pin, setPin] = useState(
    existingItem?.category === 'card' ? existingItem.fields.pin : '',
  );
  const [showCardSecrets, setShowCardSecrets] = useState(false);
  const [bankName, setBankName] = useState(
    existingItem?.category === 'card' ? existingItem.fields.bankName : '',
  );
  const [routingOrIban, setRoutingOrIban] = useState(
    existingItem?.category === 'card' ? existingItem.fields.routingOrIban : '',
  );
  const [cardNotes, setCardNotes] = useState(
    existingItem?.category === 'card' ? existingItem.fields.notes : '',
  );

  // Identity / Wi-Fi fields
  const [subtype, setSubtype] = useState<'identity' | 'wifi'>(
    existingItem?.category === 'identity_wifi'
      ? existingItem.fields.subtype
      : 'identity',
  );
  const [documentType, setDocumentType] = useState(
    existingItem?.category === 'identity_wifi'
      ? existingItem.fields.documentType
      : 'Passport',
  );
  const [fullName, setFullName] = useState(
    existingItem?.category === 'identity_wifi'
      ? existingItem.fields.fullName
      : '',
  );
  const [documentNumber, setDocumentNumber] = useState(
    existingItem?.category === 'identity_wifi'
      ? existingItem.fields.documentNumber
      : '',
  );
  const [issuingAuthority, setIssuingAuthority] = useState(
    existingItem?.category === 'identity_wifi'
      ? existingItem.fields.issuingAuthority
      : '',
  );
  const [issueDate, setIssueDate] = useState(
    existingItem?.category === 'identity_wifi' &&
      isValidIsoDate(existingItem.fields.issueDate)
      ? existingItem.fields.issueDate
      : '',
  );
  const [expiryDate, setExpiryDate] = useState(
    existingItem?.category === 'identity_wifi' &&
      isValidIsoDate(existingItem.fields.expiryDate)
      ? existingItem.fields.expiryDate
      : '',
  );
  const [ssid, setSsid] = useState(
    existingItem?.category === 'identity_wifi' ? existingItem.fields.ssid : '',
  );
  const [wifiSecurity, setWifiSecurity] = useState<
    'WPA3' | 'WPA2' | 'WPA2/WPA3' | 'WEP' | 'Open'
  >(
    existingItem?.category === 'identity_wifi'
      ? existingItem.fields.wifiSecurity
      : 'WPA2/WPA3',
  );
  const [wifiPassword, setWifiPassword] = useState(
    existingItem?.category === 'identity_wifi'
      ? existingItem.fields.wifiPassword
      : '',
  );
  const [routerAdminUrl, setRouterAdminUrl] = useState(
    existingItem?.category === 'identity_wifi'
      ? existingItem.fields.routerAdminUrl
      : '',
  );
  const [idWifiNotes, setIdWifiNotes] = useState(
    existingItem?.category === 'identity_wifi' ? existingItem.fields.notes : '',
  );

  const handleQuickGenerate = (target: 'login' | 'wifi') => {
    const generated = generateSecret({
      ...DEFAULT_GENERATOR_OPTIONS,
      length: target === 'wifi' ? 18 : 20,
    });
    if (target === 'login') {
      setPassword(generated);
    } else {
      setWifiPassword(generated);
    }
    setShowSecretInput(true);
  };

  const loginStrength = evaluatePasswordStrength(password);
  const seedWordCount = noteBody
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Enter a clear title for this vault entry.');
      return;
    }

    const nowIso = new Date().toISOString();
    const base = {
      id: existingItem?.id ?? generateUuid(),
      title: trimmedTitle,
      favorite,
      createdAt: existingItem?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };

    let nextItem: VaultItem;
    if (category === 'login') {
      const trimmedUrl = url.trim();
      if (trimmedUrl && !sanitizeExternalUrl(trimmedUrl)) {
        setError('Enter a valid website URL (e.g. https://example.com).');
        return;
      }
      const passwordChanged =
        existingItem?.category !== 'login' ||
        existingItem.fields.password !== password;
      nextItem = {
        ...base,
        category: 'login',
        passwordUpdatedAt: passwordChanged
          ? nowIso
          : existingItem?.passwordUpdatedAt ?? nowIso,
        fields: {
          username: username.trim(),
          password,
          url: trimmedUrl,
          notes: loginNotes.trim(),
        },
      };
    } else if (category === 'note') {
      const words = isRecoveryPhrase
        ? noteBody.trim().split(/\s+/).filter(Boolean)
        : [];
      if (isRecoveryPhrase && words.length === 0) {
        setError('Enter your recovery seed words, or switch to Secure Note.');
        return;
      }
      nextItem = {
        ...base,
        category: 'note',
        fields: {
          body: isRecoveryPhrase ? '' : noteBody,
          isRecoveryPhrase,
          recoveryWords: words,
          tags: noteTags.trim(),
        },
      };
    } else if (category === 'card') {
      const cleanCardDigits = cardNumber.replace(/\D/g, '');
      if (cleanCardDigits && (cleanCardDigits.length < 8 || cleanCardDigits.length > 19)) {
        setError('Card or account number must contain between 8 and 19 digits.');
        return;
      }
      if ((expiryMonth && !expiryYear) || (!expiryMonth && expiryYear)) {
        setError('Select both expiration month and year, or leave both blank.');
        return;
      }
      const formattedExpiry =
        expiryMonth && expiryYear ? `${expiryMonth}/${expiryYear.slice(-2)}` : '';
      const cleanCvv = cvv.replace(/\D/g, '');
      if (cleanCvv && (cleanCvv.length < 3 || cleanCvv.length > 4)) {
        setError('Security code (CVV) must be 3 or 4 digits.');
        return;
      }
      const cleanPin = pin.replace(/\D/g, '');
      if (cleanPin && (cleanPin.length < 4 || cleanPin.length > 8)) {
        setError('Card PIN must be between 4 and 8 digits.');
        return;
      }
      nextItem = {
        ...base,
        category: 'card',
        fields: {
          cardholderName: cardholderName.trim(),
          cardNumber: cleanCardDigits,
          expiry: formattedExpiry,
          cvv: cleanCvv,
          pin: cleanPin,
          bankName: bankName.trim(),
          routingOrIban: routingOrIban.trim().toUpperCase(),
          notes: cardNotes.trim(),
        },
      };
    } else {
      if (subtype === 'identity') {
        if (issueDate && !isValidIsoDate(issueDate)) {
          setError('Issue Date must be a valid calendar date.');
          return;
        }
        if (expiryDate && !isValidIsoDate(expiryDate)) {
          setError('Expiry Date must be a valid calendar date.');
          return;
        }
        if (issueDate && expiryDate && expiryDate < issueDate) {
          setError('Expiry Date cannot be earlier than Issue Date.');
          return;
        }
      } else {
        const trimmedRouter = routerAdminUrl.trim();
        if (trimmedRouter && !sanitizeExternalUrl(trimmedRouter)) {
          setError('Router Admin URL must be a valid http(s) address.');
          return;
        }
      }
      nextItem = {
        ...base,
        category: 'identity_wifi',
        fields: {
          subtype,
          documentType: documentType.trim(),
          fullName: fullName.trim(),
          documentNumber: documentNumber.trim(),
          issuingAuthority: issuingAuthority.trim(),
          issueDate: issueDate.trim(),
          expiryDate: expiryDate.trim(),
          ssid: ssid.trim(),
          wifiSecurity,
          wifiPassword,
          routerAdminUrl: routerAdminUrl.trim(),
          notes: idWifiNotes.trim(),
        },
      };
    }

    setSaving(true);
    try {
      await onSave(nextItem);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to encrypt and save item.',
      );
      setSaving(false);
    }
  };

  const inputClass =
    'mt-1.5 min-h-[44px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-[#475569]/70 focus:border-[#0F172A] focus:bg-white';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#0F172A]/45 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="item-editor-title"
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        className="flex max-h-[92dvh] w-full max-w-xl flex-col rounded-t-3xl border border-[#E2E6EC] bg-white shadow-xl sm:rounded-3xl"
      >
        {/* Mobile grab handle */}
        <div className="mx-auto mt-3 h-1.5 w-10 rounded-full bg-[#E2E6EC] sm:hidden" />

        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-[#E2E6EC] px-5 py-4 sm:px-6">
          <h2
            id="item-editor-title"
            className="text-base font-bold text-[#0F172A]"
          >
            {existingItem ? 'Edit Vault Entry' : 'New Encrypted Entry'}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#475569] hover:bg-[#F6F7F9]"
            aria-label="Close editor"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Fields */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-[#C8102E]/25 bg-[#C8102E]/5 px-4 py-3 text-xs font-medium text-[#C8102E]"
            >
              {error}
            </div>
          )}

          {/* Category Switcher (New Items Only) */}
          {!existingItem && (
            <div>
              <span className="text-xs font-semibold text-[#0F172A]">
                Entry Type
              </span>
              <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {CATEGORIES.map(({ id, label, icon: Icon }) => {
                  const active = category === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setCategory(id)}
                      className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'border-[#0F172A] bg-[#0F172A] text-white'
                          : 'border-[#E2E6EC] bg-[#F6F7F9] text-[#475569] hover:text-[#0F172A]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Common Title & Favorite */}
          <div className="flex items-end gap-3">
            <div className="flex-1">
              <label
                htmlFor="entry-title"
                className="text-xs font-semibold text-[#0F172A]"
              >
                Title
              </label>
              <input
                id="entry-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder={
                  category === 'login'
                    ? 'e.g. Private Banking Portal'
                    : category === 'note'
                      ? 'e.g. Hardware Wallet Seed Phrase'
                      : category === 'card'
                        ? 'e.g. Zurich Visa Infinite'
                        : 'e.g. Swiss Passport or Home Fiber Wi-Fi'
                }
                className={inputClass}
                required
              />
            </div>
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-3.5 text-xs font-semibold text-[#0F172A]">
              <input
                type="checkbox"
                checked={favorite}
                onChange={(e) => setFavorite(e.target.checked)}
                className="h-4 w-4 accent-[#C8102E]"
              />
              <span>Pin</span>
            </label>
          </div>

          {/* LOGIN FORM */}
          {category === 'login' && (
            <>
              <div>
                <label className="text-xs font-semibold text-[#0F172A]">
                  Username or Email
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  data-1p-ignore="true"
                  data-lpignore="true"
                  placeholder="account@example.com"
                  className={inputClass}
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#0F172A]">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => handleQuickGenerate('login')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#C8102E] hover:underline"
                  >
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    <span>Generate Strong</span>
                  </button>
                </div>
                <div className="relative mt-1.5">
                  <input
                    type={showSecretInput ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    data-1p-ignore="true"
                    data-lpignore="true"
                    placeholder="Enter or generate password"
                    className="min-h-[44px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] py-2.5 pl-3.5 pr-12 font-mono text-sm text-[#0F172A] focus:border-[#0F172A] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecretInput((v) => !v)}
                    className="absolute right-1 top-1/2 flex min-h-[40px] min-w-[40px] -translate-y-1/2 items-center justify-center rounded-lg text-[#475569]"
                    aria-label={showSecretInput ? 'Hide password' : 'Show password'}
                  >
                    {showSecretInput ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
                {password.length > 0 && (
                  <p className="mt-1.5 text-xs text-[#475569] tabular-nums">
                    {loginStrength.label} · {loginStrength.entropyBits} bits entropy
                  </p>
                )}
              </div>

              <div>
                <label className="text-xs font-semibold text-[#0F172A]">
                  Website URL
                </label>
                <input
                  type="url"
                  inputMode="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="https://example.com"
                  className={inputClass}
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[#0F172A]">
                  Encrypted Notes
                </label>
                <textarea
                  rows={3}
                  value={loginNotes}
                  onChange={(e) => setLoginNotes(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Security questions, account references..."
                  className={inputClass}
                />
              </div>
            </>
          )}

          {/* NOTE / RECOVERY KEY FORM */}
          {category === 'note' && (
            <>
              <div className="flex items-center gap-2 rounded-xl bg-[#F6F7F9] p-1">
                <button
                  type="button"
                  onClick={() => setIsRecoveryPhrase(false)}
                  className={`min-h-[40px] flex-1 rounded-lg text-xs font-semibold transition-colors ${
                    !isRecoveryPhrase
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-[#475569]'
                  }`}
                >
                  Secure Note
                </button>
                <button
                  type="button"
                  onClick={() => setIsRecoveryPhrase(true)}
                  className={`min-h-[40px] flex-1 rounded-lg text-xs font-semibold transition-colors ${
                    isRecoveryPhrase
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-[#475569]'
                  }`}
                >
                  Recovery Seed Phrase
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#0F172A]">
                    {isRecoveryPhrase
                      ? 'Space-Separated Recovery Words'
                      : 'Encrypted Note Body'}
                  </label>
                  {isRecoveryPhrase && (
                    <span className="font-mono text-xs text-[#475569] tabular-nums">
                      {seedWordCount} words
                    </span>
                  )}
                </div>
                <textarea
                  rows={5}
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  data-1p-ignore="true"
                  data-lpignore="true"
                  placeholder={
                    isRecoveryPhrase
                      ? 'Enter 12 or 24 recovery words separated by spaces'
                      : 'Enter confidential notes, SSH keys, or backup codes...'
                  }
                  className={`${inputClass} font-mono text-xs`}
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[#0F172A]">
                  Reference Label (optional)
                </label>
                <input
                  type="text"
                  value={noteTags}
                  onChange={(e) => setNoteTags(e.target.value)}
                  autoComplete="off"
                  placeholder="e.g. Cold Storage, Legal, Backup Codes"
                  className={inputClass}
                />
              </div>
            </>
          )}

          {/* CARD / BANK FORM */}
          {category === 'card' && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold text-[#0F172A]">
                    Cardholder Name
                  </label>
                  <input
                    type="text"
                    value={cardholderName}
                    onChange={(e) => setCardholderName(e.target.value)}
                    autoComplete="off"
                    placeholder="Full name on card"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#0F172A]">
                    Issuing Bank
                  </label>
                  <input
                    type="text"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    autoComplete="off"
                    placeholder="e.g. Zürcher Kantonalbank"
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#0F172A]">
                    Card or Account Number
                  </label>
                  <span className="font-mono text-[11px] text-[#475569] tabular-nums">
                    Digits only (8–19)
                  </span>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9 ]*"
                  maxLength={23}
                  value={cardNumber}
                  onChange={(e) => {
                    const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 19);
                    setCardNumber(formatCardNumberGrouped(digitsOnly));
                  }}
                  autoComplete="off"
                  spellCheck={false}
                  data-1p-ignore="true"
                  placeholder="4000 1234 5678 9010"
                  className={`${inputClass} font-mono tracking-wider tabular-nums`}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold text-[#0F172A]">
                    Expiration Date (MM / YYYY)
                  </label>
                  <div className="mt-1.5 grid grid-cols-2 gap-2">
                    <select
                      aria-label="Expiration month"
                      value={expiryMonth}
                      onChange={(e) => setExpiryMonth(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-3 py-2.5 font-mono text-sm text-[#0F172A] focus:border-[#0F172A] focus:bg-white tabular-nums"
                    >
                      <option value="">MM</option>
                      {EXPIRY_MONTHS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Expiration year"
                      value={expiryYear}
                      onChange={(e) => setExpiryYear(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-3 py-2.5 font-mono text-sm text-[#0F172A] focus:border-[#0F172A] focus:bg-white tabular-nums"
                    >
                      <option value="">YYYY</option>
                      {EXPIRY_YEARS.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-[#0F172A]">
                        CVV
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowCardSecrets((v) => !v)}
                        className="text-[11px] font-medium text-[#475569] hover:text-[#0F172A]"
                      >
                        {showCardSecrets ? 'Hide' : 'Show'}
                      </button>
                    </div>
                    <input
                      type={showCardSecrets ? 'text' : 'password'}
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={4}
                      value={cvv}
                      onChange={(e) =>
                        setCvv(e.target.value.replace(/\D/g, '').slice(0, 4))
                      }
                      autoComplete="off"
                      placeholder="3–4 digits"
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#0F172A]">
                      PIN
                    </label>
                    <input
                      type={showCardSecrets ? 'text' : 'password'}
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={8}
                      value={pin}
                      onChange={(e) =>
                        setPin(e.target.value.replace(/\D/g, '').slice(0, 8))
                      }
                      autoComplete="off"
                      placeholder="4–8 digits"
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-[#0F172A]">
                  IBAN / Routing Number (optional)
                </label>
                <input
                  type="text"
                  maxLength={34}
                  value={routingOrIban}
                  onChange={(e) =>
                    setRoutingOrIban(
                      e.target.value
                        .replace(/[^a-zA-Z0-9\s-]/g, '')
                        .toUpperCase()
                        .slice(0, 34),
                    )
                  }
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="CH93 0076 2011 6238 5295 7"
                  className={`${inputClass} font-mono uppercase`}
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[#0F172A]">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={cardNotes}
                  onChange={(e) => setCardNotes(e.target.value)}
                  autoComplete="off"
                  placeholder="Support phone, billing zip..."
                  className={inputClass}
                />
              </div>
            </>
          )}

          {/* IDENTITY / WI-FI FORM */}
          {category === 'identity_wifi' && (
            <>
              <div className="flex items-center gap-2 rounded-xl bg-[#F6F7F9] p-1">
                <button
                  type="button"
                  onClick={() => setSubtype('identity')}
                  className={`min-h-[40px] flex-1 rounded-lg text-xs font-semibold transition-colors ${
                    subtype === 'identity'
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-[#475569]'
                  }`}
                >
                  Identity Document
                </button>
                <button
                  type="button"
                  onClick={() => setSubtype('wifi')}
                  className={`min-h-[40px] flex-1 rounded-lg text-xs font-semibold transition-colors ${
                    subtype === 'wifi'
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-[#475569]'
                  }`}
                >
                  Wi-Fi Network Key
                </button>
              </div>

              {subtype === 'identity' ? (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="text-xs font-semibold text-[#0F172A]">
                        Document Type
                      </label>
                      <input
                        type="text"
                        value={documentType}
                        onChange={(e) => setDocumentType(e.target.value)}
                        autoComplete="off"
                        placeholder="Passport, National ID, Driver License"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#0F172A]">
                        Full Legal Name
                      </label>
                      <input
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        autoComplete="off"
                        placeholder="Name on document"
                        className={inputClass}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#0F172A]">
                      Document Number
                    </label>
                    <input
                      type="text"
                      value={documentNumber}
                      onChange={(e) => setDocumentNumber(e.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="text-xs font-semibold text-[#0F172A]">
                        Issuing Authority
                      </label>
                      <input
                        type="text"
                        value={issuingAuthority}
                        onChange={(e) => setIssuingAuthority(e.target.value)}
                        autoComplete="off"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#0F172A]">
                        Issue Date
                      </label>
                      <input
                        type="date"
                        max="2100-12-31"
                        value={issueDate}
                        onChange={(e) => setIssueDate(e.target.value)}
                        className={`${inputClass} font-mono tabular-nums`}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#0F172A]">
                        Expiry Date
                      </label>
                      <input
                        type="date"
                        min={issueDate || undefined}
                        max="2100-12-31"
                        value={expiryDate}
                        onChange={(e) => setExpiryDate(e.target.value)}
                        className={`${inputClass} font-mono tabular-nums`}
                      />
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="text-xs font-semibold text-[#0F172A]">
                        Network Name (SSID)
                      </label>
                      <input
                        type="text"
                        value={ssid}
                        onChange={(e) => setSsid(e.target.value)}
                        autoComplete="off"
                        placeholder="Home_5G_Secure"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#0F172A]">
                        Security Protocol
                      </label>
                      <select
                        value={wifiSecurity}
                        onChange={(e) =>
                          setWifiSecurity(
                            e.target.value as
                              | 'WPA3'
                              | 'WPA2'
                              | 'WPA2/WPA3'
                              | 'WEP'
                              | 'Open',
                          )
                        }
                        className={inputClass}
                      >
                        <option value="WPA3">WPA3 Personal</option>
                        <option value="WPA2/WPA3">WPA2 / WPA3</option>
                        <option value="WPA2">WPA2 Personal</option>
                        <option value="WEP">WEP (Legacy)</option>
                        <option value="Open">Open</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#0F172A]">
                        Wi-Fi Password
                      </label>
                      <button
                        type="button"
                        onClick={() => handleQuickGenerate('wifi')}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#C8102E] hover:underline"
                      >
                        <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        <span>Generate Key</span>
                      </button>
                    </div>
                    <div className="relative mt-1.5">
                      <input
                        type={showSecretInput ? 'text' : 'password'}
                        value={wifiPassword}
                        onChange={(e) => setWifiPassword(e.target.value)}
                        autoComplete="off"
                        spellCheck={false}
                        data-1p-ignore="true"
                        data-lpignore="true"
                        className="min-h-[44px] w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] py-2.5 pl-3.5 pr-12 font-mono text-sm text-[#0F172A] focus:border-[#0F172A] focus:bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSecretInput((v) => !v)}
                        className="absolute right-1 top-1/2 flex min-h-[40px] min-w-[40px] -translate-y-1/2 items-center justify-center rounded-lg text-[#475569]"
                        aria-label={
                          showSecretInput ? 'Hide Wi-Fi password' : 'Show Wi-Fi password'
                        }
                      >
                        {showSecretInput ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-[#0F172A]">
                      Router Admin URL (optional)
                    </label>
                    <input
                      type="url"
                      inputMode="url"
                      value={routerAdminUrl}
                      onChange={(e) => setRouterAdminUrl(e.target.value)}
                      autoComplete="off"
                      placeholder="http://192.168.1.1"
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                </>
              )}

              <div>
                <label className="text-xs font-semibold text-[#0F172A]">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={idWifiNotes}
                  onChange={(e) => setIdWifiNotes(e.target.value)}
                  autoComplete="off"
                  className={inputClass}
                />
              </div>
            </>
          )}
        </div>

        {/* Sticky Footer CTA */}
        <div className="flex items-center justify-end gap-3 border-t border-[#E2E6EC] px-5 py-4 sm:px-6 pb-safe">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] rounded-xl border border-[#E2E6EC] bg-white px-4 py-2.5 text-xs font-semibold text-[#475569] hover:bg-[#F6F7F9]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] rounded-xl bg-[#C8102E] px-6 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#A50D26] disabled:opacity-50"
          >
            {saving ? 'Encrypting...' : 'Encrypt & Save'}
          </button>
        </div>
      </form>
    </div>
  );
};
