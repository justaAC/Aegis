import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { VaultItem } from '../types/vault';
import { runOfflineVaultAudit } from '../lib/passwordUtils';

interface SecurityAuditProps {
  items: VaultItem[];
  onFixItem: (itemId: string) => void;
}

export const SecurityAudit: React.FC<SecurityAuditProps> = ({
  items,
  onFixItem,
}) => {
  const summary = useMemo(() => runOfflineVaultAudit(items), [items]);

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 lg:py-8">
      <div className="mb-6">
        <h1 className="text-xl font-bold tracking-tight text-[#0F172A] sm:text-2xl">
          Offline Vault Health Audit
        </h1>
        <p className="mt-1 text-xs text-[#475569] sm:text-sm">
          Computed strictly in local memory. Scans stored passwords and Wi-Fi keys for low entropy, reuse, predictable patterns, and credential age.
        </p>
      </div>

      {/* Numeric Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-[#E2E6EC] bg-white p-4">
          <span className="text-xs font-medium text-[#475569]">
            Health Score
          </span>
          <p className="mt-2 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
            {summary.healthScore !== null ? `${summary.healthScore}%` : '—'}
          </p>
          <span className="mt-1 block text-[11px] text-[#475569] tabular-nums">
            {summary.totalAuditedSecrets} audited secret
            {summary.totalAuditedSecrets === 1 ? '' : 's'}
          </span>
        </div>

        <div className="rounded-2xl border border-[#E2E6EC] bg-white p-4">
          <span className="text-xs font-medium text-[#475569]">
            Critical Risks
          </span>
          <p
            className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
              summary.criticalCount > 0 ? 'text-[#C8102E]' : 'text-[#047857]'
            }`}
          >
            {summary.criticalCount}
          </p>
          <span className="mt-1 block text-[11px] text-[#475569]">
            Weak, short, or reused
          </span>
        </div>

        <div className="rounded-2xl border border-[#E2E6EC] bg-white p-4">
          <span className="text-xs font-medium text-[#475569]">Warnings</span>
          <p
            className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
              summary.warningCount > 0 ? 'text-[#B45309]' : 'text-[#0F172A]'
            }`}
          >
            {summary.warningCount}
          </p>
          <span className="mt-1 block text-[11px] text-[#475569]">
            Aging or moderate
          </span>
        </div>

        <div className="rounded-2xl border border-[#E2E6EC] bg-white p-4">
          <span className="text-xs font-medium text-[#475569]">
            Reused Groups
          </span>
          <p
            className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
              summary.reusedGroupsCount > 0 ? 'text-[#C8102E]' : 'text-[#047857]'
            }`}
          >
            {summary.reusedGroupsCount}
          </p>
          <span className="mt-1 block text-[11px] text-[#475569]">
            Shared across logins
          </span>
        </div>
      </div>

      {/* Findings List */}
      <div className="mt-6 rounded-2xl border border-[#E2E6EC] bg-white">
        <div className="flex items-center justify-between border-b border-[#E2E6EC] px-5 py-4">
          <h2 className="text-sm font-bold text-[#0F172A]">Audit Findings</h2>
          <span className="text-xs text-[#475569] tabular-nums">
            {summary.findings.length} item
            {summary.findings.length === 1 ? '' : 's'} flagged
          </span>
        </div>

        {summary.totalAuditedSecrets === 0 ? (
          <div className="px-6 py-14 text-center">
            <ShieldCheck
              className="mx-auto h-9 w-9 text-[#475569]"
              aria-hidden="true"
            />
            <h3 className="mt-3 text-sm font-semibold text-[#0F172A]">
              No passwords stored yet
            </h3>
            <p className="mt-1 text-xs text-[#475569]">
              Add login credentials or Wi-Fi keys to run a live offline security analysis.
            </p>
          </div>
        ) : summary.findings.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <CheckCircle2
              className="mx-auto h-9 w-9 text-[#047857]"
              aria-hidden="true"
            />
            <h3 className="mt-3 text-sm font-semibold text-[#0F172A]">
              All audited credentials meet vault standards
            </h3>
            <p className="mt-1 text-xs text-[#475569]">
              Zero weak, reused, or aging passwords were detected across your local vault.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#E2E6EC]">
            {summary.findings.map((finding) => {
              const isCritical = finding.severity === 'critical';
              return (
                <li
                  key={finding.id}
                  className="flex flex-col justify-between gap-4 px-5 py-4 sm:flex-row sm:items-center"
                >
                  <div className="flex items-start gap-3">
                    {isCritical ? (
                      <ShieldAlert
                        className="mt-0.5 h-5 w-5 shrink-0 text-[#C8102E]"
                        aria-hidden="true"
                      />
                    ) : (
                      <AlertTriangle
                        className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]"
                        aria-hidden="true"
                      />
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-[#0F172A]">
                          {finding.itemTitle}
                        </span>
                        <span aria-hidden="true" className="text-[#475569]">
                          ·
                        </span>
                        <span
                          className={`font-semibold ${
                            isCritical ? 'text-[#C8102E]' : 'text-[#B45309]'
                          }`}
                        >
                          {isCritical ? 'Critical' : 'Warning'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs font-medium text-[#0F172A]">
                        {finding.summary}
                      </p>
                      <p className="mt-0.5 text-xs text-[#475569]">
                        {finding.recommendation}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onFixItem(finding.itemId)}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#E2E6EC] bg-[#F6F7F9] px-4 py-2 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#0F172A] hover:text-white whitespace-nowrap"
                  >
                    <span>Update Entry</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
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
