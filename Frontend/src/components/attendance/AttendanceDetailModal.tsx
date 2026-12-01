/**
 * AttendanceDetailModal — Admin record inspection & manual override
 *
 * - Renders authenticated morning & afternoon selfies via AuthenticatedImage
 * - High-contrast semantic status badges (emerald / amber / red / purple)
 * - Supports manual override for BOTH existing records AND "No Record" trainees
 *   whenever a sessionId exists for the selected date
 * - Translucent scrim + 220ms sheet entrance (att-modal-scrim / att-modal-panel)
 */
import { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { Separator } from '../ui/separator';
import { MapPin, X, Loader2, ExternalLink, CheckCircle2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { getFileUrl } from '../../services/api';
import attendanceService from '../../services/attendanceService';
import AuthenticatedImage from './AuthenticatedImage';
import { CvVerificationCard, extractCvVerification } from './CvAdvisoryBadge';
import { useReviewAlerts } from '../../contexts/ReviewAlertsContext';
import type { AttendanceRecord } from '../../services/attendanceService';
import { getGpsAccuracyInfo } from '../../lib/gpsFormat';

interface TraineeSummary {
  id: string;
  first_name: string;
  last_name: string;
  photo_path?: string;
}

interface Props {
  record: AttendanceRecord | null;
  trainee: TraineeSummary | null;
  sessionId?: string | null;
  canOverride?: boolean;
  isOpen: boolean;
  onClose: () => void;
  onStatusUpdated: () => void;
}

const STATUS_BADGE: Record<string, string> = {
  present: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300',
  late: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
  absent: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
  excused: 'bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300',
  pending: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300',
};

export default function AttendanceDetailModal({
  record,
  trainee,
  sessionId,
  canOverride = true,
  isOpen,
  onClose,
  onStatusUpdated,
}: Props) {
  const [savingStatus, setSavingStatus] = useState<string | null>(null);
  const [confirmingReview, setConfirmingReview] = useState(false);
  const [locallyConfirmed, setLocallyConfirmed] = useState(false);
  const { resolveCvAlert, optimisticallyClearCvAlert } = useReviewAlerts();

  useEffect(() => {
    setLocallyConfirmed(false);
  }, [record?.id, isOpen]);

  if (!isOpen) return null;

  const effectiveTrainee = trainee || (record?.trainee as any);
  const traineeName = effectiveTrainee
    ? `${effectiveTrainee.first_name} ${effectiveTrainee.last_name}`
    : 'Unknown Trainee';
  const effectiveSessionId = record?.session_id ?? sessionId ?? null;
  const effectiveTraineeId = record?.trainee_id ?? effectiveTrainee?.id ?? null;
  const hasGps = record?.gps_lat != null && record?.gps_lng != null;
  const cvVerification = extractCvVerification(record);
  const isCvReviewed = Boolean(cvVerification?.staff_review || locallyConfirmed);
  const needsCvReview = Boolean(
    cvVerification &&
      !isCvReviewed &&
      (cvVerification.overall_status === 'flagged' ||
        cvVerification.overall_status === 'needs_review')
  );

  function formatTime(iso?: string | null): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  async function handleConfirmCvReviewed() {
    if (!record?.id || confirmingReview) return;
    setConfirmingReview(true);
    try {
      const ok = await resolveCvAlert(record.id, 'confirmed');
      if (ok) {
        setLocallyConfirmed(true);
        toast.success('CV review confirmed and alert cleared');
        onStatusUpdated();
      } else {
        toast.error('Failed to mark CV review as resolved');
      }
    } finally {
      setConfirmingReview(false);
    }
  }

  async function handleManualStatus(status: 'present' | 'late' | 'absent' | 'excused') {
    if (!effectiveSessionId || !effectiveTraineeId) return;
    setSavingStatus(status);
    try {
      await attendanceService.markAttendance({
        session_id: effectiveSessionId,
        trainee_id: effectiveTraineeId,
        status,
        notes: 'Manual override by staff',
      });
      if (record?.id) {
        optimisticallyClearCvAlert(record.id);
      }
      toast.success(`Marked ${status}`);
      onStatusUpdated();
      onClose();
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to update attendance');
    } finally {
      setSavingStatus(null);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Attendance details for ${traineeName}`}
      className="att-modal-scrim fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="att-modal-panel bg-card border shadow-xl rounded-xl overflow-hidden flex flex-col w-full max-w-[min(92vw,460px)] max-h-[min(90vh,85vh)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b flex items-center gap-3 shrink-0">
          <div className="size-12 rounded-full bg-primary/10 flex items-center justify-center shrink-0 overflow-hidden">
            {effectiveTrainee?.photo_path ? (
              <img
                src={getFileUrl(effectiveTrainee.photo_path)}
                alt=""
                className="size-12 rounded-full object-cover"
              />
            ) : (
              <span className="text-base font-bold text-primary">
                {effectiveTrainee?.first_name?.[0]}
                {effectiveTrainee?.last_name?.[0]}
              </span>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-semibold truncate">{traineeName}</h2>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              {record ? (
                <span className={`text-xs font-medium py-0.5 px-2.5 rounded-full capitalize ${STATUS_BADGE[record.status] ?? 'bg-muted text-muted-foreground'}`}>
                  {record.status}
                </span>
              ) : (
                <span className="text-xs font-medium py-0.5 px-2.5 rounded-full bg-muted text-muted-foreground">
                  No record
                </span>
              )}
              {record?.late_duration_minutes ? (
                <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                  Late {record.late_duration_minutes}m
                </span>
              ) : null}
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close modal"
            className="size-9 rounded-full shrink-0"
          >
            <X className="size-4" />
          </Button>
        </div>

        {/* Content */}
        <div className="overflow-y-auto p-4 space-y-4 min-h-0">
          {!record ? (
            <div className="rounded-lg border border-dashed bg-muted/20 py-6 px-4 text-center">
              <p className="text-sm font-medium text-foreground">No attendance submitted yet</p>
              <p className="text-xs text-muted-foreground mt-1">
                {effectiveSessionId
                  ? 'You can record a manual attendance status below.'
                  : 'No session is scheduled on this date yet.'}
              </p>
            </div>
          ) : (
            <>
              {/* Quick Info Grid */}
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-muted/30 rounded-lg p-3 text-center border border-border/60">
                  <p className="text-xs text-muted-foreground">🌅 Morning</p>
                  <p className="text-sm font-semibold mt-0.5">
                    {formatTime(record.morning_time_in ?? record.check_in_time)}
                  </p>
                  {record.morning_status && (
                    <p className="text-[11px] text-muted-foreground capitalize mt-0.5">
                      {record.morning_status}
                    </p>
                  )}
                </div>
                <div className="bg-muted/30 rounded-lg p-3 text-center border border-border/60">
                  <p className="text-xs text-muted-foreground">🌆 Afternoon</p>
                  <p className="text-sm font-semibold mt-0.5">
                    {formatTime(record.afternoon_time_out ?? record.check_out_time)}
                  </p>
                  {record.afternoon_status && (
                    <p className="text-[11px] text-muted-foreground capitalize mt-0.5">
                      {record.afternoon_status}
                    </p>
                  )}
                </div>
              </div>

              {/* Authenticated Selfies */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">Morning Selfie</p>
                  <div className="aspect-square rounded-lg border bg-muted/20 flex items-center justify-center overflow-hidden">
                    <AuthenticatedImage
                      path={record.selfie_morning_path}
                      alt="Morning selfie"
                      emptyLabel="No morning selfie"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">Afternoon Selfie</p>
                  <div className="aspect-square rounded-lg border bg-muted/20 flex items-center justify-center overflow-hidden">
                    <AuthenticatedImage
                      path={record.selfie_afternoon_path}
                      alt="Afternoon selfie"
                      emptyLabel="No afternoon selfie"
                    />
                  </div>
                </div>
              </div>

              {/* Advisory Computer Vision Verification */}
              {cvVerification && (
                <div className="space-y-2">
                  <CvVerificationCard verification={cvVerification} />
                  {isCvReviewed ? (
                    <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/50 dark:border-emerald-900/60 dark:bg-emerald-950/20 py-2 px-3 text-xs text-emerald-800 dark:text-emerald-300">
                      <CheckCircle2 className="size-4 shrink-0" />
                      <span>
                        Reviewed by staff
                        {cvVerification.staff_review?.reviewed_at
                          ? ` · ${new Date(cvVerification.staff_review.reviewed_at).toLocaleString()}`
                          : ''}
                      </span>
                    </div>
                  ) : canOverride && needsCvReview && record?.id ? (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/50 dark:border-amber-900/60 dark:bg-amber-950/20 py-2 px-3">
                      <span className="text-xs text-amber-900 dark:text-amber-200">
                        Verify selfie visually, then confirm or override status below.
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={confirmingReview || savingStatus !== null}
                        onClick={handleConfirmCvReviewed}
                        className="shrink-0 gap-1.5 py-2 px-3.5 text-xs border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300"
                      >
                        {confirmingReview ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="size-3.5" />
                        )}
                        Confirm / Mark Reviewed
                      </Button>
                    </div>
                  ) : null}
                </div>
              )}

              {/* GPS Info */}
              {hasGps ? (() => {
                const accInfo = getGpsAccuracyInfo(record.gps_accuracy);
                return (
                  <div className="bg-muted/30 rounded-lg p-3 flex items-start gap-2.5 border border-border/60">
                    <MapPin className="size-4 text-primary shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      {record.gps_address && (
                        <p className="text-xs font-medium text-foreground leading-snug">
                          {record.gps_address}
                        </p>
                      )}
                      <p className="text-[11px] text-muted-foreground font-mono truncate">
                        {record.gps_lat?.toFixed(5)}, {record.gps_lng?.toFixed(5)}
                        {accInfo && (
                          <span className={`font-sans font-medium ml-1.5 ${accInfo.textClass}`}>
                            ({accInfo.formatted} · {accInfo.quality})
                          </span>
                        )}
                      </p>
                    </div>
                    <a
                      href={`https://maps.google.com/maps?q=${record.gps_lat},${record.gps_lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 shrink-0 text-xs font-medium text-primary hover:underline underline-offset-2 mt-0.5"
                    >
                      Map
                      <ExternalLink className="size-3" />
                    </a>
                  </div>
                );
              })() : record.submission_method === 'self_service' ? (
                <div className="bg-muted/20 rounded-lg p-3 flex items-center gap-2 border border-dashed border-border/60 text-xs text-muted-foreground">
                  <MapPin className="size-4 shrink-0 opacity-60" />
                  <span>GPS location was not captured for this record.</span>
                </div>
              ) : null}

              {/* Device Info Row */}
              {record.device_info && (
                <div className="flex gap-2 flex-wrap">
                  {(record.device_info as any).os_version && (
                    <span className="text-[11px] py-0.5 px-2 bg-muted rounded">
                      {(record.device_info as any).os_version}
                    </span>
                  )}
                  {record.device_info.timezone && (
                    <span className="text-[11px] py-0.5 px-2 bg-muted rounded">
                      {record.device_info.timezone}
                    </span>
                  )}
                  {record.device_info.ip && (
                    <span className="text-[11px] py-0.5 px-2 bg-muted rounded truncate max-w-[140px]">
                      {record.device_info.ip}
                    </span>
                  )}
                  {record.attempt_number && (
                    <span className="text-[11px] py-0.5 px-2 bg-muted rounded">
                      Attempt #{record.attempt_number}
                    </span>
                  )}
                </div>
              )}
            </>
          )}

          {/* Manual Override Section — works for both recorded and unrecorded trainees */}
          {canOverride && effectiveSessionId && effectiveTraineeId && (
            <>
              <Separator />
              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  Manual Status Override
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['present', 'late', 'absent', 'excused'] as const).map((st) => (
                    <Button
                      key={st}
                      size="sm"
                      variant={record?.status === st ? 'default' : 'outline'}
                      className="py-2 px-3 capitalize text-xs"
                      disabled={savingStatus !== null}
                      onClick={() => handleManualStatus(st)}
                    >
                      {savingStatus === st ? <Loader2 className="size-3.5 animate-spin" /> : st}
                    </Button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
