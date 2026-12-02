import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, type PanInfo } from 'motion/react';
import {
  ChevronDown,
  Download,
  FileDown,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import reportService, { type AttendanceReport } from '../../services/reportService';
import { generateAttendancePDF } from '../../utils/pdfGenerator';
import { exportAttendanceToExcel } from '../../utils/excelExport';
import { breakpoints, useMediaQuery } from '../../hooks/useMediaQuery';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { cn } from '../ui/utils';

export type AttendanceExportAction = 'pdf' | 'excel' | 'csv' | 'print';
export type AttendanceExportScope = 'month' | 'program';

export interface AttendancePrintMeta {
  startDate?: string;
  endDate?: string;
  scope: AttendanceExportScope;
}

export interface AttendanceExportMenuProps {
  programId: string;
  programName?: string;
  startDate: string;
  endDate: string;
  programStartDate?: string;
  programEndDate?: string;
  onPrint: (report: AttendanceReport, meta?: AttendancePrintMeta) => void;
  disabled?: boolean;
  className?: string;
}

interface ExportActionDescriptor {
  id: AttendanceExportAction;
  label: string;
  description: string;
  icon: typeof FileText;
}

const EXPORT_ACTIONS: ReadonlyArray<ExportActionDescriptor> = [
  {
    id: 'pdf',
    label: 'Export PDF',
    description: 'Branded attendance report with summary and tables',
    icon: FileText,
  },
  {
    id: 'excel',
    label: 'Export Excel',
    description: 'Multi-sheet .xlsx workbook (trainees, sessions, trend)',
    icon: FileSpreadsheet,
  },
  {
    id: 'csv',
    label: 'Export CSV',
    description: 'Comma-separated attendance spreadsheet',
    icon: FileDown,
  },
  {
    id: 'print',
    label: 'Print Report',
    description: 'Print-ready official attendance layout',
    icon: Printer,
  },
];

export default function AttendanceExportMenu({
  programId,
  programName,
  startDate,
  endDate,
  programStartDate,
  programEndDate,
  onPrint,
  disabled = false,
  className,
}: AttendanceExportMenuProps) {
  const isMobile = useMediaQuery(breakpoints.mobile);
  const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const prefersReducedTransparency = useMediaQuery('(prefers-reduced-transparency: reduce)');

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [scope, setScope] = useState<AttendanceExportScope>('month');
  const [activeAction, setActiveAction] = useState<AttendanceExportAction | null>(null);

  const reportCacheRef = useRef<Map<string, AttendanceReport>>(new Map());
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const sheetTitleId = useId();

  const activeStartDate = scope === 'program' ? programStartDate : startDate;
  const activeEndDate = scope === 'program' ? programEndDate : endDate;
  const rangeSummaryLabel =
    scope === 'program'
      ? activeStartDate && activeEndDate
        ? `${activeStartDate} to ${activeEndDate} (Full Program)`
        : 'All Elapsed Program Sessions'
      : `${startDate} to ${endDate}`;

  const cacheKey = `${programId}|${scope}|${activeStartDate ?? ''}|${activeEndDate ?? ''}`;

  // Close mobile sheet if viewport widens to tablet/desktop (and vice versa)
  useEffect(() => {
    if (!isMobile && sheetOpen) {
      setSheetOpen(false);
    }
    if (isMobile && dropdownOpen) {
      setDropdownOpen(false);
    }
  }, [isMobile, sheetOpen, dropdownOpen]);

  // Escape dismissal & scroll lock for mobile bottom sheet
  useEffect(() => {
    if (!sheetOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && activeAction === null) {
        setSheetOpen(false);
        triggerRef.current?.focus();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [sheetOpen, activeAction]);

  const getOrFetchReport = useCallback(async (): Promise<AttendanceReport> => {
    const cached = reportCacheRef.current.get(cacheKey);
    if (cached) {
      return cached;
    }
    const fetched = await reportService.getAttendanceReport({
      programId,
      ...(activeStartDate ? { startDate: activeStartDate } : {}),
      ...(activeEndDate ? { endDate: activeEndDate } : {}),
    });
    reportCacheRef.current.set(cacheKey, fetched);
    return fetched;
  }, [activeEndDate, activeStartDate, cacheKey, programId]);

  const runAction = useCallback(
    async (action: AttendanceExportAction) => {
      if (activeAction !== null) return;
      setActiveAction(action);

      try {
        const baseTitle = programName
          ? `${programName} — Attendance Report`
          : 'Attendance Report';
        const title = scope === 'program' ? `${baseTitle} (Full Program)` : baseTitle;

        if (action === 'csv') {
          await reportService.exportReportToCSV('attendance', {
            program_id: programId,
            ...(activeStartDate ? { startDate: activeStartDate } : {}),
            ...(activeEndDate ? { endDate: activeEndDate } : {}),
          });
          toast.success(
            scope === 'program' ? 'Full program attendance CSV exported' : 'Attendance CSV exported'
          );
        } else {
          const report = await getOrFetchReport();
          const resolvedFrom =
            activeStartDate ||
            report.bySession[0]?.sessionDate ||
            startDate;
          const resolvedTo =
            activeEndDate ||
            report.bySession[report.bySession.length - 1]?.sessionDate ||
            endDate;

          if (action === 'pdf') {
            generateAttendancePDF(report, {
              title,
              programName,
              dateFrom: resolvedFrom,
              dateTo: resolvedTo,
            });
            toast.success(
              scope === 'program' ? 'Full program attendance PDF generated' : 'Attendance PDF generated'
            );
          } else if (action === 'excel') {
            exportAttendanceToExcel(report, {
              title,
              programName,
              dateFrom: resolvedFrom,
              dateTo: resolvedTo,
            });
            toast.success(
              scope === 'program' ? 'Full program attendance Excel exported' : 'Attendance Excel exported'
            );
          } else if (action === 'print') {
            setDropdownOpen(false);
            setSheetOpen(false);
            // Wait two animation frames so Radix popover/sheet portals cleanly unmount before print capture
            await new Promise<void>((resolve) => {
              if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
                window.requestAnimationFrame(() => {
                  window.requestAnimationFrame(() => resolve());
                });
              } else {
                setTimeout(resolve, 0);
              }
            });
            onPrint(report, {
              startDate: resolvedFrom,
              endDate: resolvedTo,
              scope,
            });
          }
        }

        if (action !== 'print') {
          setDropdownOpen(false);
          setSheetOpen(false);
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to export attendance report';
        toast.error(message);
      } finally {
        setActiveAction(null);
      }
    },
    [
      activeAction,
      activeEndDate,
      activeStartDate,
      endDate,
      getOrFetchReport,
      onPrint,
      programId,
      programName,
      scope,
      startDate,
    ]
  );

  const handleDragEnd = useCallback(
    (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
      if (activeAction !== null) return;
      if (info.velocity.y > 450 || info.offset.y > 110) {
        setSheetOpen(false);
      }
    },
    [activeAction]
  );

  const isBusy = activeAction !== null;

  if (!isMobile) {
    return (
      <DropdownMenu
        open={dropdownOpen}
        onOpenChange={(nextOpen) => {
          if (!isBusy) {
            setDropdownOpen(nextOpen);
          }
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled || isBusy}
            className={cn(
              'report-action-btn gap-1.5 py-2 px-3.5 text-xs',
              className
            )}
          >
            {isBusy ? (
              <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />
            ) : (
              <Download className="size-3.5 text-primary" aria-hidden="true" />
            )}
            <span>Export Report</span>
            <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64 p-1.5">
          <DropdownMenuLabel className="px-2.5 py-1.5">
            <p className="text-xs font-semibold text-foreground truncate">
              {programName || 'Attendance Report'}
            </p>
            <p className="text-[11px] font-normal text-muted-foreground tabular-nums">
              {rangeSummaryLabel}
            </p>
          </DropdownMenuLabel>
          <div className="px-1.5 pb-1.5">
            <div
              role="group"
              aria-label="Attendance export scope"
              className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
            >
              <button
                type="button"
                disabled={isBusy}
                aria-pressed={scope === 'month'}
                onClick={() => setScope('month')}
                className={cn(
                  'rounded-md py-1 px-2 text-xs font-medium transition-colors',
                  scope === 'month'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                This Month
              </button>
              <button
                type="button"
                disabled={isBusy}
                aria-pressed={scope === 'program'}
                onClick={() => setScope('program')}
                className={cn(
                  'rounded-md py-1 px-2 text-xs font-medium transition-colors',
                  scope === 'program'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                Whole Program
              </button>
            </div>
          </div>
          <DropdownMenuSeparator />
          {EXPORT_ACTIONS.map((item) => {
            const Icon = item.icon;
            const itemLoading = activeAction === item.id;
            return (
              <DropdownMenuItem
                key={item.id}
                disabled={isBusy}
                onSelect={(event) => {
                  event.preventDefault();
                  void runAction(item.id);
                }}
                className="flex items-center gap-2.5 py-2 px-2.5 cursor-pointer"
              >
                {itemLoading ? (
                  <Loader2 className="size-4 animate-spin text-primary shrink-0" aria-hidden="true" />
                ) : (
                  <Icon className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-medium leading-tight">{item.label}</p>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {item.description}
                  </p>
                </div>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  const sheetPortal =
    typeof document !== 'undefined'
      ? createPortal(
          <AnimatePresence>
            {sheetOpen && (
              <div className="fixed inset-0 z-50 flex items-end justify-center">
                {/* Translucent Scrim */}
                <motion.div
                  data-testid="attendance-export-scrim"
                  aria-hidden="true"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: prefersReducedMotion ? 0.18 : 0.22, ease: 'easeOut' }}
                  onClick={() => {
                    if (!isBusy) {
                      setSheetOpen(false);
                      triggerRef.current?.focus();
                    }
                  }}
                  className="fixed inset-0 bg-slate-950/45"
                />

                {/* Apple-Style Drag-to-Dismiss Spring Bottom Sheet */}
                <motion.div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby={sheetTitleId}
                  data-testid="attendance-export-sheet"
                  initial={prefersReducedMotion ? { opacity: 0 } : { y: '100%' }}
                  animate={prefersReducedMotion ? { opacity: 1 } : { y: 0 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { y: '100%' }}
                  transition={
                    prefersReducedMotion
                      ? { duration: 0.18, ease: 'easeOut' }
                      : { type: 'spring', bounce: 0, duration: 0.35 }
                  }
                  drag={prefersReducedMotion ? false : 'y'}
                  dragConstraints={{ top: 0 }}
                  dragElastic={{ top: 0.08, bottom: 0.45 }}
                  onDragEnd={prefersReducedMotion ? undefined : handleDragEnd}
                  style={
                    prefersReducedTransparency
                      ? undefined
                      : {
                          backdropFilter: 'blur(20px) saturate(180%)',
                          WebkitBackdropFilter: 'blur(20px) saturate(180%)',
                        }
                  }
                  className={cn(
                    'relative z-10 w-full max-w-lg rounded-t-2xl border-t border-border shadow-2xl px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]',
                    prefersReducedTransparency
                      ? 'bg-card text-card-foreground'
                      : 'bg-card/88 dark:bg-card/88 text-card-foreground'
                  )}
                >
                  {/* Drag Handle Pill */}
                  <div className="mb-3 flex justify-center" aria-hidden="true">
                    <span className="h-1.5 w-10 rounded-full bg-muted-foreground/30" />
                  </div>

                  {/* Sheet Header */}
                  <div className="flex items-start justify-between gap-3 pb-3 border-b border-border/70">
                    <div className="min-w-0">
                      <h2
                        id={sheetTitleId}
                        className="text-base font-semibold text-foreground leading-snug truncate"
                      >
                        Export Attendance Report
                      </h2>
                      <p className="text-xs text-muted-foreground tabular-nums truncate mt-0.5">
                        {programName ? `${programName} · ` : ''}
                        {rangeSummaryLabel}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-label="Close export menu"
                      onClick={() => {
                        setSheetOpen(false);
                        triggerRef.current?.focus();
                      }}
                      className="report-action-btn inline-flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted shrink-0 -mr-2 -mt-1"
                    >
                      <X className="size-5" aria-hidden="true" />
                    </button>
                  </div>

                  {/* Scope Segmented Control (44px touch targets) */}
                  <div
                    role="group"
                    aria-label="Attendance export scope"
                    className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl bg-muted p-1"
                  >
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-pressed={scope === 'month'}
                      onClick={() => setScope('month')}
                      className={cn(
                        'min-h-[40px] rounded-lg py-2 px-3 text-xs font-semibold transition-colors',
                        scope === 'month'
                          ? 'bg-background text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      This Month
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-pressed={scope === 'program'}
                      onClick={() => setScope('program')}
                      className={cn(
                        'min-h-[40px] rounded-lg py-2 px-3 text-xs font-semibold transition-colors',
                        scope === 'program'
                          ? 'bg-background text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      Whole Program
                    </button>
                  </div>

                  {/* Action Rows (48px touch targets) */}
                  <div className="mt-3 space-y-2">
                    {EXPORT_ACTIONS.map((item) => {
                      const Icon = item.icon;
                      const itemLoading = activeAction === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            void runAction(item.id);
                          }}
                          className="report-action-btn flex w-full min-h-[48px] items-center gap-3 rounded-xl border border-border/70 bg-background/70 px-4 py-3 text-left active:bg-accent disabled:opacity-60"
                        >
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                            {itemLoading ? (
                              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                            ) : (
                              <Icon className="size-4" aria-hidden="true" />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-foreground leading-tight">
                              {item.label}
                            </p>
                            <p className="text-xs text-muted-foreground truncate mt-0.5">
                              {item.description}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Cancel Action */}
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={isBusy}
                    onClick={() => {
                      setSheetOpen(false);
                      triggerRef.current?.focus();
                    }}
                    className="report-action-btn mt-3 w-full min-h-[44px] py-2.5 px-4 text-sm font-medium"
                  >
                    Cancel
                  </Button>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )
      : null;

  return (
    <>
      <Button
        ref={triggerRef}
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled || isBusy}
        aria-haspopup="dialog"
        aria-expanded={sheetOpen}
        onClick={() => setSheetOpen(true)}
        className={cn(
          'report-action-btn min-h-[44px] gap-1.5 py-2 px-3.5 text-xs',
          className
        )}
      >
        {isBusy ? (
          <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
        ) : (
          <Download className="size-4 text-primary" aria-hidden="true" />
        )}
        <span>Export Report</span>
      </Button>
      {sheetPortal}
    </>
  );
}
