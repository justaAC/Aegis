import React, { useEffect, useState } from 'react';
import { Check, Copy, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  DEFAULT_GENERATOR_OPTIONS,
  evaluatePasswordStrength,
  generateSecret,
  type PasswordGeneratorOptions,
} from '../lib/passwordUtils';

interface PasswordGeneratorProps {
  onCopySecret: (value: string, label: string) => Promise<void>;
  onCreateLoginWithPassword: (password: string) => void;
}

export const PasswordGenerator: React.FC<PasswordGeneratorProps> = ({
  onCopySecret,
  onCreateLoginWithPassword,
}) => {
  const [options, setOptions] = useState<PasswordGeneratorOptions>(
    DEFAULT_GENERATOR_OPTIONS,
  );
  const [secret, setSecret] = useState(() =>
    generateSecret(DEFAULT_GENERATOR_OPTIONS),
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setSecret(generateSecret(options));
    setCopied(false);
  }, [options]);

  const regenerate = () => {
    setSecret(generateSecret(options));
    setCopied(false);
  };

  const handleCopy = async () => {
    await onCopySecret(secret, 'Generated Password');
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const strength = evaluatePasswordStrength(secret);

  const toggleCharset = (
    key: 'uppercase' | 'lowercase' | 'numbers' | 'symbols',
  ) => {
    setOptions((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (
        !next.uppercase &&
        !next.lowercase &&
        !next.numbers &&
        !next.symbols
      ) {
        return prev;
      }
      return next;
    });
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 lg:py-8">
      <div className="mb-6">
        <h1 className="text-xl font-bold tracking-tight text-[#0F172A] sm:text-2xl">
          Cryptographic Generator
        </h1>
        <p className="mt-1 text-xs text-[#475569] sm:text-sm">
          Generated offline using unbiased hardware randomness via Web Crypto.
        </p>
      </div>

      {/* Output Card */}
      <div className="rounded-2xl border border-[#E2E6EC] bg-white p-5 sm:p-6">
        <div className="rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] p-4 sm:p-5">
          <div className="break-all font-mono text-base font-semibold leading-relaxed text-[#0F172A] sm:text-lg">
            {secret}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E6EC] pt-3 text-xs text-[#475569] tabular-nums">
            <span
              className={`inline-flex items-center gap-1.5 font-semibold ${
                strength.score <= 1
                  ? 'text-[#C8102E]'
                  : strength.score === 2
                    ? 'text-[#B45309]'
                    : 'text-[#047857]'
              }`}
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {strength.label}
            </span>
            <span className="font-mono">
              {strength.entropyBits} bits entropy · {strength.crackEstimate}
            </span>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1E293B]"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4 text-emerald-400" />
                <span>Copied to Clipboard</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" />
                <span>Copy Secret</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={regenerate}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#E2E6EC] bg-white px-4 py-2.5 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#F6F7F9]"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Regenerate</span>
          </button>

          <button
            type="button"
            onClick={() => onCreateLoginWithPassword(secret)}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#C8102E]/30 bg-[#C8102E]/5 px-4 py-2.5 text-xs font-semibold text-[#C8102E] transition-colors hover:bg-[#C8102E]/10"
          >
            <Plus className="h-4 w-4" />
            <span>Save as Login</span>
          </button>
        </div>
      </div>

      {/* Controls Card */}
      <div className="mt-5 rounded-2xl border border-[#E2E6EC] bg-white p-5 sm:p-6">
        {/* Mode Switch */}
        <div className="flex items-center gap-1.5 rounded-xl bg-[#F6F7F9] p-1">
          <button
            type="button"
            onClick={() => setOptions((prev) => ({ ...prev, mode: 'random' }))}
            className={`min-h-[42px] flex-1 rounded-lg text-xs font-semibold transition-colors ${
              options.mode === 'random'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            Random Characters
          </button>
          <button
            type="button"
            onClick={() =>
              setOptions((prev) => ({ ...prev, mode: 'passphrase' }))
            }
            className={`min-h-[42px] flex-1 rounded-lg text-xs font-semibold transition-colors ${
              options.mode === 'passphrase'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            Diceware Passphrase
          </button>
        </div>

        {options.mode === 'random' ? (
          <div className="mt-6 space-y-5">
            <div>
              <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
                <label htmlFor="pw-length-slider">Character Length</label>
                <span className="font-mono text-sm tabular-nums">
                  {options.length}
                </span>
              </div>
              <input
                id="pw-length-slider"
                type="range"
                min={10}
                max={64}
                value={options.length}
                onChange={(e) =>
                  setOptions((prev) => ({
                    ...prev,
                    length: Number(e.target.value),
                  }))
                }
                className="mt-2 h-2 w-full cursor-pointer accent-[#C8102E]"
              />
              <div className="mt-1 flex justify-between font-mono text-[11px] text-[#475569] tabular-nums">
                <span>10</span>
                <span>24</span>
                <span>40</span>
                <span>64</span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {(
                [
                  ['uppercase', 'Uppercase Letters (A-Z)'],
                  ['lowercase', 'Lowercase Letters (a-z)'],
                  ['numbers', 'Digits (0-9)'],
                  ['symbols', 'Symbols (!@#$%^&*)'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex min-h-[48px] cursor-pointer items-center justify-between rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 py-2.5 text-xs font-medium text-[#0F172A]"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={options[key]}
                    onChange={() => toggleCharset(key)}
                    className="h-4 w-4 accent-[#C8102E]"
                  />
                </label>
              ))}
            </div>

            <label className="flex min-h-[48px] cursor-pointer items-center justify-between rounded-xl border border-[#E2E6EC] bg-white px-4 py-2.5 text-xs font-medium text-[#0F172A]">
              <span>Exclude Ambiguous Characters (l, I, 1, O, 0)</span>
              <input
                type="checkbox"
                checked={options.excludeAmbiguous}
                onChange={(e) =>
                  setOptions((prev) => ({
                    ...prev,
                    excludeAmbiguous: e.target.checked,
                  }))
                }
                className="h-4 w-4 accent-[#C8102E]"
              />
            </label>
          </div>
        ) : (
          <div className="mt-6 space-y-5">
            <div>
              <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
                <label htmlFor="word-count-slider">Word Count</label>
                <span className="font-mono text-sm tabular-nums">
                  {options.wordCount} words
                </span>
              </div>
              <input
                id="word-count-slider"
                type="range"
                min={3}
                max={9}
                value={options.wordCount}
                onChange={(e) =>
                  setOptions((prev) => ({
                    ...prev,
                    wordCount: Number(e.target.value),
                  }))
                }
                className="mt-2 h-2 w-full cursor-pointer accent-[#C8102E]"
              />
            </div>

            <div>
              <span className="text-xs font-semibold text-[#0F172A]">
                Word Separator
              </span>
              <div className="mt-2 grid grid-cols-4 gap-2">
                {(
                  [
                    ['-', 'Hyphen (-)'],
                    ['.', 'Dot (.)'],
                    ['_', 'Underscore'],
                    [' ', 'Space'],
                  ] as const
                ).map(([sep, label]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() =>
                      setOptions((prev) => ({ ...prev, separator: sep }))
                    }
                    className={`min-h-[42px] rounded-xl border text-xs font-semibold transition-colors ${
                      options.separator === sep
                        ? 'border-[#0F172A] bg-[#0F172A] text-white'
                        : 'border-[#E2E6EC] bg-[#F6F7F9] text-[#475569]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <label className="flex min-h-[48px] cursor-pointer items-center justify-between rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 py-2.5 text-xs font-medium text-[#0F172A]">
                <span>Capitalize Words</span>
                <input
                  type="checkbox"
                  checked={options.capitalizeWords}
                  onChange={(e) =>
                    setOptions((prev) => ({
                      ...prev,
                      capitalizeWords: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 accent-[#C8102E]"
                />
              </label>
              <label className="flex min-h-[48px] cursor-pointer items-center justify-between rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 py-2.5 text-xs font-medium text-[#0F172A]">
                <span>Include Random Number</span>
                <input
                  type="checkbox"
                  checked={options.includeWordNumber}
                  onChange={(e) =>
                    setOptions((prev) => ({
                      ...prev,
                      includeWordNumber: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 accent-[#C8102E]"
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
