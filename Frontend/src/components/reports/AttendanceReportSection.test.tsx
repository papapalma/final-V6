import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AttendanceReport } from '../../services/reportService';
import AttendanceReportSection, { type AttendanceReportState } from './AttendanceReportSection';
import AttendanceExportMenu from '../attendance/AttendanceExportMenu';
import PrintableReport from '../PrintableReport';

const {
  mockUseMediaQuery,
  mockGetAttendanceReport,
  mockExportReportToCSV,
  mockGenerateAttendancePDF,
  mockExportAttendanceToExcel,
} = vi.hoisted(() => ({
  mockUseMediaQuery: vi.fn<(query: string) => boolean>(),
  mockGetAttendanceReport: vi.fn(),
  mockExportReportToCSV: vi.fn(),
  mockGenerateAttendancePDF: vi.fn(),
  mockExportAttendanceToExcel: vi.fn(),
}));

vi.mock('../../hooks/useMediaQuery', () => ({
  breakpoints: {
    mobile: '(max-width: 639px)',
    mobileLandscape: '(min-width: 640px) and (max-width: 767px)',
    tablet: '(min-width: 768px) and (max-width: 1023px)',
    desktop: '(min-width: 1024px)',
    wide: '(min-width: 1280px)',
    ultraWide: '(min-width: 1536px)',
  },
  useMediaQuery: (query: string) => mockUseMediaQuery(query),
}));

vi.mock('../../services/reportService', () => ({
  default: {
    getAttendanceReport: (...args: unknown[]) => mockGetAttendanceReport(...args),
    exportReportToCSV: (...args: unknown[]) => mockExportReportToCSV(...args),
  },
}));

vi.mock('../../utils/pdfGenerator', () => ({
  generateAttendancePDF: (...args: unknown[]) => mockGenerateAttendancePDF(...args),
}));

vi.mock('../../utils/excelExport', () => ({
  exportAttendanceToExcel: (...args: unknown[]) => mockExportAttendanceToExcel(...args),
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

function buildSampleReport(): AttendanceReport {
  return {
    filters: { startDate: '2026-04-01', endDate: '2026-04-30', programId: 'prog-1' },
    summary: {
      totalSessions: 5,
      excludedSessions: 1,
      activeSessions: 4,
      totalExpectedRecords: 20,
      totalRecordedRecords: 18,
      present: 14,
      absent: 2,
      late: 1,
      excused: 1,
      unrecorded: 2,
      attendanceRate: 80,
      recordCoverageRate: 90,
    },
    byProgram: [
      {
        programId: 'prog-1',
        programName: 'Welding NC II',
        sessions: 4,
        expected: 20,
        recorded: 18,
        present: 14,
        absent: 2,
        late: 1,
        excused: 1,
        attendanceRate: 80,
        recordCoverageRate: 90,
      },
    ],
    bySession: [
      {
        sessionId: 'sess-1',
        title: 'Workshop Orientation',
        sessionDate: '2026-04-03',
        startTime: '08:00',
        endTime: '12:00',
        programId: 'prog-1',
        programName: 'Welding NC II',
        expected: 5,
        recorded: 5,
        present: 4,
        absent: 0,
        late: 1,
        excused: 0,
        attendanceRate: 100,
      },
    ],
    byTrainee: [
      {
        traineeId: 'tr-1',
        traineeName: 'Juan Dela Cruz',
        email: 'juan@example.com',
        programId: 'prog-1',
        programName: 'Welding NC II',
        expected: 4,
        recorded: 4,
        present: 3,
        late: 1,
        absent: 0,
        excused: 0,
        unrecorded: 0,
        attendanceRate: 100,
      },
      {
        traineeId: 'tr-2',
        traineeName: 'Maria Santos',
        email: 'maria@example.com',
        programId: 'prog-1',
        programName: 'Welding NC II',
        expected: 4,
        recorded: 3,
        present: 2,
        late: 0,
        absent: 1,
        excused: 0,
        unrecorded: 1,
        attendanceRate: 50,
      },
    ],
    trend: [
      {
        date: '2026-04-03',
        expected: 5,
        recorded: 5,
        present: 4,
        absent: 0,
        late: 1,
        excused: 0,
        attendanceRate: 100,
      },
    ],
  };
}

describe('AttendanceReportSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseMediaQuery.mockReturnValue(false);
  });

  it('renders nothing when state is idle', () => {
    const { container } = render(<AttendanceReportSection state={{ status: 'idle' }} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders loading skeletons when state is loading', () => {
    render(<AttendanceReportSection state={{ status: 'loading' }} />);
    expect(screen.getByLabelText('Attendance Analytics Loading')).toHaveAttribute(
      'aria-busy',
      'true'
    );
  });

  it('renders error alert and calls onRetry when Retry button is clicked', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(
      <AttendanceReportSection
        state={{ status: 'error', message: 'Network timeout while loading attendance' }}
        onRetry={onRetry}
      />
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Network timeout while loading attendance')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders contextual empty state when report has no sessions or records', () => {
    const emptyState: AttendanceReportState = {
      status: 'success',
      data: {
        filters: {},
        summary: {
          totalSessions: 0,
          excludedSessions: 0,
          activeSessions: 0,
          totalExpectedRecords: 0,
          totalRecordedRecords: 0,
          present: 0,
          absent: 0,
          late: 0,
          excused: 0,
          unrecorded: 0,
          attendanceRate: 0,
          recordCoverageRate: 0,
        },
        byProgram: [],
        bySession: [],
        byTrainee: [],
        trend: [],
      },
    };

    render(
      <AttendanceReportSection
        state={emptyState}
        programFilterLabel="Welding NC II"
      />
    );

    expect(screen.getByText('No attendance records for this period')).toBeInTheDocument();
    expect(screen.getByText(/Welding NC II/)).toBeInTheDocument();
  });

  it('renders desktop sticky table, switches views, and filters by search query', async () => {
    const user = userEvent.setup();
    mockUseMediaQuery.mockReturnValue(false);

    render(
      <AttendanceReportSection state={{ status: 'success', data: buildSampleReport() }} />
    );

    expect(screen.getByTestId('attendance-desktop-table')).toBeInTheDocument();
    expect(screen.queryByTestId('attendance-mobile-cards')).not.toBeInTheDocument();

    // KPI values
    expect(screen.getByText('Attendance Rate')).toBeInTheDocument();
    expect(screen.getByText('80.0%')).toBeInTheDocument();
    expect(screen.getByText('Late / Excused')).toBeInTheDocument();
    expect(screen.getByText('Absent / Unrecorded')).toBeInTheDocument();

    // Trainee rows visible by default
    expect(screen.getByText('Juan Dela Cruz')).toBeInTheDocument();
    expect(screen.getByText('Maria Santos')).toBeInTheDocument();

    // Filter trainees via search
    const searchInput = screen.getByLabelText('Filter attendance breakdown');
    await user.type(searchInput, 'Maria');
    expect(screen.queryByText('Juan Dela Cruz')).not.toBeInTheDocument();
    expect(screen.getByText('Maria Santos')).toBeInTheDocument();

    // Clear search and switch to By Session and By Program
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    await user.click(screen.getByRole('tab', { name: 'By Session' }));
    expect(screen.getByText('Workshop Orientation')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'By Program' }));
    expect(screen.getByText('Welding NC II')).toBeInTheDocument();
  });

  it('renders discrete stacked cards on mobile viewport (<640px)', () => {
    mockUseMediaQuery.mockImplementation((query: string) => query === '(max-width: 639px)');

    render(
      <AttendanceReportSection state={{ status: 'success', data: buildSampleReport() }} />
    );

    expect(screen.getByTestId('attendance-mobile-cards')).toBeInTheDocument();
    expect(screen.queryByTestId('attendance-desktop-table')).not.toBeInTheDocument();
    expect(screen.getByText('Juan Dela Cruz')).toBeInTheDocument();
    expect(screen.getByText('On Track')).toBeInTheDocument();
    expect(screen.getByText('At Risk')).toBeInTheDocument();
  });
});

describe('AttendanceExportMenu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAttendanceReport.mockResolvedValue(buildSampleReport());
    mockExportReportToCSV.mockResolvedValue(undefined);
  });

  it('renders Radix dropdown on desktop and executes PDF, Excel (cached), CSV, and Print actions', async () => {
    const user = userEvent.setup();
    mockUseMediaQuery.mockReturnValue(false);
    const onPrint = vi.fn();

    render(
      <AttendanceExportMenu
        programId="prog-1"
        programName="Welding NC II"
        startDate="2026-04-01"
        endDate="2026-04-30"
        onPrint={onPrint}
      />
    );

    // 1. Export PDF (fetches report once)
    await user.click(screen.getByRole('button', { name: /Export Report/i }));
    await user.click(await screen.findByText('Export PDF'));
    await waitFor(() => expect(mockGenerateAttendancePDF).toHaveBeenCalledTimes(1));
    expect(mockGetAttendanceReport).toHaveBeenCalledTimes(1);
    expect(mockGetAttendanceReport).toHaveBeenCalledWith({
      programId: 'prog-1',
      startDate: '2026-04-01',
      endDate: '2026-04-30',
    });

    // 2. Export Excel (reuses cached report for same programId + dates)
    await user.click(screen.getByRole('button', { name: /Export Report/i }));
    await user.click(await screen.findByText('Export Excel'));
    await waitFor(() => expect(mockExportAttendanceToExcel).toHaveBeenCalledTimes(1));
    expect(mockGetAttendanceReport).toHaveBeenCalledTimes(1);

    // 3. Export CSV
    await user.click(screen.getByRole('button', { name: /Export Report/i }));
    await user.click(await screen.findByText('Export CSV'));
    await waitFor(() =>
      expect(mockExportReportToCSV).toHaveBeenCalledWith('attendance', {
        startDate: '2026-04-01',
        endDate: '2026-04-30',
        program_id: 'prog-1',
      })
    );

    // 4. Print Report
    await user.click(screen.getByRole('button', { name: /Export Report/i }));
    await user.click(await screen.findByText('Print Report'));
    await waitFor(() => expect(onPrint).toHaveBeenCalledTimes(1));
    expect(onPrint).toHaveBeenCalledWith(
      expect.objectContaining({ summary: expect.any(Object) }),
      expect.objectContaining({ scope: 'month' })
    );
  });

  it('renders mobile bottom sheet, supports Escape/scrim dismissal, and invokes export action', async () => {
    const user = userEvent.setup();
    mockUseMediaQuery.mockImplementation((query: string) => {
      if (query === '(max-width: 639px)') return true;
      if (query === '(prefers-reduced-motion: reduce)') return true;
      if (query === '(prefers-reduced-transparency: reduce)') return true;
      return false;
    });
    const onPrint = vi.fn();

    render(
      <AttendanceExportMenu
        programId="prog-1"
        programName="Welding NC II"
        startDate="2026-04-01"
        endDate="2026-04-30"
        onPrint={onPrint}
      />
    );

    const trigger = screen.getByRole('button', { name: /Export Report/i });
    await user.click(trigger);

    const sheet = await screen.findByTestId('attendance-export-sheet');
    expect(sheet).toBeInTheDocument();
    expect(sheet).toHaveAttribute('role', 'dialog');

    // Escape closes the sheet
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByTestId('attendance-export-sheet')).not.toBeInTheDocument()
    );

    // Reopen and close via scrim
    await user.click(trigger);
    await screen.findByTestId('attendance-export-sheet');
    await user.click(screen.getByTestId('attendance-export-scrim'));
    await waitFor(() =>
      expect(screen.queryByTestId('attendance-export-sheet')).not.toBeInTheDocument()
    );

    // Reopen and trigger Print Report
    await user.click(trigger);
    await screen.findByTestId('attendance-export-sheet');
    await user.click(screen.getByRole('button', { name: /Print Report/i }));
    await waitFor(() => expect(onPrint).toHaveBeenCalledTimes(1));
  });
});

describe('PrintableReport attendance integration', () => {
  it('renders attendance tables for attendance reportType and hides lending/inventory tables', () => {
    const report = buildSampleReport();
    const { container } = render(
      <PrintableReport
        reportTitle="Attendance Report"
        dateFrom="2026-04-01"
        dateTo="2026-04-30"
        reportType="attendance"
        generatedAt="2026-04-30T10:00:00.000Z"
        attendanceReport={report}
        roleFlags={{ isLocalAdmin: true, isInventoryStaff: false }}
      />
    );

    expect(screen.getByText(/Attendance Only/)).toBeInTheDocument();
    expect(container.querySelector('.attendance-summary-table')).toBeInTheDocument();
    expect(container.querySelector('.attendance-by-program-table')).toBeInTheDocument();
    expect(container.querySelector('.attendance-by-trainee-table')).toBeInTheDocument();
    expect(screen.getByText('Juan Dela Cruz')).toBeInTheDocument();
    expect(container.querySelector('.activity-trend-table')).not.toBeInTheDocument();
    expect(container.querySelector('.summary-stats-table')).not.toBeInTheDocument();
  });

  it('hides attendance tables when isInventoryStaff is true', () => {
    const report = buildSampleReport();
    const { container } = render(
      <PrintableReport
        reportTitle="Reports & Analytics"
        dateFrom="2026-04-01"
        dateTo="2026-04-30"
        reportType="all"
        generatedAt="2026-04-30T10:00:00.000Z"
        summaryStats={{ totalLendings: 5, itemsReturned: 4, activeLoans: 1, newTrainees: 0 }}
        activityData={[]}
        categoryData={[]}
        programData={[]}
        attendanceReport={report}
        roleFlags={{ isInventoryStaff: true }}
      />
    );

    expect(container.querySelector('.attendance-summary-table')).not.toBeInTheDocument();
    expect(container.querySelector('.attendance-by-trainee-table')).not.toBeInTheDocument();
  });
});
