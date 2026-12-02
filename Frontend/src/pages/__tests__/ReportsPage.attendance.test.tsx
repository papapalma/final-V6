import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { BrowserRouter } from 'react-router-dom';
import ReportsPage from '../ReportsPage';
import reportService, { type AttendanceReport } from '../../services/reportService';
import {
  exportActivitySection,
  exportAttendanceSection,
  exportCategorySection,
  exportEmploymentStatusSection,
  exportProgramEnrollmentSection,
} from '../../utils/reportSectionExport';

let currentMockRole: string = 'local_admin';

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'user-1',
      email: 'admin@example.com',
      role: currentMockRole,
      name: 'Alex Admin',
    },
    isAuthReady: true,
    isAuthenticated: true,
    login: vi.fn(),
    logout: vi.fn(),
    loading: false,
    hasPermission: () => true,
  }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('../../contexts/ThemeContext', () => ({
  useTheme: () => ({
    theme: 'light',
    setTheme: vi.fn(),
  }),
  ThemeProvider: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('../../contexts/MessengerContext', () => ({
  useMessenger: () => ({
    unreadTotalCount: 0,
    isPanelOpen: false,
    openPanel: vi.fn(),
    closePanel: vi.fn(),
    togglePanel: vi.fn(),
  }),
  MessengerProvider: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('../../contexts/BrandingContext', () => ({
  useBranding: () => ({
    companyName: 'BMDC',
    tagline: 'Bongabong Manpower Development Center',
    logoUrl: '',
  }),
}));

vi.mock('../../components/DashboardLayout', () => ({
  default: ({ title, children }: { title?: string; children: React.ReactNode }) => (
    <div>
      {title && <h1>{title}</h1>}
      {children}
    </div>
  ),
}));

vi.mock('../../services/reportService', () => ({
  default: {
    getDashboardStats: vi.fn(),
    getTraineeReport: vi.fn(),
    getActivityAnalytics: vi.fn(),
    getInventoryReport: vi.fn(),
    getProgramReport: vi.fn(),
    getAttendanceReport: vi.fn(),
    exportReportToPDF: vi.fn(),
    exportReportToCSV: vi.fn(),
  },
}));

vi.mock('../../utils/reportSectionExport', () => ({
  exportActivitySection: vi.fn(),
  exportCategorySection: vi.fn(),
  exportProgramEnrollmentSection: vi.fn(),
  exportEmploymentStatusSection: vi.fn(),
  exportAttendanceSection: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock('../../utils/logger', () => ({
  default: {
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));

vi.mock('recharts', () => ({
  LineChart: ({ children }: { children: React.ReactNode }) => <div data-testid="line-chart">{children}</div>,
  Line: () => null,
  PieChart: ({ children }: { children: React.ReactNode }) => <div data-testid="pie-chart">{children}</div>,
  Pie: () => null,
  Cell: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  Legend: () => null,
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const MOCK_ATTENDANCE_REPORT: AttendanceReport = {
  filters: { startDate: '2026-04-01', endDate: '2026-04-30' },
  summary: {
    totalSessions: 4,
    excludedSessions: 0,
    activeSessions: 4,
    totalExpectedRecords: 20,
    totalRecordedRecords: 18,
    present: 14,
    late: 2,
    excused: 1,
    absent: 1,
    unrecorded: 2,
    attendanceRate: 85,
    recordCoverageRate: 90,
  },
  byProgram: [
    {
      programId: 'prog-1',
      programName: 'Welding NC II',
      sessions: 2,
      expected: 10,
      recorded: 10,
      present: 8,
      late: 1,
      excused: 0,
      absent: 1,
      attendanceRate: 90,
      recordCoverageRate: 100,
    },
    {
      programId: 'prog-2',
      programName: 'Electrical NC II',
      sessions: 2,
      expected: 10,
      recorded: 8,
      present: 6,
      late: 1,
      excused: 1,
      absent: 0,
      attendanceRate: 80,
      recordCoverageRate: 80,
    },
  ],
  bySession: [
    {
      sessionId: 'sess-1',
      title: 'Day 1 Orientation',
      sessionDate: '2026-04-02',
      startTime: '08:00',
      endTime: '17:00',
      programId: 'prog-1',
      programName: 'Welding NC II',
      expected: 10,
      recorded: 10,
      present: 8,
      late: 1,
      excused: 0,
      absent: 1,
      attendanceRate: 90,
    },
  ],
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
  trend: [
    {
      date: '2026-04-02',
      expected: 10,
      recorded: 10,
      present: 8,
      late: 1,
      excused: 0,
      absent: 1,
      attendanceRate: 90,
    },
  ],
};

const MOCK_PROGRAMS = {
  totalPrograms: 2,
  enrollmentRate: 80,
  completionRate: 50,
  byCategory: {},
  popularPrograms: [],
  programStats: [
    {
      id: 'prog-1',
      name: 'Welding NC II',
      status: 'active',
      enrolledCount: 2,
      completedCount: 1,
      completionRate: 50,
      capacity: 20,
      start_date: '2026-04-01',
      end_date: '2026-06-30',
      students: ['Maria Santos', 'Juan Dela Cruz'],
    },
    {
      id: 'prog-2',
      name: 'Electrical NC II',
      status: 'active',
      enrolledCount: 1,
      completedCount: 0,
      completionRate: 0,
      capacity: 15,
      start_date: '2026-04-01',
      end_date: '2026-06-30',
      students: ['Ana Reyes'],
    },
  ],
};

const MOCK_EMPLOYMENT_RECORDS = [
  {
    id: 'tr-1',
    name: 'Maria Santos',
    employmentStatus: 'Employed',
    traineeStatus: 'active',
    programId: 'prog-1',
    program: 'Welding NC II',
  },
  {
    id: 'tr-2',
    name: 'Ana Reyes',
    employmentStatus: 'Unemployed',
    traineeStatus: 'completed',
    programId: 'prog-2',
    program: 'Electrical NC II',
  },
];

describe('ReportsPage — Per-Section Download, Print & Filter Integration', () => {
  const originalMatchMedia = window.matchMedia;
  const originalPrint = window.print;

  beforeEach(() => {
    vi.clearAllMocks();
    currentMockRole = 'local_admin';

    if (!Element.prototype.hasPointerCapture) {
      Element.prototype.hasPointerCapture = () => false;
    }
    if (!Element.prototype.setPointerCapture) {
      Element.prototype.setPointerCapture = () => {};
    }
    if (!Element.prototype.releasePointerCapture) {
      Element.prototype.releasePointerCapture = () => {};
    }
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = () => {};
    }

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

    vi.mocked(reportService.getDashboardStats).mockResolvedValue({
      trainees: { total: 3, newInPeriod: 2, active: 3, completed: 1, inactive: 0 },
      inventory: { total: 10, available: 8, borrowed: 2, lowStock: 1 },
      lending: { total: 12, active: 2, overdue: 0, returned: 10 },
      programs: { total: 2, ongoing: 2, upcoming: 0, completed: 0 },
      employmentStatusCounts: { Employed: 1, Unemployed: 1 },
    });
    vi.mocked(reportService.getTraineeReport).mockResolvedValue({
      totalEnrollments: 3,
      byProgram: {},
      byStatus: {},
      enrollmentTrend: [],
      completionRate: 50,
      employmentStatusCounts: { Employed: 1, Unemployed: 1 },
      employmentStatusRecords: MOCK_EMPLOYMENT_RECORDS,
    });
    vi.mocked(reportService.getActivityAnalytics).mockResolvedValue({
      totalActions: 5,
      byAction: {},
      byModule: {},
      trend: [{ date: '2026-04-02', borrowed: 3, returned: 2, total: 5 }],
      topUsers: [],
      recent: [],
    });
    vi.mocked(reportService.getInventoryReport).mockResolvedValue({
      totalItems: 10,
      byCategory: { Tools: 10 },
      lowStockItems: [],
    });
    vi.mocked(reportService.getProgramReport).mockResolvedValue(MOCK_PROGRAMS);
    vi.mocked(reportService.getAttendanceReport).mockResolvedValue(MOCK_ATTENDANCE_REPORT);
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    window.print = originalPrint;
  });

  const renderPage = () =>
    render(
      <BrowserRouter>
        <ReportsPage />
      </BrowserRouter>
    );

  it('removes top global export buttons and renders per-section Download menus for all 5 printable sections', async () => {
    renderPage();

    expect(await screen.findByText('Attendance Rate')).toBeInTheDocument();

    // Global top-level export buttons are removed
    expect(screen.queryByRole('button', { name: /^export csv$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^export excel$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^export pdf$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^print$/i })).not.toBeInTheDocument();

    // All 5 section-level Download buttons exist
    expect(screen.getByRole('button', { name: 'Download Borrowing Activity Trend' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Download Items by Category' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Download Trainees by Program' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Download Employment Status' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Download Attendance Analytics' })).toBeEnabled();
  });

  it('exports Trainees by Program with the active program filter and preserves full programOptions', async () => {
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => {
      expect(reportService.getProgramReport).toHaveBeenCalled();
    });

    // Select Welding NC II from desktop Program filter
    const programTriggers = screen.getAllByRole('combobox', { name: 'Program' });
    await user.click(programTriggers[0]);
    await user.click(await screen.findByRole('option', { name: 'Welding NC II' }));

    await waitFor(() => {
      expect(reportService.getAttendanceReport).toHaveBeenLastCalledWith(
        expect.objectContaining({ programId: 'prog-1' })
      );
      expect(reportService.getProgramReport).toHaveBeenLastCalledWith(
        expect.objectContaining({ program_id: 'prog-1' })
      );
      expect(reportService.getTraineeReport).toHaveBeenLastCalledWith(
        expect.objectContaining({ program_id: 'prog-1' })
      );
    });

    // Full programOptions remain selectable
    await user.click(programTriggers[0]);
    expect(await screen.findByRole('option', { name: 'Electrical NC II' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    // Open Trainees by Program Download menu and export PDF
    await user.click(screen.getByRole('button', { name: 'Download Trainees by Program' }));
    await user.click(await screen.findByRole('menuitem', { name: /export pdf/i }));

    expect(exportProgramEnrollmentSection).toHaveBeenCalledWith(
      'pdf',
      [expect.objectContaining({ id: 'prog-1', program: 'Welding NC II' })],
      { selectedProgramName: 'Welding NC II' }
    );
  });

  it('exports and prints Employment Status scoped to active Program + Trainee Status filters', async () => {
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText('Employment Status')).toBeInTheDocument();

    // Filter Employment Status by Trainee Status = active
    const statusTrigger = screen.getByRole('combobox', { name: 'Filter employment by trainee status' });
    await user.click(statusTrigger);
    await user.click(await screen.findByRole('option', { name: 'active' }));

    // Export Employment Status Excel
    await user.click(screen.getByRole('button', { name: 'Download Employment Status' }));
    await user.click(await screen.findByRole('menuitem', { name: /export excel/i }));

    expect(exportEmploymentStatusSection).toHaveBeenCalledWith(
      'excel',
      [expect.objectContaining({ id: 'tr-1', name: 'Maria Santos', traineeStatus: 'active' })],
      { programFilterLabel: 'All Programs', traineeStatusFilterLabel: 'active' }
    );

    // Print ONLY Employment Status section
    await user.click(screen.getByRole('button', { name: 'Download Employment Status' }));
    await user.click(await screen.findByRole('menuitem', { name: /^print$/i }));

    await waitFor(() => {
      expect(window.print).toHaveBeenCalledTimes(1);
    });
    const printText = document.querySelector('.print-container')?.textContent || '';
    expect(printText).toContain('Employment Status Report');
    expect(printText).toContain('Maria Santos');
    expect(printText).not.toContain('Ana Reyes');
    expect(printText).not.toContain('Items by Category');
    window.dispatchEvent(new Event('afterprint'));
  });

  it('switches to Attendance Only, hides non-attendance KPIs, and wires Attendance Analytics per-section PDF, Excel, CSV, and Print', async () => {
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Total Borrowed')).toBeInTheDocument();
    });

    const reportTypeTriggers = screen.getAllByRole('combobox', { name: 'Report Type' });
    await user.click(reportTypeTriggers[0]);
    await user.click(await screen.findByRole('option', { name: 'Attendance Only' }));

    await waitFor(() => {
      expect(screen.queryByText('Total Borrowed')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Attendance Rate')).toBeInTheDocument();

    // PDF
    await user.click(screen.getByRole('button', { name: 'Download Attendance Analytics' }));
    await user.click(await screen.findByRole('menuitem', { name: /export pdf/i }));
    expect(exportAttendanceSection).toHaveBeenCalledWith(
      'pdf',
      MOCK_ATTENDANCE_REPORT,
      expect.objectContaining({ dateFrom: expect.any(String), dateTo: expect.any(String) })
    );

    // Excel
    await user.click(screen.getByRole('button', { name: 'Download Attendance Analytics' }));
    await user.click(await screen.findByRole('menuitem', { name: /export excel/i }));
    expect(exportAttendanceSection).toHaveBeenCalledWith(
      'excel',
      MOCK_ATTENDANCE_REPORT,
      expect.objectContaining({ dateFrom: expect.any(String), dateTo: expect.any(String) })
    );

    // CSV
    await user.click(screen.getByRole('button', { name: 'Download Attendance Analytics' }));
    await user.click(await screen.findByRole('menuitem', { name: /export csv/i }));
    expect(exportAttendanceSection).toHaveBeenCalledWith(
      'csv',
      MOCK_ATTENDANCE_REPORT,
      expect.objectContaining({ dateFrom: expect.any(String), dateTo: expect.any(String) })
    );

    // Scoped Print
    await user.click(screen.getByRole('button', { name: 'Download Attendance Analytics' }));
    await user.click(await screen.findByRole('menuitem', { name: /^print$/i }));
    await waitFor(() => {
      expect(window.print).toHaveBeenCalledTimes(1);
    });
    expect(document.querySelector('.print-container')?.textContent).toContain('Attendance Only');
    window.dispatchEvent(new Event('afterprint'));
  });

  it('recovers from attendance fetch error via Retry button', async () => {
    const user = userEvent.setup();
    vi.mocked(reportService.getAttendanceReport)
      .mockRejectedValueOnce(new Error('Network offline'))
      .mockResolvedValueOnce(MOCK_ATTENDANCE_REPORT);

    renderPage();

    expect(await screen.findByText(/Unable to load attendance analytics/i)).toBeInTheDocument();
    expect(screen.getByText('Network offline')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /retry/i }));

    expect(await screen.findByText('Attendance Rate')).toBeInTheDocument();
    expect(reportService.getAttendanceReport).toHaveBeenCalledTimes(2);
  });

  it('isolates staff_inventory_manager and wires Borrowing Activity & Items by Category menus', async () => {
    const user = userEvent.setup();
    currentMockRole = 'staff_inventory_manager';

    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Inventory Reports')).toBeInTheDocument();
    });

    expect(reportService.getAttendanceReport).not.toHaveBeenCalled();
    expect(reportService.getProgramReport).not.toHaveBeenCalled();
    expect(screen.queryByRole('combobox', { name: 'Program' })).not.toBeInTheDocument();

    // Inventory manager defaults to Items Only -> Items by Category menu works
    await user.click(screen.getByRole('button', { name: 'Download Items by Category' }));
    await user.click(await screen.findByRole('menuitem', { name: /export csv/i }));
    expect(exportCategorySection).toHaveBeenCalledWith('csv', [{ name: 'Tools', value: 10 }]);

    // Switch to Lendings Only -> Borrowing Activity Trend menu works
    const reportTypeTriggers = screen.getAllByRole('combobox', { name: 'Report Type' });
    await user.click(reportTypeTriggers[0]);
    expect(screen.queryByRole('option', { name: 'Attendance Only' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('option', { name: 'Lendings Only' }));

    await user.click(await screen.findByRole('button', { name: 'Download Borrowing Activity Trend' }));
    await user.click(await screen.findByRole('menuitem', { name: /export pdf/i }));
    expect(exportActivitySection).toHaveBeenCalledWith(
      'pdf',
      [expect.objectContaining({ borrowed: 3, returned: 2 })],
      expect.objectContaining({ totalLendings: 12, itemsReturned: 10, activeLoans: 2 })
    );
  });

  it('supports Attendance Only for staff_training_coordinator', async () => {
    const user = userEvent.setup();
    currentMockRole = 'staff_training_coordinator';

    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Trainee & Program Reports')).toBeInTheDocument();
    });
    expect(reportService.getAttendanceReport).toHaveBeenCalledTimes(1);

    const reportTypeTriggers = screen.getAllByRole('combobox', { name: 'Report Type' });
    await user.click(reportTypeTriggers[0]);
    await user.click(await screen.findByRole('option', { name: 'Attendance Only' }));

    await waitFor(() => {
      expect(screen.queryByText('Total Enrollments')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Attendance Rate')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download Attendance Analytics' })).toBeEnabled();
  });
});
