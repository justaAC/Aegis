import React from 'react';
import { Eye, Lock, Shield } from 'lucide-react';

interface PrivacyCurtainProps {
  visible: boolean;
  onDismiss: () => void;
  onLockNow: () => void;
}

export const PrivacyCurtain: React.FC<PrivacyCurtainProps> = ({
  visible,
  onDismiss,
  onLockNow,
}) => {
  if (!visible) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#F6F7F9]/95 px-6 text-center backdrop-blur-xl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-curtain-heading"
    >
      <div className="w-full max-w-sm rounded-3xl border border-[#E2E6EC] bg-white p-8 shadow-sm">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0F172A] text-white">
          <Shield className="h-7 w-7" aria-hidden="true" />
        </div>
        <h2
          id="privacy-curtain-heading"
          className="mt-5 text-xl font-semibold tracking-tight text-[#0F172A]"
        >
          Privacy Shield Active
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[#475569]">
          Vault contents are hidden to protect against shoulder-surfing, screen capture, and background inspection.
        </p>

        <div className="mt-6 flex flex-col gap-3">
          <button
            type="button"
            onClick={onDismiss}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E293B]"
          >
            <Eye className="h-4 w-4" aria-hidden="true" />
            <span>Resume Session</span>
          </button>
          <button
            type="button"
            onClick={onLockNow}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#E2E6EC] bg-white px-4 py-2.5 text-sm font-medium text-[#475569] transition-colors hover:bg-[#F6F7F9] hover:text-[#0F172A]"
          >
            <Lock className="h-4 w-4" aria-hidden="true" />
            <span>Lock Vault Immediately</span>
          </button>
        </div>
      </div>
    </div>
  );
};
