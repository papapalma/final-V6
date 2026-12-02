import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import AttendancePage from '../AttendancePage';
import programService from '../../services/programService';
import sessionService from '../../services/sessionService';
import attendanceService from '../../services/attendanceService';
import reportService, { type AttendanceReport } from '../../services/reportService';

let currentMockRole: string = 'local_admin';

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'user-1',
      email: 'coord@example.com',
      role: currentMockRole,
      name: 'Taylor Coord',
    },
    isAuthReady: true,
    isAuthenticated: true,
    hasPermission: () => true,
  }),
}));

vi.mock('../../contexts/ReviewAlertsContext', () => ({
  useReviewAlerts: () => ({
    cvByProgram: {},
    cvByProgramDate: {},
    unreviewedAttendanceIds: new Set<string>(),
    refreshAlerts: vi.fn(),
  }),
}));

vi.mock('../../contexts/BrandingContext', () => ({
  useBranding: () => ({
    companyName: 'BMDC',
    tagline: 'Bongabong Manpower Development Center',
    logoUrl: '',
  }),
}));

vi.mock('../../components/DashboardLayout', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('../../services/programService', () => ({
  default: {
    getProgramById: vi.fn(),
  },
}));

vi.mock('../../services/sessionService', () => ({
  default: {
    getSessionsByProgram: vi.fn(),
  },
}));

vi.mock('../../services/attendanceService', () => ({
  default: {
    getAdminDashboard: vi.fn(),
    getDayAttendance: vi.fn(),
    getSchedules: vi.fn(),
    activateSchedule: vi.fn(),
  },
}));

vi.mock('../../services/notificationService', () => ({
  default: {
    sendAttendanceReminders: vi.fn(),
  },
}));

vi.mock('../../services/reportService', () => ({
  default: {
    getAttendanceReport: vi.fn(),
    exportReportToCSV: vi.fn(),
  },
}));

vi.mock('../../utils/pdfGenerator', () => ({
  generateAttendancePDF: vi.fn(),
}));

vi.mock('../../utils/excelExport', () => ({
  exportAttendanceToExcel: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

const MOCK_REPORT: AttendanceReport = {
  filters: { startDate: '2026-04-01', endDate: '2026-04-30', programId: 'prog-1' },
  summary: {
    totalSessions: 2,
    excludedSessions: 0,
    activeSessions: 2,
    totalExpectedRecords: 10,
    totalRecordedRecords: 10,
    present: 9,
    late: 1,
    excused: 0,
    absent: 0,
    unrecorded: 0,
    attendanceRate: 100,
    recordCoverageRate: 100,
  },
  byProgram: [
    {
      programId: 'prog-1',
      programName: 'Welding NC II',
      sessions: 2,
      expected: 10,
      recorded: 10,
      present: 9,
      late: 1,
      excused: 0,
      absent: 0,
      attendanceRate: 100,
      recordCoverageRate: 100,
    },
  ],
  bySession: [],
  byTrainee: [
    {
      traineeId: 'tr-1',
      traineeName: 'Maria Santos',
      email: 'maria@example.com',
      programId: 'prog-1',
      programName: 'Welding NC II',
      expected: 2,
      recorded: 2,
      present: 2,
      late: 0,
      absent: 0,
      excused: 0,
      unrecorded: 0,
      attendanceRate: 100,
    },
  ],
  trend: [],
};

describe('AttendancePage — Export Menu & Print Integration', () => {
  const originalMatchMedia = window.matchMedia;
  const originalPrint = window.print;

  beforeEach(() => {
    vi.clearAllMocks();
    currentMockRole = 'local_admin';

    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    window.print = vi.fn();

    vi.mocked(programService.getProgramById).mockResolvedValue({
      id: 'prog-1',
      name: 'Welding NC II',
      start_date: '2026-04-01',
      end_date: '2026-06-30',
    } as never);
    vi.mocked(sessionService.getSessionsByProgram).mockResolvedValue({
      success: true,
      data: [],
    } as never);
    vi.mocked(attendanceService.getAdminDashboard).mockResolvedValue({
      success: true,
      data: {
        summaryCards: { attendanceRate: 95, presentToday: 8, lateToday: 1 },
        dailyTrend: [],
      },
    } as never);
    vi.mocked(attendanceService.getDayAttendance).mockResolvedValue({
      success: true,
      data: { session_id: null, records: [], noRecord: [] },
    } as never);
    vi.mocked(attendanceService.getSchedules).mockResolvedValue({
      success: true,
      data: [],
    } as never);
    vi.mocked(reportService.getAttendanceReport).mockResolvedValue(MOCK_REPORT);
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    window.print = originalPrint;
  });

  const renderPage = () =>
    render(
      <MemoryRouter initialEntries={['/programs/prog-1/attendance']}>
        <Routes>
          <Route path="/programs/:id/attendance" element={<AttendancePage />} />
        </Routes>
      </MemoryRouter>
    );

  it('mounts Export Report menu for local_admin, prints PrintableReport, and cleans up on afterprint', async () => {
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText('Welding NC II')).toBeInTheDocument();

    const exportTrigger = screen.getByRole('button', { name: /export report/i });
    expect(exportTrigger).toBeInTheDocument();

    // Setup Wizard button has tactile .report-action-btn class
    expect(screen.getByRole('button', { name: /setup wizard/i })).toHaveClass('report-action-btn');

    await user.click(exportTrigger);
    await user.click(await screen.findByRole('menuitem', { name: /print report/i }));

    await waitFor(() => {
      const now = new Date();
      const expectedToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      expect(reportService.getAttendanceReport).toHaveBeenCalledWith(
        expect.objectContaining({
          programId: 'prog-1',
          endDate: expectedToday,
        })
      );
      expect(window.print).toHaveBeenCalledTimes(1);
    });

    // Dropdown menu must be closed before print capture so it never overlays the printed report
    expect(screen.queryByRole('menuitem', { name: /print report/i })).not.toBeInTheDocument();

    const printContainer = document.querySelector('.print-container');
    expect(printContainer).toBeInTheDocument();
    expect(printContainer?.textContent).toContain('Welding NC II — Attendance Report');
    expect(printContainer?.textContent).toContain('Maria Santos');

    // Main UI container is hidden while printing
    expect(document.querySelector('.no-print')).toBeInTheDocument();

    // Cleanup on afterprint
    window.dispatchEvent(new Event('afterprint'));
    await waitFor(() => {
      expect(document.querySelector('.print-container')).not.toBeInTheDocument();
    });
  });

  it('mounts Export Report menu for staff_training_coordinator', async () => {
    currentMockRole = 'staff_training_coordinator';
    renderPage();

    expect(await screen.findByText('Welding NC II')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /export report/i })).toBeInTheDocument();
  });

  it('hides Export Report menu when user lacks override role', async () => {
    currentMockRole = 'staff_inventory_manager';
    renderPage();

    expect(await screen.findByText('Welding NC II')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /export report/i })).not.toBeInTheDocument();
  });

  it('switches scope to Whole Program to export full program attendance range', async () => {
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText('Welding NC II')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /export report/i }));
    await user.click(await screen.findByRole('button', { name: /whole program/i }));
    await user.click(await screen.findByRole('menuitem', { name: /export csv/i }));

    await waitFor(() => {
      expect(reportService.exportReportToCSV).toHaveBeenCalledWith(
        'attendance',
        expect.objectContaining({
          program_id: 'prog-1',
          startDate: '2026-04-01',
          endDate: '2026-06-30',
        })
      );
    });
  });

  it('hides Radix dropdown/menu portals under @media print in print.css', () => {
    const css = readFileSync(resolve(__dirname, '../../styles/print.css'), 'utf8');
    expect(css).toContain('[role="menu"]');
    expect(css).toContain('[data-radix-popper-content-wrapper]');
    expect(css).toContain('[data-radix-portal]');
  });
});
