import { AlertTriangle, Calendar, CheckCircle2, ExternalLink, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { VerificationReport } from '../types/studio';

interface VerificationBannerProps {
  verification: VerificationReport;
  onUseCorrection?: (correctedFacts: string) => void;
}

export function VerificationBanner({
  verification,
  onUseCorrection,
}: VerificationBannerProps) {
  const isFalse = verification.verdict === 'false-or-satire';
  const isOutdated = verification.verdict === 'outdated';
  const isMixedOrUnverified =
    verification.verdict === 'mixed' || verification.verdict === 'unverified';

  const containerStyle = isFalse
    ? 'bg-red-500/10 border-red-500/40 text-red-100'
    : isOutdated || isMixedOrUnverified
      ? 'bg-amber-500/10 border-amber-400/40 text-amber-100'
      : 'bg-emerald-500/10 border-emerald-500/35 text-emerald-100';

  const badgeTextColor = isFalse
    ? 'text-red-300'
    : isOutdated || isMixedOrUnverified
      ? 'text-amber-300'
      : 'text-emerald-300';

  return (
    <div className={`rounded-xl border p-4 space-y-2.5 text-xs ${containerStyle}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={`inline-flex items-center gap-1.5 font-semibold ${badgeTextColor}`}>
          {isFalse ? (
            <ShieldAlert className="w-4 h-4 shrink-0" />
          ) : isOutdated || isMixedOrUnverified ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : verification.searchUsed ? (
            <ShieldCheck className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{verification.confidenceLabel}</span>
        </div>

        <div className="flex items-center gap-3 text-[11px] font-mono text-zinc-300">
          <span className="inline-flex items-center gap-1">
            <Calendar className="w-3 h-3 text-zinc-400" />
            {verification.publishedDate}
          </span>
          <span>
            {verification.searchUsed ? 'Google Search Verified' : 'Search Unavailable'}
          </span>
        </div>
      </div>

      <p className="text-zinc-200 leading-relaxed">{verification.summary}</p>

      {verification.realFactsCorrection && (
        <div className="rounded-lg bg-[#0E0F12]/80 border border-white/10 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-zinc-200">
              {isFalse ? 'Verified Reality (Use This Instead)' : 'Timeline & Fact Context'}
            </span>
            {onUseCorrection && isFalse && (
              <button
                type="button"
                onClick={() => onUseCorrection(verification.realFactsCorrection || '')}
                className="text-[11px] font-semibold text-amber-300 hover:text-amber-200 underline underline-offset-4 cursor-pointer"
              >
                Replace Story with Real Facts
              </button>
            )}
          </div>
          <p className="text-zinc-300 leading-relaxed">{verification.realFactsCorrection}</p>
        </div>
      )}

      {verification.sources.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[11px] text-zinc-400">
          <span>Checked against:</span>
          {verification.sources.slice(0, 4).map((src) => (
            <a
              key={src.url}
              href={src.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-zinc-200 hover:text-amber-300 underline underline-offset-4 decoration-white/20"
            >
              <span className="truncate max-w-[170px]">{src.title}</span>
              <ExternalLink className="w-2.5 h-2.5 shrink-0" />
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
