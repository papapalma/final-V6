import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ShieldAlert, FileWarning } from 'lucide-react';
import { useAuth } from './AuthContext';
import reviewAlertService, {
  EMPTY_REVIEW_ALERTS_SUMMARY,
} from '../services/reviewAlertService';
import type {
  ReviewAlertItem,
  ReviewAlertsSummary,
} from '../types/advisory';

export const REVIEW_ALERT_ROLES = [
  'local_admin',
  'staff_training_coordinator',
  'super_admin',
] as const;

const POLL_INTERVAL_MS = 30_000;

export interface ReviewAlertsContextValue {
  summary: ReviewAlertsSummary;
  totalCount: number;
  cvTotal: number;
  ocrTotal: number;
  cvByProgram: Record<string, number>;
  cvByProgramDate: Record<string, Record<string, number>>;
  ocrByRequirementDef: Record<string, number>;
  ocrByRequirementType: Record<string, number>;
  ocrByTrainee: Record<string, number>;
  items: ReviewAlertItem[];
  unreviewedAttendanceIds: ReadonlySet<string>;
  unreviewedFileIds: ReadonlySet<string>;
  isLoading: boolean;
  streamNonce: number;
  refreshAlerts: () => Promise<void>;
  resolveCvAlert: (
    attendanceId: string,
    action?: 'override' | 'confirmed',
    notes?: string
  ) => Promise<boolean>;
  resolveOcrAlert: (
    fileId: string,
    action?: 'confirmed' | 'verified' | 'rejected' | 'waived',
    notes?: string
  ) => Promise<boolean>;
  optimisticallyClearCvAlert: (attendanceId: string) => void;
  optimisticallyClearOcrAlert: (fileId: string) => void;
  optimisticallyClearTraineeOcrAlerts: (traineeId: string) => void;
}

const DEFAULT_CONTEXT: ReviewAlertsContextValue = {
  summary: EMPTY_REVIEW_ALERTS_SUMMARY,
  totalCount: 0,
  cvTotal: 0,
  ocrTotal: 0,
  cvByProgram: {},
  cvByProgramDate: {},
  ocrByRequirementDef: {},
  ocrByRequirementType: {},
  ocrByTrainee: {},
  items: [],
  unreviewedAttendanceIds: new Set<string>(),
  unreviewedFileIds: new Set<string>(),
  isLoading: false,
  streamNonce: 0,
  refreshAlerts: async () => {},
  resolveCvAlert: async () => false,
  resolveOcrAlert: async () => false,
  optimisticallyClearCvAlert: () => {},
  optimisticallyClearOcrAlert: () => {},
  optimisticallyClearTraineeOcrAlerts: () => {},
};

const ReviewAlertsContext = createContext<ReviewAlertsContextValue>(DEFAULT_CONTEXT);

function decrementRecord(map: Record<string, number>, key?: string): Record<string, number> {
  if (!key || !(key in map)) return map;
  const next = { ...map };
  if (next[key] <= 1) {
    delete next[key];
  } else {
    next[key] -= 1;
  }
  return next;
}

/**
 * Pure reducer helper: insert or replace a newly arrived SSE alert item and update rollup counters.
 */
export function applyIncomingReviewAlert(
  prev: ReviewAlertsSummary,
  incoming: ReviewAlertItem
): ReviewAlertsSummary {
  const existingIdx = prev.items.findIndex((item) => item.id === incoming.id);
  if (existingIdx >= 0) {
    const nextItems = [...prev.items];
    nextItems[existingIdx] = incoming;
    return { ...prev, items: nextItems, generated_at: new Date().toISOString() };
  }

  const nextItems = [incoming, ...prev.items].slice(0, 50);
  if (incoming.kind === 'cv') {
    const cvByProgram = { ...prev.cv_by_program };
    const cvByProgramDate: Record<string, Record<string, number>> = {
      ...prev.cv_by_program_date,
    };
    if (incoming.program_id) {
      cvByProgram[incoming.program_id] = (cvByProgram[incoming.program_id] || 0) + 1;
      if (incoming.date) {
        const dateMap = { ...(cvByProgramDate[incoming.program_id] || {}) };
        dateMap[incoming.date] = (dateMap[incoming.date] || 0) + 1;
        cvByProgramDate[incoming.program_id] = dateMap;
      }
    }
    const cvTotal = prev.cv_total + 1;
    return {
      ...prev,
      cv_total: cvTotal,
      total_count: cvTotal + prev.ocr_total,
      cv_by_program: cvByProgram,
      cv_by_program_date: cvByProgramDate,
      items: nextItems,
      generated_at: new Date().toISOString(),
    };
  }

  const ocrByDef = { ...prev.ocr_by_requirement_def };
  const ocrByType = { ...prev.ocr_by_requirement_type };
  if (incoming.requirement_def_id) {
    ocrByDef[incoming.requirement_def_id] = (ocrByDef[incoming.requirement_def_id] || 0) + 1;
  }
  if (incoming.requirement_type) {
    ocrByType[incoming.requirement_type] = (ocrByType[incoming.requirement_type] || 0) + 1;
  }
  const ocrTotal = prev.ocr_total + 1;
  return {
    ...prev,
    ocr_total: ocrTotal,
    total_count: prev.cv_total + ocrTotal,
    ocr_by_requirement_def: ocrByDef,
    ocr_by_requirement_type: ocrByType,
    items: nextItems,
    generated_at: new Date().toISOString(),
  };
}

/**
 * Pure reducer helper: optimistically remove a resolved alert item and decrement every rollup count.
 */
export function applyResolvedReviewAlert(
  prev: ReviewAlertsSummary,
  predicate: (item: ReviewAlertItem) => boolean
): ReviewAlertsSummary {
  const removed = prev.items.filter(predicate);
  if (removed.length === 0) return prev;

  const remaining = prev.items.filter((item) => !predicate(item));
  let cvTotal = prev.cv_total;
  let ocrTotal = prev.ocr_total;
  let cvByProgram = prev.cv_by_program;
  let cvByProgramDate = prev.cv_by_program_date;
  let ocrByDef = prev.ocr_by_requirement_def;
  let ocrByType = prev.ocr_by_requirement_type;

  for (const item of removed) {
    if (item.kind === 'cv') {
      cvTotal = Math.max(0, cvTotal - 1);
      cvByProgram = decrementRecord(cvByProgram, item.program_id);
      if (item.program_id && item.date && cvByProgramDate[item.program_id]) {
        const nextDates = decrementRecord(cvByProgramDate[item.program_id], item.date);
        cvByProgramDate = { ...cvByProgramDate };
        if (Object.keys(nextDates).length === 0) {
          delete cvByProgramDate[item.program_id];
        } else {
          cvByProgramDate[item.program_id] = nextDates;
        }
      }
    } else {
      ocrTotal = Math.max(0, ocrTotal - 1);
      ocrByDef = decrementRecord(ocrByDef, item.requirement_def_id);
      ocrByType = decrementRecord(ocrByType, item.requirement_type);
    }
  }

  return {
    ...prev,
    cv_total: cvTotal,
    ocr_total: ocrTotal,
    total_count: cvTotal + ocrTotal,
    cv_by_program: cvByProgram,
    cv_by_program_date: cvByProgramDate,
    ocr_by_requirement_def: ocrByDef,
    ocr_by_requirement_type: ocrByType,
    items: remaining,
    generated_at: new Date().toISOString(),
  };
}

export function ReviewAlertsProvider({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated, isAuthReady } = useAuth();
  const navigate = useNavigate();
  const [summary, setSummary] = useState<ReviewAlertsSummary>(EMPTY_REVIEW_ALERTS_SUMMARY);
  const [isLoading, setIsLoading] = useState(false);
  const [streamNonce, setStreamNonce] = useState(0);
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  const isEligibleStaff =
    isAuthReady &&
    isAuthenticated &&
    Boolean(user) &&
    (REVIEW_ALERT_ROLES as readonly string[]).includes(user!.role);

  const refreshAlerts = useCallback(async () => {
    if (!isEligibleStaff) return;
    setIsLoading(true);
    try {
      const data = await reviewAlertService.getSummary();
      setSummary(data);
    } catch {
      // Non-fatal: keep last known counts on transient network/404 failure
    } finally {
      setIsLoading(false);
    }
  }, [isEligibleStaff]);

  // Initial load + 30s polling fallback
  useEffect(() => {
    if (!isEligibleStaff) {
      setSummary(EMPTY_REVIEW_ALERTS_SUMMARY);
      return;
    }

    void refreshAlerts();
    const interval = window.setInterval(() => {
      void refreshAlerts();
    }, POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(interval);
    };
  }, [isEligibleStaff, refreshAlerts]);

  // Live SSE stream subscription (instant toast + badge bump + cross-tab resolution)
  useEffect(() => {
    if (!isEligibleStaff || typeof EventSource === 'undefined') {
      return;
    }

    let cancelled = false;
    let eventSource: EventSource | null = null;
    let hasConnectedOnce = false;

    async function connectStream() {
      const token = await reviewAlertService.getStreamToken();
      if (!token || cancelled) return;

      const url = reviewAlertService.getStreamUrl(token);
      eventSource = new EventSource(url);

      eventSource.addEventListener('connected', () => {
        if (hasConnectedOnce) {
          void refreshAlerts();
        }
        hasConnectedOnce = true;
      });

      eventSource.addEventListener('review_alert', (evt) => {
        try {
          const alert = JSON.parse((evt as MessageEvent).data) as ReviewAlertItem;
          setSummary((prev) => applyIncomingReviewAlert(prev, alert));
          setStreamNonce((n) => n + 1);

          const Icon = alert.kind === 'cv' ? ShieldAlert : FileWarning;
          toast(alert.title, {
            description: alert.description,
            icon: <Icon className="size-4 text-red-600 dark:text-red-400" />,
            duration: 7000,
            action: {
              label: 'Review Now',
              onClick: () => {
                navigateRef.current(alert.href);
              },
            },
          });
        } catch {
          // Ignore malformed SSE event payload
        }
      });

      eventSource.addEventListener('review_resolved', (evt) => {
        try {
          const payload = JSON.parse((evt as MessageEvent).data) as {
            kind: 'cv' | 'ocr';
            attendanceId?: string;
            fileId?: string;
            id?: string;
          };
          setSummary((prev) =>
            applyResolvedReviewAlert(prev, (item) =>
              payload.kind === 'cv'
                ? item.attendance_id === payload.attendanceId || item.id === payload.id
                : item.file_id === payload.fileId || item.id === payload.id
            )
          );
          setStreamNonce((n) => n + 1);
        } catch {
          void refreshAlerts();
        }
      });
    }

    void connectStream();

    return () => {
      cancelled = true;
      if (eventSource) {
        eventSource.close();
      }
    };
  }, [isEligibleStaff, refreshAlerts]);

  const optimisticallyClearCvAlert = useCallback((attendanceId: string) => {
    setSummary((prev) =>
      applyResolvedReviewAlert(prev, (item) => item.kind === 'cv' && item.attendance_id === attendanceId)
    );
    setStreamNonce((n) => n + 1);
  }, []);

  const optimisticallyClearOcrAlert = useCallback((fileId: string) => {
    setSummary((prev) =>
      applyResolvedReviewAlert(prev, (item) => item.kind === 'ocr' && item.file_id === fileId)
    );
    setStreamNonce((n) => n + 1);
  }, []);

  const optimisticallyClearTraineeOcrAlerts = useCallback((traineeId: string) => {
    setSummary((prev) =>
      applyResolvedReviewAlert(prev, (item) => item.kind === 'ocr' && item.trainee_id === traineeId)
    );
    setStreamNonce((n) => n + 1);
  }, []);

  const resolveCvAlert = useCallback(
    async (
      attendanceId: string,
      action: 'override' | 'confirmed' = 'confirmed',
      notes?: string
    ): Promise<boolean> => {
      const previous = summary;
      optimisticallyClearCvAlert(attendanceId);
      try {
        await reviewAlertService.resolveCvAlert(attendanceId, action, notes);
        void refreshAlerts();
        return true;
      } catch {
        setSummary(previous);
        return false;
      }
    },
    [summary, optimisticallyClearCvAlert, refreshAlerts]
  );

  const resolveOcrAlert = useCallback(
    async (
      fileId: string,
      action: 'confirmed' | 'verified' | 'rejected' | 'waived' = 'confirmed',
      notes?: string
    ): Promise<boolean> => {
      const previous = summary;
      optimisticallyClearOcrAlert(fileId);
      try {
        await reviewAlertService.resolveOcrAlert(fileId, action, notes);
        void refreshAlerts();
        return true;
      } catch {
        setSummary(previous);
        return false;
      }
    },
    [summary, optimisticallyClearOcrAlert, refreshAlerts]
  );

  const unreviewedAttendanceIds = useMemo(() => {
    const ids = new Set<string>();
    for (const item of summary.items) {
      if (item.kind === 'cv' && item.attendance_id) {
        ids.add(item.attendance_id);
      }
    }
    return ids;
  }, [summary.items]);

  const unreviewedFileIds = useMemo(() => {
    const ids = new Set<string>();
    for (const item of summary.items) {
      if (item.kind === 'ocr' && item.file_id) {
        ids.add(item.file_id);
      }
    }
    return ids;
  }, [summary.items]);

  const ocrByTrainee = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of summary.items) {
      if (item.kind === 'ocr' && item.trainee_id) {
        counts[item.trainee_id] = (counts[item.trainee_id] || 0) + 1;
      }
    }
    return counts;
  }, [summary.items]);

  const value = useMemo<ReviewAlertsContextValue>(
    () => ({
      summary,
      totalCount: summary.total_count,
      cvTotal: summary.cv_total,
      ocrTotal: summary.ocr_total,
      cvByProgram: summary.cv_by_program,
      cvByProgramDate: summary.cv_by_program_date,
      ocrByRequirementDef: summary.ocr_by_requirement_def,
      ocrByRequirementType: summary.ocr_by_requirement_type,
      ocrByTrainee,
      items: summary.items,
      unreviewedAttendanceIds,
      unreviewedFileIds,
      isLoading,
      streamNonce,
      refreshAlerts,
      resolveCvAlert,
      resolveOcrAlert,
      optimisticallyClearCvAlert,
      optimisticallyClearOcrAlert,
      optimisticallyClearTraineeOcrAlerts,
    }),
    [
      summary,
      ocrByTrainee,
      unreviewedAttendanceIds,
      unreviewedFileIds,
      isLoading,
      streamNonce,
      refreshAlerts,
      resolveCvAlert,
      resolveOcrAlert,
      optimisticallyClearCvAlert,
      optimisticallyClearOcrAlert,
      optimisticallyClearTraineeOcrAlerts,
    ]
  );

  return (
    <ReviewAlertsContext.Provider value={value}>
      {children}
    </ReviewAlertsContext.Provider>
  );
}

export function useReviewAlerts(): ReviewAlertsContextValue {
  return useContext(ReviewAlertsContext);
}
