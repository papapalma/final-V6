/**
 * OcrAdvisoryBadge
 *
 * Displays passive/advisory offline OCR & image-quality screening signals for
 * Staff/Admins reviewing trainee requirements.
 *
 * Design & Motion Contract:
 * - Golden Rule spacing (8pt/4pt harmonic grid, `py-0.5 px-2` pill ratio, 60-30-10 contrast).
 * - Restrained Apple/Emil motion: 200ms cubic-bezier(0.23, 1, 0.32, 1) full-width
 *   disclosure reveal + 180ms chevron rotation, respecting `prefers-reduced-motion`.
 * - Supports `fullWidth` + `headerAction` so action buttons (e.g. Mark Reviewed) sit cleanly
 *   on the status strip without ever overlapping expanded warning text.
 */

import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  FileCheck2,
  AlertTriangle,
  FileWarning,
  FileText,
  ChevronDown,
  ScanText,
} from 'lucide-react';
import type {
  RequirementOcrAnalysis,
  RequirementOcrStatus,
} from '../../types/advisory';

const DISCLOSURE_EASE: [number, number, number, number] = [0.23, 1, 0.32, 1];

const OCR_STYLE: Record<
  RequirementOcrStatus,
  { pill: string; label: string; Icon: typeof FileCheck2 }
> = {
  likely_valid: {
    pill: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60',
    label: 'OCR Likely Valid',
    Icon: FileCheck2,
  },
  needs_review: {
    pill: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800/60',
    label: 'OCR Review',
    Icon: AlertTriangle,
  },
  flagged: {
    pill: 'bg-red-100 text-red-800 border-red-200 dark:bg-red-900/30 dark:text-red-300 dark:border-red-800/60',
    label: 'OCR Flagged',
    Icon: FileWarning,
  },
  skipped_pdf: {
    pill: 'bg-muted text-muted-foreground border-border',
    label: 'PDF · Manual Check',
    Icon: FileText,
  },
  error: {
    pill: 'bg-muted text-muted-foreground border-border',
    label: 'OCR Unchecked',
    Icon: ScanText,
  },
};

export function OcrAdvisoryBadge({
  analysis,
  expandable = true,
  fullWidth = false,
  headerAction,
}: {
  analysis: RequirementOcrAnalysis;
  expandable?: boolean;
  fullWidth?: boolean;
  headerAction?: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const style = OCR_STYLE[analysis.status] ?? OCR_STYLE.error;
  const Icon = style.Icon;

  const namePct =
    analysis.trainee_name_match_score !== null
      ? `${Math.round(analysis.trainee_name_match_score * 100)}%`
      : null;

  const summaryTitle =
    analysis.warnings.length > 0
      ? analysis.warnings.join(' • ')
      : analysis.matched_keywords.length > 0
        ? `Matched: ${analysis.matched_keywords.slice(0, 4).join(', ')}`
        : style.label;

  const triggerButton = (
    <button
      type="button"
      onClick={() => expandable && setExpanded((prev) => !prev)}
      disabled={!expandable}
      title={summaryTitle}
      aria-expanded={expandable ? expanded : undefined}
      className={`inline-flex items-center gap-1.5 rounded-full border text-[11px] font-medium py-0.5 px-2.5 leading-tight whitespace-nowrap shrink-0 transition-[opacity,transform,background-color] duration-150 ease-out ${style.pill} ${expandable ? 'cursor-pointer hover:opacity-90 active:scale-[0.97]' : 'cursor-default'
        }`}
    >
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      <span>
        {style.label}
        {namePct ? ` · Name ${namePct}` : ''}
      </span>
      {expandable && (
        <ChevronDown
          className={`size-3 shrink-0 transition-transform duration-180 ease-out motion-reduce:transition-none ${expanded ? 'rotate-180' : ''
            }`}
          aria-hidden="true"
        />
      )}
    </button>
  );

  return (
    <div
      className={
        fullWidth
          ? 'w-full flex flex-col gap-2'
          : 'inline-flex flex-col items-start gap-1.5'
      }
    >
      {fullWidth || headerAction ? (
        <div className="flex w-full items-center justify-between gap-2 flex-wrap">
          {triggerButton}
          {headerAction ? (
            <div className="flex items-center gap-1.5 shrink-0">{headerAction}</div>
          ) : null}
        </div>
      ) : (
        triggerButton
      )}

      <AnimatePresence initial={false}>
        {expandable && expanded && (
          <motion.div
            key="ocr-details"
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
            animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={{
              duration: prefersReducedMotion ? 0.12 : 0.2,
              ease: DISCLOSURE_EASE,
            }}
            className={fullWidth ? 'w-full overflow-hidden' : 'w-full max-w-xs overflow-hidden'}
          >
            <div className="w-full rounded-xl border border-border/70 bg-card/95 p-3 shadow-xs text-xs space-y-2 text-left">
              <div className="flex items-center gap-2 flex-wrap text-[11px] text-muted-foreground">
                {analysis.blur_score !== null && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-muted/60 py-0.5 px-2">
                    <span>Sharpness:</span>
                    <strong className="text-foreground tabular-nums">
                      {Math.round(analysis.blur_score)}
                      {analysis.is_blurry ? ' (Blurry)' : ''}
                    </strong>
                  </span>
                )}
                {analysis.ocr_confidence !== null && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-muted/60 py-0.5 px-2">
                    <span>OCR:</span>
                    <strong className="text-foreground tabular-nums">
                      {Math.round(analysis.ocr_confidence)}%
                    </strong>
                  </span>
                )}
                {namePct && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-muted/60 py-0.5 px-2">
                    <span>Name Match:</span>
                    <strong className="text-foreground tabular-nums">{namePct}</strong>
                  </span>
                )}
                {analysis.id_photo_checks && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-muted/60 py-0.5 px-2">
                    <span>White BG:</span>
                    <strong className="text-foreground tabular-nums">
                      {Math.round(analysis.id_photo_checks.white_bg_ratio * 100)}%
                    </strong>
                  </span>
                )}
              </div>

              {analysis.matched_keywords.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                  <span className="text-muted-foreground">Keywords:</span>
                  {analysis.matched_keywords.slice(0, 5).map((kw) => (
                    <span
                      key={kw}
                      className="rounded-md bg-muted py-0.5 px-2 text-[10px] font-medium text-foreground"
                    >
                      {kw}
                    </span>
                  ))}
                </div>
              )}

              {analysis.warnings.length > 0 && (
                <ul className="list-disc pl-4 space-y-1 text-[11px] leading-relaxed text-amber-700 dark:text-amber-300">
                  {analysis.warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              )}

              <p className="text-[10px] text-muted-foreground pt-0.5">
                Advisory offline OCR ({analysis.processing_ms}ms) — staff review is final.
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
