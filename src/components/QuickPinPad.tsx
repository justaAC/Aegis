import React, { useCallback, useEffect, useState } from 'react';
import { Delete, Fingerprint } from 'lucide-react';
import { QUICK_PIN_LENGTH } from '../lib/quickPin';
import { triggerHaptic } from '../lib/androidBridge';

interface QuickPinPadProps {
  disabled?: boolean;
  busy?: boolean;
  errorTrigger?: number;
  hapticsEnabled?: boolean;
  showBiometricKey?: boolean;
  onBiometricPress?: () => void;
  onComplete: (pin: string) => void | Promise<void>;
  caption?: string;
}

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

export const QuickPinPad: React.FC<QuickPinPadProps> = ({
  disabled = false,
  busy = false,
  errorTrigger = 0,
  hapticsEnabled = true,
  showBiometricKey = false,
  onBiometricPress,
  onComplete,
  caption,
}) => {
  const [pin, setPin] = useState('');
  const [shaking, setShaking] = useState(false);

  // Clear and pulse on external error trigger
  useEffect(() => {
    if (errorTrigger === 0) return;
    setPin('');
    setShaking(true);
    const timer = window.setTimeout(() => setShaking(false), 360);
    return () => window.clearTimeout(timer);
  }, [errorTrigger]);

  const appendDigit = useCallback(
    (digit: string) => {
      if (disabled || busy) return;
      setPin((prev) => {
        if (prev.length >= QUICK_PIN_LENGTH) return prev;
        const next = prev + digit;
        void triggerHaptic('tap', hapticsEnabled);
        if (next.length === QUICK_PIN_LENGTH) {
          window.setTimeout(() => {
            void onComplete(next);
          }, 90);
        }
        return next;
      });
    },
    [disabled, busy, hapticsEnabled, onComplete],
  );

  const handleBackspace = useCallback(() => {
    if (disabled || busy) return;
    setPin((prev) => {
      if (!prev) return prev;
      void triggerHaptic('selection', hapticsEnabled);
      return prev.slice(0, -1);
    });
  }, [disabled, busy, hapticsEnabled]);

  // Allow hardware keyboard entry alongside touch keypad
  useEffect(() => {
    if (disabled || busy) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        appendDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [disabled, busy, appendDigit, handleBackspace]);

  return (
    <div className="flex flex-col items-center">
      {caption && (
        <p className="text-xs font-medium text-[#475569]">{caption}</p>
      )}

      {/* 6-Dot Visual PIN Indicator */}
      <div
        className={`mt-4 flex items-center justify-center gap-3.5 transition-transform duration-150 ${
          shaking ? 'translate-x-1.5' : ''
        }`}
        role="status"
        aria-label={`${pin.length} of ${QUICK_PIN_LENGTH} PIN digits entered`}
      >
        {Array.from({ length: QUICK_PIN_LENGTH }, (_, idx) => {
          const filled = idx < pin.length;
          return (
            <span
              key={idx}
              className={`h-3.5 w-3.5 rounded-full border transition-all duration-150 ${
                shaking
                  ? 'border-[#C8102E] bg-[#C8102E]'
                  : filled
                    ? 'scale-110 border-[#0F172A] bg-[#0F172A]'
                    : 'border-[#CBD5E1] bg-white'
              }`}
            />
          );
        })}
      </div>

      {/* Android Material 3 Tactile Numeric Grid */}
      <div className="mt-6 grid w-full max-w-[268px] grid-cols-3 justify-items-center gap-3.5">
        {DIGITS.map((digit) => (
          <button
            key={digit}
            type="button"
            disabled={disabled || busy}
            onClick={() => appendDigit(digit)}
            className="flex h-15 w-15 items-center justify-center rounded-full border border-[#E2E6EC] bg-[#F6F7F9] font-mono text-xl font-semibold text-[#0F172A] tabular-nums transition-transform duration-100 hover:bg-[#E2E6EC]/70 active:scale-95 active:bg-[#0F172A] active:text-white disabled:cursor-not-allowed disabled:opacity-40 select-none"
            aria-label={`Digit ${digit}`}
          >
            {digit}
          </button>
        ))}

        {/* Bottom Left Slot: Biometric shortcut or Clear */}
        {showBiometricKey && onBiometricPress ? (
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => {
              void triggerHaptic('selection', hapticsEnabled);
              onBiometricPress();
            }}
            className="flex h-15 w-15 items-center justify-center rounded-full border border-[#E2E6EC] bg-white text-[#0F172A] transition-transform duration-100 hover:bg-[#F6F7F9] active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
            aria-label="Unlock with device biometrics"
          >
            <Fingerprint className="h-6 w-6 text-[#C8102E]" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            disabled={disabled || busy || pin.length === 0}
            onClick={() => {
              void triggerHaptic('selection', hapticsEnabled);
              setPin('');
            }}
            className="flex h-15 w-15 items-center justify-center rounded-full text-xs font-semibold text-[#475569] transition-colors hover:bg-[#F6F7F9] hover:text-[#0F172A] disabled:opacity-35"
          >
            Clear
          </button>
        )}

        {/* Zero Key */}
        <button
          type="button"
          disabled={disabled || busy}
          onClick={() => appendDigit('0')}
          className="flex h-15 w-15 items-center justify-center rounded-full border border-[#E2E6EC] bg-[#F6F7F9] font-mono text-xl font-semibold text-[#0F172A] tabular-nums transition-transform duration-100 hover:bg-[#E2E6EC]/70 active:scale-95 active:bg-[#0F172A] active:text-white disabled:cursor-not-allowed disabled:opacity-40 select-none"
          aria-label="Digit 0"
        >
          0
        </button>

        {/* Backspace Key */}
        <button
          type="button"
          disabled={disabled || busy || pin.length === 0}
          onClick={handleBackspace}
          className="flex h-15 w-15 items-center justify-center rounded-full text-[#475569] transition-transform duration-100 hover:bg-[#F6F7F9] hover:text-[#0F172A] active:scale-95 disabled:opacity-35"
          aria-label="Delete last digit"
        >
          <Delete className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
