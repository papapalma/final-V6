import { useMemo, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AttendanceReport,
  AttendanceTraineeSummary,
} from '../../services/reportService';
import { breakpoints, useMediaQuery } from '../../hooks/useMediaQuery';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Input } from '../ui/input';
import { Skeleton } from '../ui/skeleton';
import { cn } from '../ui/utils';

export type AttendanceReportState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: AttendanceReport }
  | { status: 'error'; message: string };

export type AttendanceReportView = 'trainee' | 'program' | 'session';

export interface AttendanceReportSectionProps {
  state: AttendanceReportState;
  onRetry?: () => void;
  programFilterLabel?: string;
  headerActions?: ReactNode;
  className?: string;
}

function resolveUnrecorded(report: AttendanceReport): number {
  if (typeof report.summary.unrecorded === 'number') {
    return report.summary.unrecorded;
  }
  return Math.max(0, report.summary.totalExpectedRecords - report.summary.totalRecordedRecords);
}

function formatRate(rate: number): string {
  const safe = Number.isFinite(rate) ? rate : 0;
  return `${safe.toFixed(1)}%`;
}

function getRateBadgeMeta(rate: number): {
  label: string;
  className: string;
} {
  if (rate >= 85) {
    return {
      label: 'On Track',
      className:
        'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300',
    };
  }
  if (rate >= 70) {
    return {
      label: 'Needs Attention',
      className:
        'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300',
    };
  }
  return {
    label: 'At Risk',
    className:
      'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300',
  };
}

interface StatusPillProps {
  label: string;
  value: number;
  tone: 'present' | 'late' | 'excused' | 'absent' | 'unrecorded';
}

const STATUS_PILL_STYLES: Record<StatusPillProps['tone'], string> = {
  present:
    'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300',
  late:
    'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300',
  excused:
    'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/60 dark:bg-sky-950/50 dark:text-sky-300',
  absent:
    'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-300',
  unrecorded:
    'border-border bg-muted/60 text-muted-foreground',
};

function StatusPill({ label, value, tone }: StatusPillProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md border py-1 px-2.5 text-xs font-medium tabular-nums',
        STATUS_PILL_STYLES[tone]
      )}
    >
      <span>{label}</span>
      <span className="font-semibold">{value}</span>
    </span>
  );
}

function AttendanceLoadingSkeleton() {
  return (
    <section
      aria-label="Attendance Analytics Loading"
      aria-busy="true"
      className="space-y-6 report-section-enter"
    >
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <Card key={idx}>
            <CardHeader className="p-4 pb-2">
              <Skeleton className="h-4 w-28" />
            </CardHeader>
            <CardContent className="p-4 pt-0 space-y-2">
              <Skeleton className="h-8 w-20" />
              <Skeleton className="h-3 w-36" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader className="p-4 sm:p-6 pb-3">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-3.5 w-64" />
        </CardHeader>
        <CardContent className="p-4 sm:p-6 pt-0">
          <Skeleton className="h-64 w-full rounded-lg" />
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="p-4 sm:p-6 pb-3">
          <Skeleton className="h-5 w-52" />
        </CardHeader>
        <CardContent className="p-4 sm:p-6 pt-0 space-y-3">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </CardContent>
      </Card>
    </section>
  );
}

const VIEW_TABS: ReadonlyArray<{ id: AttendanceReportView; label: string }> = [
  { id: 'trainee', label: 'By Trainee' },
  { id: 'program', label: 'By Program' },
  { id: 'session', label: 'By Session' },
];

export default function AttendanceReportSection({
  state,
  onRetry,
  programFilterLabel,
  headerActions,
  className,
}: AttendanceReportSectionProps) {
  const isMobile = useMediaQuery(breakpoints.mobile);
  const [activeView, setActiveView] = useState<AttendanceReportView>('trainee');
  const [searchQuery, setSearchQuery] = useState('');

  const report = state.status === 'success' ? state.data : null;
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredTrainees = useMemo<AttendanceTraineeSummary[]>(() => {
    const rows = report?.byTrainee ?? [];
    if (!normalizedQuery) return rows;
    return rows.filter(
      (row) =>
        row.traineeName.toLowerCase().includes(normalizedQuery) ||
        row.email.toLowerCase().includes(normalizedQuery) ||
        row.programName.toLowerCase().includes(normalizedQuery)
    );
  }, [report?.byTrainee, normalizedQuery]);

  const filteredPrograms = useMemo(() => {
    const rows = report?.byProgram ?? [];
    if (!normalizedQuery) return rows;
    return rows.filter((row) =>
      row.programName.toLowerCase().includes(normalizedQuery)
    );
  }, [report?.byProgram, normalizedQuery]);

  const filteredSessions = useMemo(() => {
    const rows = report?.bySession ?? [];
    if (!normalizedQuery) return rows;
    return rows.filter(
      (row) =>
        row.title.toLowerCase().includes(normalizedQuery) ||
        row.programName.toLowerCase().includes(normalizedQuery) ||
        row.sessionDate.toLowerCase().includes(normalizedQuery)
    );
  }, [report?.bySession, normalizedQuery]);

  if (state.status === 'idle') {
    return null;
  }

  if (state.status === 'loading') {
    return <AttendanceLoadingSkeleton />;
  }

  if (state.status === 'error') {
    return (
      <Card
        role="alert"
        className={cn('border-destructive/40 bg-destructive/5 report-section-enter', className)}
      >
        <CardContent className="p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="size-5 text-destructive shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-foreground leading-snug">
                Unable to load attendance analytics
              </h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                {state.message}
              </p>
            </div>
          </div>
          {onRetry && (
            <Button
              type="button"
              variant="outline"
              onClick={onRetry}
              className="report-action-btn min-h-[44px] sm:min-h-0 py-2 px-3.5 gap-2 shrink-0"
            >
              <RefreshCw className="size-4" aria-hidden="true" />
              Retry
            </Button>
          )}
        </CardContent>
      </Card>
    );
  }

  const data = state.data;
  const unrecorded = resolveUnrecorded(data);
  const byTrainee = data.byTrainee ?? [];
  const byProgram = data.byProgram ?? [];
  const bySession = data.bySession ?? [];
  const trend = data.trend ?? [];

  const isEmptyReport =
    data.summary.totalSessions === 0 &&
    byTrainee.length === 0 &&
    byProgram.length === 0 &&
    bySession.length === 0;

  if (isEmptyReport) {
    return (
      <Card className={cn('report-section-enter', className)}>
        <CardContent className="p-6 text-center space-y-3">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <CalendarDays className="size-6" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-foreground">
              No attendance records for this period
            </h3>
            <p className="text-sm text-muted-foreground max-w-md mx-auto leading-relaxed">
              {programFilterLabel
                ? `No sessions or attendance check-ins were found for ${programFilterLabel} within the selected date range.`
                : 'No training sessions or attendance check-ins were found within the selected date range.'}
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  const activeCount =
    activeView === 'trainee'
      ? filteredTrainees.length
      : activeView === 'program'
        ? filteredPrograms.length
        : filteredSessions.length;

  return (
    <section
      aria-label="Attendance Analytics"
      className={cn('space-y-6 report-section-enter', className)}
    >
      {headerActions && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <h3 className="text-base sm:text-lg font-semibold text-foreground leading-snug">
              Attendance Analytics
            </h3>
            <p className="text-xs sm:text-sm text-muted-foreground">
              {programFilterLabel
                ? `Attendance performance for ${programFilterLabel}`
                : 'Attendance performance across training programs'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">{headerActions}</div>
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card>
          <CardHeader className="p-4 pb-2 flex flex-row items-center justify-between space-y-0">
            <CardDescription className="text-xs sm:text-sm font-medium text-muted-foreground">
              Attendance Rate
            </CardDescription>
            <TrendingUp className="size-4 text-primary shrink-0" aria-hidden="true" />
          </CardHeader>
          <CardContent className="p-4 pt-0 space-y-1">
            <p className="text-2xl sm:text-3xl font-bold text-foreground tabular-nums leading-tight">
              {formatRate(data.summary.attendanceRate)}
            </p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {data.summary.activeSessions} active of {data.summary.totalSessions} sessions
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-2 flex flex-row items-center justify-between space-y-0">
            <CardDescription className="text-xs sm:text-sm font-medium text-muted-foreground">
              Present
            </CardDescription>
            <CheckCircle2
              className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0"
              aria-hidden="true"
            />
          </CardHeader>
          <CardContent className="p-4 pt-0 space-y-1">
            <p className="text-2xl sm:text-3xl font-bold text-foreground tabular-nums leading-tight">
              {data.summary.present}
            </p>
            <p className="text-xs text-muted-foreground tabular-nums">
              Coverage: {formatRate(data.summary.recordCoverageRate)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-2 flex flex-row items-center justify-between space-y-0">
            <CardDescription className="text-xs sm:text-sm font-medium text-muted-foreground">
              Late / Excused
            </CardDescription>
            <Clock
              className="size-4 text-amber-600 dark:text-amber-400 shrink-0"
              aria-hidden="true"
            />
          </CardHeader>
          <CardContent className="p-4 pt-0 space-y-1">
            <p className="text-2xl sm:text-3xl font-bold text-foreground tabular-nums leading-tight">
              {data.summary.late} / {data.summary.excused}
            </p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {data.summary.late} late · {data.summary.excused} excused
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-2 flex flex-row items-center justify-between space-y-0">
            <CardDescription className="text-xs sm:text-sm font-medium text-muted-foreground">
              Absent / Unrecorded
            </CardDescription>
            <AlertCircle
              className="size-4 text-rose-600 dark:text-rose-400 shrink-0"
              aria-hidden="true"
            />
          </CardHeader>
          <CardContent className="p-4 pt-0 space-y-1">
            <p className="text-2xl sm:text-3xl font-bold text-foreground tabular-nums leading-tight">
              {data.summary.absent} / {unrecorded}
            </p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {data.summary.absent} absent · {unrecorded} unrecorded
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Daily Attendance Trend Chart */}
      <Card>
        <CardHeader className="p-4 sm:p-6 pb-3">
          <CardTitle className="text-sm sm:text-base leading-snug">
            Daily Attendance Trend
          </CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            Daily attendance rate and recorded status counts over the selected period
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-6 pt-0">
          <div className="h-64 sm:h-72 w-full">
            {trend.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trend}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                  <YAxis yAxisId="count" tick={{ fontSize: 12 }} allowDecimals={false} />
                  <YAxis
                    yAxisId="rate"
                    orientation="right"
                    domain={[0, 100]}
                    tick={{ fontSize: 12 }}
                    tickFormatter={(val: number) => `${val}%`}
                  />
                  <Tooltip />
                  <Legend />
                  <Line
                    yAxisId="rate"
                    type="monotone"
                    dataKey="attendanceRate"
                    stroke="#2563eb"
                    strokeWidth={2}
                    name="Attendance Rate (%)"
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="count"
                    type="monotone"
                    dataKey="present"
                    stroke="#10b981"
                    strokeWidth={2}
                    name="Present"
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="count"
                    type="monotone"
                    dataKey="absent"
                    stroke="#dc2626"
                    strokeWidth={2}
                    name="Absent"
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                No daily trend points available for the selected range
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Detailed Breakdown (Adaptive Mobile Cards vs Tablet/Desktop Sticky Table) */}
      <Card>
        <CardHeader className="p-4 sm:p-6 pb-4 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <CardTitle className="text-sm sm:text-base leading-snug flex items-center gap-2">
                <Users className="size-4 text-primary shrink-0" aria-hidden="true" />
                <span>Attendance Breakdown</span>
                <span className="text-xs font-medium text-muted-foreground tabular-nums">
                  ({activeCount})
                </span>
              </CardTitle>
              <CardDescription className="text-xs sm:text-sm">
                Switch between trainee, program, and session attendance summaries
              </CardDescription>
            </div>

            {/* Segmented View Switcher */}
            <div
              role="tablist"
              aria-label="Attendance breakdown view"
              className="grid grid-cols-3 sm:inline-flex rounded-lg border bg-muted/60 p-1 gap-1"
            >
              {VIEW_TABS.map((tab) => {
                const selected = activeView === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveView(tab.id)}
                    className={cn(
                      'report-action-btn rounded-md py-2 px-3.5 text-xs sm:text-sm font-medium transition-colors min-h-[44px] sm:min-h-0 whitespace-nowrap',
                      selected
                        ? 'bg-background text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search Filter */}
          <div className="relative max-w-md">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={
                activeView === 'trainee'
                  ? 'Search trainee name, email, or program...'
                  : activeView === 'program'
                    ? 'Search program name...'
                    : 'Search session title, date, or program...'
              }
              aria-label="Filter attendance breakdown"
              className="pl-9 pr-9 min-h-[44px] sm:min-h-10"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </CardHeader>

        <CardContent className="p-4 sm:p-6 pt-0">
          {activeCount === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              No matching records found{normalizedQuery ? ` for "${searchQuery.trim()}"` : ''}.
            </div>
          ) : isMobile ? (
            /* Mobile (<640px): Discrete Stacked Semantic Cards, zero horizontal scroll */
            <div data-testid="attendance-mobile-cards" className="space-y-3">
              {activeView === 'trainee' &&
                filteredTrainees.map((row) => {
                  const rateMeta = getRateBadgeMeta(row.attendanceRate);
                  return (
                    <article
                      key={`${row.traineeId}-${row.programId}`}
                      className="rounded-xl border bg-card p-4 space-y-3 shadow-xs"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <h4 className="text-sm font-semibold text-foreground truncate">
                            {row.traineeName}
                          </h4>
                          <p className="text-xs text-muted-foreground truncate">
                            {row.programName}
                          </p>
                          {row.email && (
                            <p className="text-xs text-muted-foreground truncate">{row.email}</p>
                          )}
                        </div>
                        <div className="text-right shrink-0 space-y-1">
                          <p className="text-base font-bold text-foreground tabular-nums leading-none">
                            {formatRate(row.attendanceRate)}
                          </p>
                          <span
                            className={cn(
                              'inline-flex items-center rounded-md border py-0.5 px-2 text-[11px] font-medium',
                              rateMeta.className
                            )}
                          >
                            {rateMeta.label}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <StatusPill label="Present" value={row.present} tone="present" />
                        <StatusPill label="Late" value={row.late} tone="late" />
                        <StatusPill label="Excused" value={row.excused} tone="excused" />
                        <StatusPill label="Absent" value={row.absent} tone="absent" />
                        <StatusPill label="Unrec." value={row.unrecorded} tone="unrecorded" />
                      </div>
                    </article>
                  );
                })}

              {activeView === 'program' &&
                filteredPrograms.map((row) => {
                  const rateMeta = getRateBadgeMeta(row.attendanceRate);
                  return (
                    <article
                      key={row.programId}
                      className="rounded-xl border bg-card p-4 space-y-3 shadow-xs"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <h4 className="text-sm font-semibold text-foreground">
                            {row.programName}
                          </h4>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {row.sessions} sessions · Coverage {formatRate(row.recordCoverageRate)}
                          </p>
                        </div>
                        <div className="text-right shrink-0 space-y-1">
                          <p className="text-base font-bold text-foreground tabular-nums leading-none">
                            {formatRate(row.attendanceRate)}
                          </p>
                          <span
                            className={cn(
                              'inline-flex items-center rounded-md border py-0.5 px-2 text-[11px] font-medium',
                              rateMeta.className
                            )}
                          >
                            {rateMeta.label}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <StatusPill label="Present" value={row.present} tone="present" />
                        <StatusPill label="Late" value={row.late} tone="late" />
                        <StatusPill label="Excused" value={row.excused} tone="excused" />
                        <StatusPill label="Absent" value={row.absent} tone="absent" />
                      </div>
                    </article>
                  );
                })}

              {activeView === 'session' &&
                filteredSessions.map((row) => {
                  const rateMeta = getRateBadgeMeta(row.attendanceRate);
                  return (
                    <article
                      key={row.sessionId}
                      className="rounded-xl border bg-card p-4 space-y-3 shadow-xs"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <h4 className="text-sm font-semibold text-foreground">{row.title}</h4>
                          <p className="text-xs text-muted-foreground">{row.programName}</p>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {row.sessionDate}
                            {row.startTime && row.endTime
                              ? ` · ${row.startTime}–${row.endTime}`
                              : ''}
                          </p>
                        </div>
                        <div className="text-right shrink-0 space-y-1">
                          <p className="text-base font-bold text-foreground tabular-nums leading-none">
                            {formatRate(row.attendanceRate)}
                          </p>
                          <span
                            className={cn(
                              'inline-flex items-center rounded-md border py-0.5 px-2 text-[11px] font-medium',
                              rateMeta.className
                            )}
                          >
                            {rateMeta.label}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <StatusPill label="Present" value={row.present} tone="present" />
                        <StatusPill label="Late" value={row.late} tone="late" />
                        <StatusPill label="Excused" value={row.excused} tone="excused" />
                        <StatusPill label="Absent" value={row.absent} tone="absent" />
                      </div>
                    </article>
                  );
                })}
            </div>
          ) : (
            /* Tablet / Desktop (>=640px): Dense Sticky-Header Tables */
            <div
              data-testid="attendance-desktop-table"
              className="max-h-[420px] overflow-auto rounded-lg border"
            >
              {activeView === 'trainee' && (
                <table className="w-full border-collapse text-sm">
                  <thead className="sticky top-0 z-10 bg-muted/95 backdrop-blur-xs border-b">
                    <tr>
                      <th className="py-2.5 px-4 text-left text-xs font-semibold text-muted-foreground">
                        Trainee
                      </th>
                      <th className="py-2.5 px-4 text-left text-xs font-semibold text-muted-foreground">
                        Program
                      </th>
                      <th className="py-2.5 px-3 text-right text-xs font-semibold text-muted-foreground">
                        Present
                      </th>
                      <th className="py-2.5 px-3 text-right text-xs font-semibold text-muted-foreground">
                        Late
                      </th>
                      <th className="py-2.5 px-3 text-right text-xs font-semibold text-muted-foreground">
                        Excused
                      </th>
                      <th className="py-2.5 px-3 text-right text-xs font-semibold text-muted-foreground">
                        Absent
                      </th>
                      <th className="py-2.5 px-3 text-right text-xs font-semibold text-muted-foreground">
                        Unrecorded
                      </th>
                      <th className="py-2.5 px-4 text-right text-xs font-semibold text-muted-foreground">
                        Rate
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {filteredTrainees.map((row) => {
                      const rateMeta = getRateBadgeMeta(row.attendanceRate);
                      return (
                        <tr
                          key={`${row.traineeId}-${row.programId}`}
                          className="hover:bg-muted/40 transition-colors"
                        >
                          <td className="py-3 px-4">
                            <p className="font-medium text-foreground">{row.traineeName}</p>
                            {row.email && (
                              <p className="text-xs text-muted-foreground">{row.email}</p>
                            )}
                          </td>
                          <td className="py-3 px-4 text-muted-foreground">{row.programName}</td>
                          <td className="py-3 px-3 text-right font-medium tabular-nums">
                            {row.present}
                          </td>
                          <td className="py-3 px-3 text-right font-medium tabular-nums">
                            {row.late}
                          </td>
                          <td className="py-3 px-3 text-right font-medium tabular-nums">
                            {row.excused}
                          </td>
                          <td className="py-3 px-3 text-right font-medium tabular-nums">
                            {row.absent}
                          </td>
                          <td className="py-3 px-3 text-right text-muted-foreground tabular-nums">
                            {row.unrecorded}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <span
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-md border py-1 px-2.5 text-xs font-semibold tabular-nums',
                                rateMeta.className
                              )}
                            >
                              <span>{formatRate(row.attendanceRate)}</span>
                              <span className="font-normal">· {rateMeta.label}</span>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}

              {activeView === 'program' && (
                <table className="w-full border-collapse text-sm">
                  <thead className="sticky top-0 z-10 bg-muted/95 backdrop-blur-xs border-b">
                    <tr>
                      <th className="py-2.5 px-4 text-left text-xs font-semibold text-muted-foreground">
                        Program
                      </th>
                      <th className="py-2.5 px-3 text-right text-xs font-semibold text-muted-foreground">
                        Sessions
                      </th>
                      <th className="py-2.5 px-3 text-right text-xs font-semibold text-muted-foreground">
                        Present
                      </th>
                      <th className="py-2.5 px-3 text-right text-xs font-semibold text-muted-foreground">
                        Late
                      </th>
                      <th className="py-2.5 px-3 text-right text-xs font-semibold text-muted-foreground">
                        Excused
                      </th>
                      <th className="py-2.5 px-3 text-right text-xs font-semibold text-muted-foreground">
                        Absent
                      </th>
                      <th className="py-2.5 px-3 text-right text-xs font-semibold text-muted-foreground">
                        Coverage
                      </th>
                      <th className="py-2.5 px-4 text-right text-xs font-semibold text-muted-foreground">
                        Rate
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {filteredPrograms.map((row) => {
                      const rateMeta = getRateBadgeMeta(row.attendanceRate);
                      return (
                        <tr
                          key={row.programId}
                          className="hover:bg-muted/40 transition-colors"
                        >
                          <td className="py-3 px-4 font-medium text-foreground">
                            {row.programName}
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums">{row.sessions}</td>
                          <td className="py-3 px-3 text-right font-medium tabular-nums">
                            {row.present}
                          </td>
                          <td className="py-3 px-3 text-right font-medium tabular-nums">
                            {row.late}
                          </td>
                          <td className="py-3 px-3 text-right font-medium tabular-nums">
                            {row.excused}
                          </td>
                          <td className="py-3 px-3 text-right font-medium tabular-nums">
                            {row.absent}
                          </td>
                          <td className="py-3 px-3 text-right text-muted-foreground tabular-nums">
                            {formatRate(row.recordCoverageRate)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <span
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-md border py-1 px-2.5 text-xs font-semibold tabular-nums',
                                rateMeta.className
                              )}
                            >
                              <span>{formatRate(row.attendanceRate)}</span>
                              <span className="font-normal">· {rateMeta.label}</span>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}

              {activeView === 'session' && (
                <table className="w-full border-collapse text-sm">
                  <thead className="sticky top-0 z-10 bg-muted/95 backdrop-blur-xs border-b">
                    <tr>
                      <th className="py-2.5 px-4 text-left text-xs font-semibold text-muted-foreground">
                        Date
                      </th>
                      <th className="py-2.5 px-4 text-left text-xs font-semibold text-muted-foreground">
                        Session
                      </th>
                      <th className="py-2.5 px-4 text-left text-xs font-semibold text-muted-foreground">
                        Program
                      </th>
                      <th className="py-2.5 px-3 text-right text-xs font-semibold text-muted-foreground">
                        Present
                      </th>
                      <th className="py-2.5 px-3 text-right text-xs font-semibold text-muted-foreground">
                        Late
                      </th>
                      <th className="py-2.5 px-3 text-right text-xs font-semibold text-muted-foreground">
                        Excused
                      </th>
                      <th className="py-2.5 px-3 text-right text-xs font-semibold text-muted-foreground">
                        Absent
                      </th>
                      <th className="py-2.5 px-4 text-right text-xs font-semibold text-muted-foreground">
                        Rate
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {filteredSessions.map((row) => {
                      const rateMeta = getRateBadgeMeta(row.attendanceRate);
                      return (
                        <tr
                          key={row.sessionId}
                          className="hover:bg-muted/40 transition-colors"
                        >
                          <td className="py-3 px-4 whitespace-nowrap tabular-nums text-foreground">
                            {row.sessionDate}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-medium text-foreground">{row.title}</p>
                            {row.startTime && row.endTime && (
                              <p className="text-xs text-muted-foreground tabular-nums">
                                {row.startTime} – {row.endTime}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 text-muted-foreground">{row.programName}</td>
                          <td className="py-3 px-3 text-right font-medium tabular-nums">
                            {row.present}
                          </td>
                          <td className="py-3 px-3 text-right font-medium tabular-nums">
                            {row.late}
                          </td>
                          <td className="py-3 px-3 text-right font-medium tabular-nums">
                            {row.excused}
                          </td>
                          <td className="py-3 px-3 text-right font-medium tabular-nums">
                            {row.absent}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <span
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-md border py-1 px-2.5 text-xs font-semibold tabular-nums',
                                rateMeta.className
                              )}
                            >
                              <span>{formatRate(row.attendanceRate)}</span>
                              <span className="font-normal">· {rateMeta.label}</span>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
