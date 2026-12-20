import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Pencil,
  Shield,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { VaultItem } from '../types/vault';
import { sanitizeExternalUrl } from '../lib/crypto';
import {
  evaluatePasswordStrength,
  formatCardNumberGrouped,
  formatCardNumberMasked,
} from '../lib/passwordUtils';
import { CategoryIcon, getItemCategoryLabel } from './VaultList';
import { triggerHaptic } from '../lib/androidBridge';

interface ItemDetailProps {
  item: VaultItem;
  hapticsEnabled?: boolean;
  onEdit: (item: VaultItem) => void;
  onDelete: (itemId: string) => Promise<void>;
  onToggleFavorite: (item: VaultItem) => Promise<void>;
  onCopySecret: (value: string, label: string) => Promise<void>;
  onCloseMobile?: () => void;
}

const AUTO_RE_MASK_SECONDS = 15;

function formatIsoDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(year, month - 1, day);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day
  ) {
    return value;
  }
  return dt.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export const ItemDetail: React.FC<ItemDetailProps> = ({
  item,
  hapticsEnabled = true,
  onEdit,
  onDelete,
  onToggleFavorite,
  onCopySecret,
  onCloseMobile,
}) => {
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [maskCountdown, setMaskCountdown] = useState(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Reset reveal state immediately when switching items
  useEffect(() => {
    setRevealedKey(null);
    setMaskCountdown(0);
    setConfirmDelete(false);
  }, [item.id]);

  // 15-second auto-re-mask timer to defend against unattended screen/DOM scraping
  useEffect(() => {
    if (!revealedKey) return;
    setMaskCountdown(AUTO_RE_MASK_SECONDS);
    const interval = window.setInterval(() => {
      setMaskCountdown((prev) => {
        if (prev <= 1) {
          setRevealedKey(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [revealedKey]);

  const toggleReveal = (key: string) => {
    void triggerHaptic('selection', hapticsEnabled);
    setRevealedKey((current) => (current === key ? null : key));
  };

  const handleCopy = async (key: string, value: string, label: string) => {
    if (!value) return;
    await onCopySecret(value, label);
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 1600);
  };

  const renderSecretRow = (
    fieldKey: string,
    label: string,
    secretValue: string,
    options?: {
      maskedPreview?: string;
      formatter?: (v: string) => string;
      isSensitive?: boolean;
      extraMeta?: string;
    },
  ) => {
    if (!secretValue) return null;
    const isSensitive = options?.isSensitive ?? true;
    const isRevealed = !isSensitive || revealedKey === fieldKey;

    // CRITICAL ANTI-SCRAPING: Plaintext secret is omitted from DOM completely while masked
    const formattedRevealed = options?.formatter
      ? options.formatter(secretValue)
      : secretValue;
    const displayValue = isRevealed
      ? formattedRevealed || secretValue
      : (options?.maskedPreview ?? '••••••••••••••••');

    return (
      <div className="border-b border-[#E2E6EC] py-4 last:border-b-0">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#475569]">{label}</span>
          {isSensitive && isRevealed && (
            <span className="font-mono text-[11px] font-medium text-[#C8102E] tabular-nums">
              Auto-hiding in {maskCountdown}s
            </span>
          )}
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-3">
          {isSensitive && !isRevealed ? (
            <button
              type="button"
              onClick={() => toggleReveal(fieldKey)}
              className="min-h-[40px] min-w-0 flex-1 break-all rounded-lg py-1 text-left font-mono text-sm tracking-widest text-[#475569] transition-colors hover:text-[#0F172A] select-none"
              aria-label={`Tap to reveal ${label}`}
            >
              {displayValue}
            </button>
          ) : (
            <div
              className={`min-w-0 flex-1 break-all text-sm ${
                isSensitive
                  ? 'font-mono font-medium text-[#0F172A] select-text'
                  : 'font-medium text-[#0F172A] select-text'
              }`}
            >
              {displayValue}
            </div>
          )}
          <div className="flex items-center gap-1 shrink-0">
            {isSensitive && (
              <button
                type="button"
                onClick={() => toggleReveal(fieldKey)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#E2E6EC] bg-white text-[#475569] transition-colors hover:bg-[#F6F7F9] hover:text-[#0F172A]"
                aria-label={isRevealed ? `Hide ${label}` : `Reveal ${label}`}
              >
                {isRevealed ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => handleCopy(fieldKey, secretValue, label)}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#E2E6EC] bg-white text-[#0F172A] transition-colors hover:bg-[#F6F7F9]"
              aria-label={`Copy ${label}`}
            >
              {copiedKey === fieldKey ? (
                <Check className="h-4 w-4 text-[#047857]" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
        {options?.extraMeta && (
          <p className="mt-1.5 text-xs text-[#475569] tabular-nums">
            {options.extraMeta}
          </p>
        )}
      </div>
    );
  };

  const loginStrength =
    item.category === 'login' && item.fields.password
      ? evaluatePasswordStrength(item.fields.password)
      : null;

  const safeLoginUrl =
    item.category === 'login' ? sanitizeExternalUrl(item.fields.url) : null;
  const safeRouterUrl =
    item.category === 'identity_wifi' && item.fields.subtype === 'wifi'
      ? sanitizeExternalUrl(item.fields.routerAdminUrl)
      : null;

  const hasAnyDetails = (() => {
    switch (item.category) {
      case 'login':
        return Boolean(
          item.fields.username ||
            item.fields.password ||
            item.fields.url ||
            item.fields.notes,
        );
      case 'note':
        return Boolean(
          (item.fields.isRecoveryPhrase && item.fields.recoveryWords.length > 0) ||
            (!item.fields.isRecoveryPhrase && item.fields.body) ||
            item.fields.tags,
        );
      case 'card':
        return Boolean(
          item.fields.cardholderName ||
            item.fields.cardNumber ||
            item.fields.expiry ||
            item.fields.cvv ||
            item.fields.pin ||
            item.fields.bankName ||
            item.fields.routingOrIban ||
            item.fields.notes,
        );
      case 'identity_wifi':
        if (item.fields.subtype === 'wifi') {
          return Boolean(
            item.fields.ssid ||
              item.fields.wifiSecurity ||
              item.fields.wifiPassword ||
              item.fields.routerAdminUrl ||
              item.fields.notes,
          );
        }
        return Boolean(
          item.fields.documentType ||
            item.fields.fullName ||
            item.fields.documentNumber ||
            item.fields.issuingAuthority ||
            item.fields.issueDate ||
            item.fields.expiryDate ||
            item.fields.notes,
        );
    }
  })();

  return (
    <div className="flex h-full flex-col bg-white">
      {/* Detail Top Header */}
      <div className="flex items-start justify-between gap-4 border-b border-[#E2E6EC] px-5 py-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#0F172A] text-white">
            <CategoryIcon item={item} className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold tracking-tight text-[#0F172A]">
              {item.title}
            </h2>
            <p className="mt-0.5 text-xs text-[#475569] tabular-nums">
              {getItemCategoryLabel(item)} · Updated{' '}
              {new Date(item.updatedAt).toLocaleDateString()}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onToggleFavorite(item)}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#E2E6EC] bg-white text-[#475569] transition-colors hover:bg-[#F6F7F9]"
            aria-label={
              item.favorite ? 'Remove from favorites' : 'Add to favorites'
            }
          >
            <Star
              className={`h-4 w-4 ${
                item.favorite
                  ? 'fill-[#C8102E] text-[#C8102E]'
                  : 'text-[#475569]'
              }`}
            />
          </button>
          <button
            type="button"
            onClick={() => onEdit(item)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#E2E6EC] bg-white px-3.5 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#F6F7F9] whitespace-nowrap"
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Edit</span>
          </button>
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#E2E6EC] bg-white text-[#475569] lg:hidden"
              aria-label="Close item detail"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-5 py-2 sm:px-6">
        {/* Anti-scraping hint */}
        <div className="my-3 flex items-center gap-2 text-xs text-[#475569]">
          <Shield className="h-3.5 w-3.5 shrink-0 text-[#047857]" aria-hidden="true" />
          <span>
            Secrets stay excluded from the page DOM until revealed. Copying clears clipboard automatically.
          </span>
        </div>

        {!hasAnyDetails && (
          <div className="my-6 rounded-2xl border border-[#E2E6EC] bg-[#F6F7F9] px-5 py-6 text-center">
            <p className="text-sm font-medium text-[#0F172A]">No fields stored yet</p>
            <p className="mt-1 text-xs text-[#475569]">
              Tap Edit above to add encrypted details to this entry.
            </p>
          </div>
        )}

        {/* LOGIN FIELDS */}
        {item.category === 'login' && (
          <div>
            {renderSecretRow('username', 'Username / Email', item.fields.username, {
              isSensitive: false,
            })}
            {renderSecretRow('password', 'Password', item.fields.password, {
              isSensitive: true,
              extraMeta: loginStrength
                ? `Strength: ${loginStrength.label} · ${loginStrength.entropyBits} bits entropy`
                : undefined,
            })}
            {item.fields.url && (
              <div className="border-b border-[#E2E6EC] py-4">
                <span className="text-xs font-medium text-[#475569]">
                  Website URL
                </span>
                <div className="mt-1.5 flex items-center justify-between gap-3">
                  <span className="truncate font-mono text-xs text-[#0F172A]">
                    {item.fields.url}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    {safeLoginUrl && (
                      <a
                        href={safeLoginUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#E2E6EC] bg-white text-[#0F172A] hover:bg-[#F6F7F9]"
                        aria-label="Open website in new tab"
                      >
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy('url', item.fields.url, 'Website URL')
                      }
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#E2E6EC] bg-white text-[#0F172A] hover:bg-[#F6F7F9]"
                      aria-label="Copy Website URL"
                    >
                      {copiedKey === 'url' ? (
                        <Check className="h-4 w-4 text-[#047857]" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}
            {item.fields.notes &&
              renderSecretRow('notes', 'Private Notes', item.fields.notes, {
                isSensitive: true,
                maskedPreview: 'Tap Reveal to view encrypted note',
              })}
          </div>
        )}

        {/* SECURE NOTE / RECOVERY SEED PHRASE */}
        {item.category === 'note' && (
          <div>
            {item.fields.isRecoveryPhrase ? (
              <div className="border-b border-[#E2E6EC] py-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#475569]">
                    Recovery Seed Phrase ({item.fields.recoveryWords.length} words)
                  </span>
                  {revealedKey === 'seed' && (
                    <span className="font-mono text-[11px] font-medium text-[#C8102E] tabular-nums">
                      Auto-hiding in {maskCountdown}s
                    </span>
                  )}
                </div>

                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleReveal('seed')}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E2E6EC] bg-white px-4 text-xs font-semibold text-[#0F172A] hover:bg-[#F6F7F9]"
                  >
                    {revealedKey === 'seed' ? (
                      <>
                        <EyeOff className="h-4 w-4" />
                        <span>Hide Seed Words</span>
                      </>
                    ) : (
                      <>
                        <Eye className="h-4 w-4" />
                        <span>Reveal Seed Grid</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        'seed',
                        item.fields.recoveryWords.join(' '),
                        'Recovery Phrase',
                      )
                    }
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E2E6EC] bg-white px-4 text-xs font-semibold text-[#0F172A] hover:bg-[#F6F7F9]"
                  >
                    {copiedKey === 'seed' ? (
                      <Check className="h-4 w-4 text-[#047857]" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                    <span>Copy Phrase</span>
                  </button>
                </div>

                {revealedKey === 'seed' ? (
                  <ol className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {item.fields.recoveryWords.map((word, idx) => (
                      <li
                        key={`${idx}-${word.length}`}
                        className="flex items-center gap-2 rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-3 py-2 font-mono text-xs tabular-nums"
                      >
                        <span className="text-[#475569]">
                          {String(idx + 1).padStart(2, '0')}.
                        </span>
                        <span className="font-semibold text-[#0F172A]">
                          {word}
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <button
                    type="button"
                    onClick={() => toggleReveal('seed')}
                    className="mt-4 w-full rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 py-6 text-center text-xs text-[#475569] transition-colors hover:border-[#0F172A]/30 hover:text-[#0F172A] select-none"
                  >
                    {item.fields.recoveryWords.length} encrypted recovery words sealed from DOM view. Tap to reveal.
                  </button>
                )}
              </div>
            ) : (
              renderSecretRow('note-body', 'Encrypted Note Content', item.fields.body, {
                isSensitive: true,
                maskedPreview: 'Tap Reveal to view encrypted content',
              })
            )}
            {item.fields.tags && (
              <div className="py-4">
                <span className="text-xs font-medium text-[#475569]">
                  Reference Labels
                </span>
                <p className="mt-1 text-sm text-[#0F172A]">{item.fields.tags}</p>
              </div>
            )}
          </div>
        )}

        {/* PAYMENT CARD & BANK DETAILS */}
        {item.category === 'card' && (
          <div>
            {renderSecretRow(
              'cardholder',
              'Cardholder Name',
              item.fields.cardholderName,
              { isSensitive: false },
            )}
            {renderSecretRow('cardNumber', 'Card / Account Number', item.fields.cardNumber, {
              isSensitive: true,
              maskedPreview: formatCardNumberMasked(item.fields.cardNumber),
              formatter: formatCardNumberGrouped,
            })}
            {renderSecretRow('expiry', 'Expiration Date', item.fields.expiry, {
              isSensitive: false,
            })}
            {renderSecretRow('cvv', 'Security Code (CVV)', item.fields.cvv, {
              isSensitive: true,
              maskedPreview: '•••',
            })}
            {renderSecretRow('pin', 'Card PIN', item.fields.pin, {
              isSensitive: true,
              maskedPreview: '••••',
            })}
            {renderSecretRow('bank', 'Issuing Bank', item.fields.bankName, {
              isSensitive: false,
            })}
            {renderSecretRow(
              'iban',
              'IBAN / Routing Number',
              item.fields.routingOrIban,
              {
                isSensitive: true,
                maskedPreview: '•••• •••• •••• ••••',
              },
            )}
            {renderSecretRow('card-notes', 'Notes', item.fields.notes, {
              isSensitive: true,
              maskedPreview: 'Tap Reveal to view notes',
            })}
          </div>
        )}

        {/* IDENTITY DOCUMENT & WI-FI KEY */}
        {item.category === 'identity_wifi' &&
          (item.fields.subtype === 'wifi' ? (
            <div>
              {renderSecretRow('ssid', 'Network Name (SSID)', item.fields.ssid, {
                isSensitive: false,
              })}
              {renderSecretRow(
                'wifi-sec',
                'Encryption Protocol',
                item.fields.wifiSecurity,
                { isSensitive: false },
              )}
              {renderSecretRow(
                'wifi-pass',
                'Wi-Fi Password',
                item.fields.wifiPassword,
                { isSensitive: true },
              )}
              {item.fields.routerAdminUrl && (
                <div className="border-b border-[#E2E6EC] py-4">
                  <span className="text-xs font-medium text-[#475569]">
                    Router Admin Portal
                  </span>
                  <div className="mt-1.5 flex items-center justify-between gap-3">
                    <span className="truncate font-mono text-xs text-[#0F172A]">
                      {item.fields.routerAdminUrl}
                    </span>
                    {safeRouterUrl && (
                      <a
                        href={safeRouterUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#E2E6EC] bg-white text-[#0F172A] hover:bg-[#F6F7F9]"
                        aria-label="Open router admin address"
                      >
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    )}
                  </div>
                </div>
              )}
              {renderSecretRow('wifi-notes', 'Notes', item.fields.notes, {
                isSensitive: true,
                maskedPreview: 'Tap Reveal to view notes',
              })}
            </div>
          ) : (
            <div>
              {renderSecretRow(
                'doc-type',
                'Document Type',
                item.fields.documentType,
                { isSensitive: false },
              )}
              {renderSecretRow('full-name', 'Full Legal Name', item.fields.fullName, {
                isSensitive: false,
              })}
              {renderSecretRow(
                'doc-num',
                'Document / Passport Number',
                item.fields.documentNumber,
                { isSensitive: true },
              )}
              {renderSecretRow(
                'authority',
                'Issuing Authority',
                item.fields.issuingAuthority,
                { isSensitive: false },
              )}
              {renderSecretRow('issue-date', 'Issue Date', item.fields.issueDate, {
                isSensitive: false,
                formatter: formatIsoDate,
              })}
              {renderSecretRow('expiry-date', 'Expiry Date', item.fields.expiryDate, {
                isSensitive: false,
                formatter: formatIsoDate,
              })}
              {renderSecretRow('id-notes', 'Notes', item.fields.notes, {
                isSensitive: true,
                maskedPreview: 'Tap Reveal to view notes',
              })}
            </div>
          ))}
      </div>

      {/* Delete Footer */}
      <div className="border-t border-[#E2E6EC] bg-[#F6F7F9]/60 px-5 py-3.5 sm:px-6">
        {confirmDelete ? (
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-semibold text-[#C8102E]">
              Permanently delete this entry?
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="min-h-[40px] rounded-xl border border-[#E2E6EC] bg-white px-3.5 text-xs font-semibold text-[#475569]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => onDelete(item.id)}
                className="min-h-[40px] rounded-xl bg-[#C8102E] px-3.5 text-xs font-semibold text-white hover:bg-[#A50D26]"
              >
                Delete
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-medium text-[#475569] transition-colors hover:text-[#C8102E]"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Delete Entry</span>
          </button>
        )}
      </div>
    </div>
  );
};
