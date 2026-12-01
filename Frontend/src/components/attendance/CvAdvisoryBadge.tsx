/**
 * CvAdvisoryBadge & CvVerificationCard
 *
 * Displays passive/advisory Computer Vision face verification & liveness
 * signals for Coordinators and Admins. Strictly adheres to Golden Rule Design
 * System (harmonic 8pt grid, py-0.5 px-2 pill ratio, 60-30-10 contrast).
 *
 * Never overrides or blocks attendance — human staff remain the final decision makers.
 */

import { ShieldCheck, ShieldAlert, ShieldQuestion, ScanFace, Eye } from 'lucide-react';
import type {
  AttendanceCvVerification,
  CvVerificationStatus,
  SessionCvVerification,
} from '../../types/advisory';

const CV_STYLE: Record<
  CvVerificationStatus,
  { badge: string; label: string; Icon: typeof ShieldCheck }
> = {
  verified: {
    badge:
      'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60',
    label: 'CV Verified',
    Icon: ShieldCheck,
  },
  needs_review: {
    badge:
      'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800/60',
    label: 'CV Review',
    Icon: ShieldQuestion,
  },
  flagged: {
    badge:
      'bg-red-100 text-red-800 border-red-200 dark:bg-red-900/30 dark:text-red-300 dark:border-red-800/60',
    label: 'CV Flagged',
    Icon: ShieldAlert,
  },
  unavailable: {
    badge:
      'bg-muted text-muted-foreground border-border',
    label: 'CV Unchecked',
    Icon: ScanFace,
  },
};

export function extractCvVerification(record?: {
  cv_verification?: AttendanceCvVerification | null;
  device_info?: { _cv_advisory?: AttendanceCvVerification } | Record<string, unknown> | null;
} | null): AttendanceCvVerification | null {
  if (!record) return null;
  if (record.cv_verification && typeof record.cv_verification === 'object') {
    return record.cv_verification;
  }
  const fallback = (record.device_info as any)?._cv_advisory;
  if (fallback && typeof fallback === 'object' && 'overall_status' in fallback) {
    return fallback as AttendanceCvVerification;
  }
  return null;
}

export function CvAdvisoryBadge({
  status,
  similarityScore,
  compact = false,
}: {
  status: CvVerificationStatus;
  similarityScore?: number | null;
  compact?: boolean;
}) {
  const { badge, label, Icon } = CV_STYLE[status] ?? CV_STYLE.unavailable;
  const pct =
    typeof similarityScore === 'number' && Number.isFinite(similarityScore)
      ? `${Math.round(similarityScore * 100)}%`
      : null;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border text-[11px] font-medium py-0.5 px-2 leading-tight ${badge}`}
      title={`Advisory Face CV: ${label}${pct ? ` (${pct} match)` : ''}`}
    >
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      <span>{compact && pct ? `${label} · ${pct}` : pct ? `${label} (${pct})` : label}</span>
    </span>
  );
}

function SessionCvRow({
  title,
  session,
}: {
  title: string;
  session: SessionCvVerification;
}) {
  const pct =
    session.similarity_score !== null
      ? `${Math.round(session.similarity_score * 100)}%`
      : 'N/A';

  const livenessLabel =
    session.liveness_status === 'passed'
      ? `Passed (${session.liveness_cue === 'blink' ? 'Blink' : 'Head Turn'})`
      : session.liveness_status === 'failed'
        ? 'Failed'
        : 'Unverified';

  return (
    <div className="rounded-lg border border-border/60 bg-background/70 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs font-semibold text-foreground">{title}</span>
        <CvAdvisoryBadge
          status={session.status}
          similarityScore={session.similarity_score}
        />
      </div>

      <div className="flex items-center gap-3 flex-wrap text-[11px] text-muted-foreground">
        <span>
          Face: <strong className="text-foreground">{session.face_detected ? `${session.face_count} detected` : 'None'}</strong>
        </span>
        <span>
          Match: <strong className="text-foreground">{pct}</strong>
        </span>
        <span className="inline-flex items-center gap-1">
          <Eye className="size-3 shrink-0" aria-hidden="true" />
          Liveness: <strong className="text-foreground">{livenessLabel}</strong>
        </span>
        <span>{session.inference_ms}ms</span>
      </div>

      {session.reasons.length > 0 && (
        <ul className="space-y-1 text-[11px] text-amber-700 dark:text-amber-300 list-disc pl-4">
          {session.reasons.map((reason, idx) => (
            <li key={idx}>{reason}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function CvVerificationCard({
  verification,
}: {
  verification: AttendanceCvVerification;
}) {
  if (!verification.morning && !verification.afternoon) return null;

  return (
    <div className="bg-muted/30 rounded-lg p-3 border border-border/60 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5">
          <ScanFace className="size-4 text-primary shrink-0" aria-hidden="true" />
          <p className="text-xs font-semibold text-foreground">
            Advisory Face Verification (Local CV)
          </p>
        </div>
        <CvAdvisoryBadge status={verification.overall_status} />
      </div>

      <div className="space-y-2">
        {verification.morning && (
          <SessionCvRow title="Morning Selfie" session={verification.morning} />
        )}
        {verification.afternoon && (
          <SessionCvRow title="Afternoon Selfie" session={verification.afternoon} />
        )}
      </div>

      <p className="text-[11px] text-muted-foreground leading-relaxed">
        Advisory signal only (RA 10173 zero-template storage — no biometric vectors stored).
        Staff verification remains authoritative.
      </p>
    </div>
  );
}
