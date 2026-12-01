/**
 * AiFeatureFlagsSection & useAiFeatureFlags
 *
 * Strictly visible to `local_admin` inside SettingsPage (Desktop Card + Mobile Accordion).
 * Controls live tenant feature flags for BMDC's two offline emerging-tech modules:
 *   - `cv_face_verification` (On-device Face Verification + Liveness on Attendance Selfies)
 *   - `ocr_document_screening` (Offline Tesseract OCR + Blur/Name Screening on Requirements)
 *
 * Interaction & Motion Contract:
 *   - Strict Server-Wait: switch stays disabled with inline spinner until PATCH/POST confirms.
 *   - Restrained Apple/Emil motion: subtle 160ms status pill cross-fade (opacity + scale 0.96)
 *     and smooth skeleton-to-content fade, respecting `prefers-reduced-motion: reduce`.
 *   - Golden Rule spacing: 8pt harmonic grid, `py-0.5 px-2` pill ratios, clear hierarchy.
 */

import { useState, useEffect, useCallback } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ScanFace,
  ScanText,
  ShieldCheck,
  Loader2,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import { Switch } from '../ui/switch';
import { Label } from '../ui/label';
import { Button } from '../ui/button';
import { Separator } from '../ui/separator';
import { Skeleton } from '../ui/skeleton';
import {
  FeatureKeys,
  getFeatureFlags,
  upsertFeatureFlag,
  type FeatureFlag,
} from '../../services/featureFlagService';

export type AiFlagKey =
  | typeof FeatureKeys.CV_FACE_VERIFICATION
  | typeof FeatureKeys.OCR_DOCUMENT_SCREENING;

const DEFAULT_AI_FLAG_CONFIGS: Record<AiFlagKey, Record<string, unknown>> = {
  [FeatureKeys.CV_FACE_VERIFICATION]: {
    mode: 'advisory',
    match_threshold: 0.5,
    review_threshold: 0.4,
    liveness_timeout_ms: 4000,
  },
  [FeatureKeys.OCR_DOCUMENT_SCREENING]: {
    mode: 'advisory',
    min_blur_variance: 80,
    min_name_match: 0.65,
    timeout_ms: 15000,
  },
};

const FLAG_LABELS: Record<AiFlagKey, string> = {
  [FeatureKeys.CV_FACE_VERIFICATION]: 'Attendance Face Verification',
  [FeatureKeys.OCR_DOCUMENT_SCREENING]: 'Requirement Document OCR',
};

export interface AiFeatureFlagsState {
  flags: Record<AiFlagKey, FeatureFlag | null>;
  isLoading: boolean;
  loadError: string | null;
  savingKey: AiFlagKey | null;
  reload: () => Promise<void>;
  toggleFlag: (key: AiFlagKey, nextEnabled: boolean) => Promise<void>;
}

/**
 * Shared hook mounted once in SettingsPage so Desktop Card and Mobile Accordion
 * share a single API load and synchronized server-confirmed toggle state.
 */
export function useAiFeatureFlags(
  isLocalAdmin: boolean,
  tenantId?: string
): AiFeatureFlagsState {
  const [flags, setFlags] = useState<Record<AiFlagKey, FeatureFlag | null>>({
    [FeatureKeys.CV_FACE_VERIFICATION]: null,
    [FeatureKeys.OCR_DOCUMENT_SCREENING]: null,
  });
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<AiFlagKey | null>(null);

  const loadFlags = useCallback(async () => {
    if (!isLocalAdmin) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const list = await getFeatureFlags(tenantId, { skipCache: true });
      const cvFlag =
        list.find((f) => f.feature_key === FeatureKeys.CV_FACE_VERIFICATION) ?? null;
      const ocrFlag =
        list.find((f) => f.feature_key === FeatureKeys.OCR_DOCUMENT_SCREENING) ?? null;
      setFlags({
        [FeatureKeys.CV_FACE_VERIFICATION]: cvFlag,
        [FeatureKeys.OCR_DOCUMENT_SCREENING]: ocrFlag,
      });
    } catch (err: any) {
      const msg =
        err?.message ?? 'Could not load AI & Computer Vision feature flags.';
      setLoadError(msg);
    } finally {
      setIsLoading(false);
    }
  }, [isLocalAdmin, tenantId]);

  useEffect(() => {
    if (isLocalAdmin) {
      void loadFlags();
    }
  }, [isLocalAdmin, loadFlags]);

  const toggleFlag = useCallback(
    async (key: AiFlagKey, nextEnabled: boolean) => {
      if (!isLocalAdmin || savingKey !== null) return;

      const existing = flags[key];
      setSavingKey(key);

      try {
        const saved = await upsertFeatureFlag({
          existingId: existing?.id ?? null,
          featureKey: key,
          enabled: nextEnabled,
          configuration: existing?.configuration ?? DEFAULT_AI_FLAG_CONFIGS[key],
          tenantId,
        });

        setFlags((prev) => ({
          ...prev,
          [key]: saved,
        }));

        toast.success(
          `${FLAG_LABELS[key]} ${saved.enabled ? 'enabled' : 'disabled'}`
        );
      } catch (err: any) {
        const msg =
          err?.message ?? `Failed to update ${FLAG_LABELS[key]}.`;
        toast.error(msg);
      } finally {
        setSavingKey(null);
      }
    },
    [isLocalAdmin, savingKey, flags, tenantId]
  );

  return {
    flags,
    isLoading,
    loadError,
    savingKey,
    reload: loadFlags,
    toggleFlag,
  };
}

function StatusPill({
  enabled,
  isSaving,
}: {
  enabled: boolean;
  isSaving: boolean;
}) {
  const prefersReducedMotion = useReducedMotion();
  const stateKey = isSaving ? 'saving' : enabled ? 'active' : 'off';

  return (
    <span
      role="status"
      aria-live="polite"
      className="inline-flex items-center justify-end min-w-[74px]"
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={stateKey}
          initial={
            prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, scale: 0.96 }
          }
          animate={
            prefersReducedMotion
              ? { opacity: 1 }
              : { opacity: 1, scale: 1 }
          }
          exit={
            prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, scale: 0.96 }
          }
          transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
          className={`inline-flex items-center gap-1 rounded-full border py-0.5 px-2 text-[11px] font-medium leading-tight ${
            isSaving
              ? 'border-primary/30 bg-primary/10 text-primary'
              : enabled
                ? 'border-emerald-200 bg-emerald-100 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-900/30 dark:text-emerald-300'
                : 'border-border bg-muted text-muted-foreground'
          }`}
        >
          {isSaving ? (
            <>
              <Loader2 className="size-3 animate-spin shrink-0" aria-hidden="true" />
              <span>Saving…</span>
            </>
          ) : enabled ? (
            <>
              <span
                className="size-1.5 rounded-full bg-emerald-500 shrink-0"
                aria-hidden="true"
              />
              <span>Active</span>
            </>
          ) : (
            <span>Off</span>
          )}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

interface AiFeatureFlagsSectionProps {
  state: AiFeatureFlagsState;
  idPrefix: 'desktop' | 'mobile';
}

export function AiFeatureFlagsSection({
  state,
  idPrefix,
}: AiFeatureFlagsSectionProps) {
  const { flags, isLoading, loadError, savingKey, reload, toggleFlag } = state;

  if (isLoading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading AI feature flags">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1">
            <Skeleton className="size-9 rounded-lg shrink-0" />
            <div className="space-y-1.5 flex-1">
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-3 w-64 max-w-full" />
            </div>
          </div>
          <Skeleton className="h-5 w-10 rounded-full shrink-0" />
        </div>
        <Separator />
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1">
            <Skeleton className="size-9 rounded-lg shrink-0" />
            <div className="space-y-1.5 flex-1">
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-3 w-60 max-w-full" />
            </div>
          </div>
          <Skeleton className="h-5 w-10 rounded-full shrink-0" />
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2 text-xs text-destructive">
          <AlertCircle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-relaxed">{loadError}</p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void reload()}
          className="gap-1.5 py-2 px-3.5 self-start sm:self-auto shrink-0"
        >
          <RefreshCw className="size-3.5" />
          <span>Retry</span>
        </Button>
      </div>
    );
  }

  const cvFlag = flags[FeatureKeys.CV_FACE_VERIFICATION];
  const ocrFlag = flags[FeatureKeys.OCR_DOCUMENT_SCREENING];
  const cvEnabled = Boolean(cvFlag?.enabled);
  const ocrEnabled = Boolean(ocrFlag?.enabled);

  const matchThresholdPct =
    typeof cvFlag?.configuration?.match_threshold === 'number'
      ? Math.round(cvFlag.configuration.match_threshold * 100)
      : 50;
  const minBlurVariance =
    typeof ocrFlag?.configuration?.min_blur_variance === 'number'
      ? Math.round(ocrFlag.configuration.min_blur_variance)
      : 80;

  const isAnySaving = savingKey !== null;
  const cvSaving = savingKey === FeatureKeys.CV_FACE_VERIFICATION;
  const ocrSaving = savingKey === FeatureKeys.OCR_DOCUMENT_SCREENING;

  const cvInputId = `ai-flag-cv-${idPrefix}`;
  const ocrInputId = `ai-flag-ocr-${idPrefix}`;

  return (
    <div className="settings-disclosure-in space-y-4">
      {/* Row 1: Attendance Face Verification */}
      <div className="flex items-start sm:items-center justify-between gap-4 rounded-lg p-2 -mx-2 transition-colors [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted/40">
        <div className="flex items-start gap-3 min-w-0">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary shrink-0 mt-0.5">
            <ScanFace className="size-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label
              htmlFor={cvInputId}
              className="text-sm font-medium text-foreground cursor-pointer"
            >
              Attendance Face Verification
            </Label>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              On-device face matching and blink/head-turn liveness on trainee attendance selfies.
            </p>
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              <span className="inline-flex items-center rounded-full bg-muted py-0.5 px-2 text-[11px] font-medium text-muted-foreground">
                Match ≥ {matchThresholdPct}%
              </span>
              <span className="inline-flex items-center rounded-full bg-muted py-0.5 px-2 text-[11px] font-medium text-muted-foreground">
                Advisory Only
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0 pt-1 sm:pt-0">
          <StatusPill enabled={cvEnabled} isSaving={cvSaving} />
          <Switch
            id={cvInputId}
            checked={cvEnabled}
            disabled={isAnySaving}
            aria-label="Toggle Attendance Face Verification"
            aria-busy={cvSaving}
            onCheckedChange={(checked) =>
              void toggleFlag(FeatureKeys.CV_FACE_VERIFICATION, checked)
            }
          />
        </div>
      </div>

      <Separator />

      {/* Row 2: Requirement Document OCR */}
      <div className="flex items-start sm:items-center justify-between gap-4 rounded-lg p-2 -mx-2 transition-colors [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted/40">
        <div className="flex items-start gap-3 min-w-0">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary shrink-0 mt-0.5">
            <ScanText className="size-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label
              htmlFor={ocrInputId}
              className="text-sm font-medium text-foreground cursor-pointer"
            >
              Requirement Document OCR
            </Label>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Offline text extraction, blur detection, and trainee-name screening on requirement uploads.
            </p>
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              <span className="inline-flex items-center rounded-full bg-muted py-0.5 px-2 text-[11px] font-medium text-muted-foreground">
                Blur ≥ {minBlurVariance}
              </span>
              <span className="inline-flex items-center rounded-full bg-muted py-0.5 px-2 text-[11px] font-medium text-muted-foreground">
                Images Only · PDF Safe-Skip
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0 pt-1 sm:pt-0">
          <StatusPill enabled={ocrEnabled} isSaving={ocrSaving} />
          <Switch
            id={ocrInputId}
            checked={ocrEnabled}
            disabled={isAnySaving}
            aria-label="Toggle Requirement Document OCR"
            aria-busy={ocrSaving}
            onCheckedChange={(checked) =>
              void toggleFlag(FeatureKeys.OCR_DOCUMENT_SCREENING, checked)
            }
          />
        </div>
      </div>

      {/* RA 10173 Privacy & Advisory Policy Footnote */}
      <div className="rounded-lg border border-border/60 bg-muted/40 p-3 flex items-start gap-2 text-xs text-muted-foreground leading-relaxed">
        <ShieldCheck className="size-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
        <p>
          <strong className="font-medium text-foreground">RA 10173 Zero-Template Privacy:</strong>{' '}
          Both checks run 100% locally with no external AI APIs and never store facial biometric
          vectors. Results are strictly advisory — trainees are never blocked, and staff remain final
          decision makers.
        </p>
      </div>
    </div>
  );
}
