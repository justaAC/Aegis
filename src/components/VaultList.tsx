import React, { useRef, useState } from 'react';
import {
  ChevronRight,
  CreditCard,
  FileKey2,
  IdCard,
  KeyRound,
  Lock,
  Plus,
  Search,
  Star,
  Wifi,
  X,
} from 'lucide-react';
import type { VaultCategory, VaultItem } from '../types/vault';
import { detectCardNetwork, formatCardNumberMasked } from '../lib/passwordUtils';
import { triggerHaptic } from '../lib/androidBridge';

export type CategoryFilter = 'all' | 'favorites' | VaultCategory;

interface VaultListProps {
  items: VaultItem[];
  selectedItemId: string | null;
  searchQuery: string;
  activeFilter: CategoryFilter;
  hapticsEnabled?: boolean;
  onSearchChange: (q: string) => void;
  onFilterChange: (filter: CategoryFilter) => void;
  onSelectItem: (item: VaultItem) => void;
  onCreateNew: (defaultCategory?: VaultCategory) => void;
  onPullToLock?: () => void;
}

const FILTER_TABS: { id: CategoryFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'login', label: 'Logins' },
  { id: 'note', label: 'Notes & Keys' },
  { id: 'card', label: 'Cards' },
  { id: 'identity_wifi', label: 'ID & Wi-Fi' },
];

const PULL_LOCK_THRESHOLD = 72;

export function getItemCategoryLabel(item: VaultItem): string {
  switch (item.category) {
    case 'login':
      return 'Login';
    case 'note':
      return item.fields.isRecoveryPhrase ? 'Recovery Key' : 'Secure Note';
    case 'card':
      return detectCardNetwork(item.fields.cardNumber);
    case 'identity_wifi':
      return item.fields.subtype === 'wifi' ? 'Wi-Fi Key' : 'Identity';
  }
}

export function getItemSubtitle(item: VaultItem): string {
  switch (item.category) {
    case 'login':
      return item.fields.username || item.fields.url || 'Encrypted credentials';
    case 'note':
      return item.fields.isRecoveryPhrase
        ? `${item.fields.recoveryWords.length || 0} recovery words sealed`
        : item.fields.tags || 'Encrypted secure note';
    case 'card':
      return `${formatCardNumberMasked(item.fields.cardNumber)}${
        item.fields.bankName ? ` · ${item.fields.bankName}` : ''
      }`;
    case 'identity_wifi':
      return item.fields.subtype === 'wifi'
        ? `${item.fields.ssid || 'Wireless network'} · ${item.fields.wifiSecurity}`
        : `${item.fields.documentType || 'Official ID'}${
            item.fields.fullName ? ` · ${item.fields.fullName}` : ''
          }`;
  }
}

export const CategoryIcon: React.FC<{ item: VaultItem; className?: string }> = ({
  item,
  className = 'h-4 w-4',
}) => {
  if (item.category === 'login') return <KeyRound className={className} aria-hidden="true" />;
  if (item.category === 'note') return <FileKey2 className={className} aria-hidden="true" />;
  if (item.category === 'card') return <CreditCard className={className} aria-hidden="true" />;
  if (item.fields.subtype === 'wifi') return <Wifi className={className} aria-hidden="true" />;
  return <IdCard className={className} aria-hidden="true" />;
};

export const VaultList: React.FC<VaultListProps> = ({
  items,
  selectedItemId,
  searchQuery,
  activeFilter,
  hapticsEnabled = true,
  onSearchChange,
  onFilterChange,
  onSelectItem,
  onCreateNew,
  onPullToLock,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pullStartYRef = useRef<number | null>(null);
  const thresholdCrossedRef = useRef(false);
  const [pullDistance, setPullDistance] = useState(0);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredItems = items
    .filter((item) => {
      if (activeFilter === 'favorites' && !item.favorite) return false;
      if (
        activeFilter !== 'all' &&
        activeFilter !== 'favorites' &&
        item.category !== activeFilter
      ) {
        return false;
      }
      if (!normalizedQuery) return true;
      const haystack = [
        item.title,
        getItemCategoryLabel(item),
        item.category === 'login' ? item.fields.username : '',
        item.category === 'login' ? item.fields.url : '',
        item.category === 'login' ? item.fields.notes : '',
        item.category === 'note' ? item.fields.tags : '',
        item.category === 'note' && !item.fields.isRecoveryPhrase
          ? item.fields.body
          : '',
        item.category === 'card' ? item.fields.bankName : '',
        item.category === 'card' ? item.fields.cardholderName : '',
        item.category === 'card' ? item.fields.notes : '',
        item.category === 'identity_wifi' ? item.fields.ssid : '',
        item.category === 'identity_wifi' ? item.fields.documentType : '',
        item.category === 'identity_wifi' ? item.fields.fullName : '',
        item.category === 'identity_wifi' ? item.fields.notes : '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    })
    .sort((a, b) => {
      if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
      return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    });

  const formatShortDate = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!onPullToLock) return;
    const scroller = scrollRef.current;
    if (!scroller || scroller.scrollTop > 0) return;
    pullStartYRef.current = e.touches[0]?.clientY ?? null;
    thresholdCrossedRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (pullStartYRef.current === null || !onPullToLock) return;
    const scroller = scrollRef.current;
    if (scroller && scroller.scrollTop > 0) {
      pullStartYRef.current = null;
      setPullDistance(0);
      return;
    }
    const delta = (e.touches[0]?.clientY ?? 0) - pullStartYRef.current;
    if (delta <= 0) {
      setPullDistance(0);
      return;
    }
    const damped = Math.min(96, Math.round(delta * 0.55));
    setPullDistance(damped);
    if (damped >= PULL_LOCK_THRESHOLD && !thresholdCrossedRef.current) {
      thresholdCrossedRef.current = true;
      void triggerHaptic('heavy', hapticsEnabled);
    } else if (damped < PULL_LOCK_THRESHOLD && thresholdCrossedRef.current) {
      thresholdCrossedRef.current = false;
    }
  };

  const handleTouchEnd = () => {
    if (pullStartYRef.current === null) return;
    const shouldLock = pullDistance >= PULL_LOCK_THRESHOLD;
    pullStartYRef.current = null;
    thresholdCrossedRef.current = false;
    setPullDistance(0);
    if (shouldLock && onPullToLock) {
      onPullToLock();
    }
  };

  const pullReady = pullDistance >= PULL_LOCK_THRESHOLD;

  return (
    <div className="flex h-full flex-col">
      {/* Search & Material 3 Filter Strip */}
      <div className="space-y-3 border-b border-[#E2E6EC] bg-white px-4 py-3.5 sm:px-5">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#475569]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder="Search vault titles, logins, banks, networks..."
            className="min-h-[44px] w-full rounded-2xl border border-[#E2E6EC] bg-[#F6F7F9] py-2.5 pl-10 pr-10 text-sm text-[#0F172A] placeholder:text-[#475569]/80 focus:border-[#0F172A] focus:bg-white"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute right-1 top-1/2 flex min-h-[40px] min-w-[40px] -translate-y-1/2 items-center justify-center rounded-lg text-[#475569] hover:text-[#0F172A]"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Interactive Segmented Category Tabs */}
        <div
          className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
          role="tablist"
          aria-label="Vault categories"
        >
          {FILTER_TABS.map((tab) => {
            const isActive = activeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  void triggerHaptic('selection', hapticsEnabled);
                  onFilterChange(tab.id);
                }}
                className={`min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-[#0F172A] text-white'
                    : 'bg-[#F6F7F9] text-[#475569] hover:bg-[#E2E6EC]/70 hover:text-[#0F172A]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Pull-to-Lock Gesture Indicator (Mobile Android Ergonomics) */}
      {pullDistance > 8 && (
        <div
          className={`flex items-center justify-center gap-2 border-b border-[#E2E6EC] px-4 py-2 text-xs font-semibold transition-colors ${
            pullReady
              ? 'bg-[#C8102E] text-white'
              : 'bg-[#F6F7F9] text-[#475569]'
          }`}
        >
          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            {pullReady
              ? 'Release to lock vault immediately'
              : 'Pull down to lock vault'}
          </span>
        </div>
      )}

      {/* Scrollable Item List */}
      <div
        ref={scrollRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="flex-1 overflow-y-auto bg-white"
      >
        {filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E2E6EC] bg-[#F6F7F9] text-[#475569]">
              <KeyRound className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-4 text-sm font-semibold text-[#0F172A]">
              {items.length === 0
                ? 'Your encrypted vault is empty'
                : 'No matching vault entries'}
            </h3>
            <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[#475569]">
              {items.length === 0
                ? 'Add your first login, payment card, recovery phrase, or document. Everything stays encrypted on this device.'
                : 'Try adjusting your search query or switching category tabs.'}
            </p>
            <button
              type="button"
              onClick={() => {
                void triggerHaptic('tap', hapticsEnabled);
                onCreateNew(
                  activeFilter !== 'all' && activeFilter !== 'favorites'
                    ? activeFilter
                    : undefined,
                );
              }}
              className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#C8102E] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#A50D26]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add First Item</span>
            </button>
          </div>
        ) : (
          <ul
            className="divide-y divide-[#E2E6EC]/80 pb-20 lg:pb-4"
            aria-label="Encrypted vault items"
          >
            {filteredItems.map((item) => {
              const isSelected = selectedItemId === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      void triggerHaptic('selection', hapticsEnabled);
                      onSelectItem(item);
                    }}
                    className={`flex min-h-[68px] w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors sm:px-5 active:bg-[#F6F7F9] ${
                      isSelected
                        ? 'bg-[#F6F7F9]'
                        : 'bg-white hover:bg-[#F6F7F9]/70'
                    }`}
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                        isSelected
                          ? 'border-[#0F172A] bg-[#0F172A] text-white'
                          : 'border-[#E2E6EC] bg-[#F6F7F9] text-[#0F172A]'
                      }`}
                    >
                      <CategoryIcon item={item} className="h-4 w-4" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-[#0F172A]">
                          {item.title}
                        </span>
                        {item.favorite && (
                          <Star
                            className="h-3.5 w-3.5 shrink-0 fill-[#C8102E] text-[#C8102E]"
                            aria-label="Favorite"
                          />
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-[#475569]">
                        {getItemSubtitle(item)}
                      </p>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[#475569]/80 tabular-nums">
                        <span>{getItemCategoryLabel(item)}</span>
                        <span aria-hidden="true">·</span>
                        <span>Updated {formatShortDate(item.updatedAt)}</span>
                      </div>
                    </div>

                    <ChevronRight
                      className={`h-4 w-4 shrink-0 ${
                        isSelected ? 'text-[#C8102E]' : 'text-[#475569]/50'
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
