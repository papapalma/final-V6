import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { BrowserRouter } from 'react-router-dom';
import ReportsPage from '../ReportsPage';
import reportService from '../../services/reportService';
import { toast } from 'sonner';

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

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'test-user-id',
      email: 'test@example.com',
      role: 'local_admin',
      name: 'Test Admin',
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

vi.mock('recharts', () => ({
  LineChart: ({ children }: { children: React.ReactNode }) => <div data-testid="line-chart">{children}</div>,
  Line: () => null,
  BarChart: ({ children }: { children: React.ReactNode }) => <div data-testid="bar-chart">{children}</div>,
  Bar: () => null,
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

describe('ReportsPage — Per-Section Print Lifecycle', () => {
  const originalPrint = window.print;
  let windowPrintSpy: ReturnType<typeof vi.fn>;
  let addEventListenerSpy: ReturnType<typeof vi.spyOn>;
  let removeEventListenerSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    windowPrintSpy = vi.fn();
    window.print = windowPrintSpy as unknown as typeof window.print;
    addEventListenerSpy = vi.spyOn(window, 'addEventListener');
    removeEventListenerSpy = vi.spyOn(window, 'removeEventListener');

    vi.mocked(reportService.getDashboardStats).mockResolvedValue({
      trainees: { total: 2, newInPeriod: 1, active: 2, completed: 0, inactive: 0 },
      inventory: { total: 5, available: 4, borrowed: 1, lowStock: 0 },
      lending: { total: 3, active: 1, overdue: 0, returned: 2 },
      programs: { total: 1, ongoing: 1, upcoming: 0, completed: 0 },
      employmentStatusCounts: { Employed: 1 },
    });
    vi.mocked(reportService.getTraineeReport).mockResolvedValue({
      totalEnrollments: 1,
      byProgram: { 'Welding NC II': 1 },
      byStatus: { enrolled: 1 },
      enrollmentTrend: [],
      completionRate: 0,
      employmentStatusCounts: { Employed: 1 },
      employmentStatusRecords: [
        {
          id: 'tr-1',
          name: 'Maria Santos',
          employmentStatus: 'Employed',
          traineeStatus: 'active',
          programId: 'prog-1',
          program: 'Welding NC II',
        },
      ],
    });
    vi.mocked(reportService.getActivityAnalytics).mockResolvedValue({
      totalActions: 3,
      byAction: {},
      byModule: {},
      trend: [{ date: '2026-12-01', borrowed: 2, returned: 1, total: 3 }],
      topUsers: [],
      recent: [],
    });
    vi.mocked(reportService.getInventoryReport).mockResolvedValue({
      totalItems: 5,
      byCategory: { Tools: 5 },
      lowStockItems: [],
    });
    vi.mocked(reportService.getProgramReport).mockResolvedValue({
      totalPrograms: 1,
      enrollmentRate: 50,
      completionRate: 0,
      byCategory: {},
      popularPrograms: [],
      programStats: [
        {
          id: 'prog-1',
          name: 'Welding NC II',
          status: 'active',
          enrolledCount: 1,
          completedCount: 0,
          completionRate: 0,
          capacity: 20,
          start_date: '2026-11-01',
          end_date: '2026-12-18',
          students: ['Maria Santos'],
        },
      ],
    });
    vi.mocked(reportService.getAttendanceReport).mockResolvedValue({
      filters: {},
      summary: {
        totalSessions: 1,
        excludedSessions: 0,
        activeSessions: 1,
        totalExpectedRecords: 1,
        totalRecordedRecords: 1,
        present: 1,
        absent: 0,
        late: 0,
        excused: 0,
        unrecorded: 0,
        attendanceRate: 100,
        recordCoverageRate: 100,
      },
      byProgram: [],
      bySession: [],
      byTrainee: [],
      trend: [],
    });
  });

  afterEach(() => {
    window.print = originalPrint;
    vi.restoreAllMocks();
  });

  const renderReportsPage = () =>
    render(
      <BrowserRouter>
        <ReportsPage />
      </BrowserRouter>
    );

  it('registers and cleans up the afterprint listener on unmount', async () => {
    const { unmount } = renderReportsPage();

    await waitFor(() => {
      expect(screen.getByText('Reports & Analytics')).toBeInTheDocument();
    });

    const afterprintHandler = addEventListenerSpy.mock.calls.find(
      (call) => call[0] === 'afterprint'
    )?.[1];
    expect(afterprintHandler).toBeDefined();

    unmount();
    expect(removeEventListenerSpy).toHaveBeenCalledWith('afterprint', afterprintHandler);
  });

  it('prints only the selected section and resets state on afterprint', async () => {
    const user = userEvent.setup();
    renderReportsPage();

    const trigger = await screen.findByRole('button', { name: 'Download Items by Category' });
    await waitFor(() => expect(trigger).toBeEnabled());

    await user.click(trigger);
    await user.click(await screen.findByRole('menuitem', { name: /^print$/i }));

    await waitFor(() => {
      expect(windowPrintSpy).toHaveBeenCalledTimes(1);
    });

    const container = document.querySelector('.print-container');
    expect(container).toBeInTheDocument();
    expect(container?.textContent).toContain('Items by Category Report');
    expect(container?.textContent).toContain('Tools');
    expect(container?.textContent).not.toContain('Employment Status');

    window.dispatchEvent(new Event('afterprint'));
    await waitFor(() => {
      expect(document.querySelector('.print-container')).not.toBeInTheDocument();
    });
  });

  it('handles sequential section prints cleanly', async () => {
    const user = userEvent.setup();
    renderReportsPage();

    const programTrigger = await screen.findByRole('button', { name: 'Download Trainees by Program' });
    await waitFor(() => expect(programTrigger).toBeEnabled());

    await user.click(programTrigger);
    await user.click(await screen.findByRole('menuitem', { name: /^print$/i }));

    await waitFor(() => expect(windowPrintSpy).toHaveBeenCalledTimes(1));
    expect(document.querySelector('.print-container')?.textContent).toContain('Trainees by Program');

    window.dispatchEvent(new Event('afterprint'));
    await waitFor(() => expect(document.querySelector('.print-container')).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Download Borrowing Activity Trend' }));
    await user.click(await screen.findByRole('menuitem', { name: /^print$/i }));

    await waitFor(() => expect(windowPrintSpy).toHaveBeenCalledTimes(2));
    expect(document.querySelector('.print-container')?.textContent).toContain('Borrowing Activity Trend');
  });

  it('shows a helpful error toast and resets state when window.print throws', async () => {
    const user = userEvent.setup();
    windowPrintSpy.mockImplementation(() => {
      throw new Error('Print dialog failed');
    });

    renderReportsPage();

    const trigger = await screen.findByRole('button', { name: 'Download Items by Category' });
    await waitFor(() => expect(trigger).toBeEnabled());

    await user.click(trigger);
    await user.click(await screen.findByRole('menuitem', { name: /^print$/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringMatching(/failed to open print dialog/i)
      );
    });
    expect(document.querySelector('.print-container')).not.toBeInTheDocument();
  });

  it('keeps section Download triggers keyboard focusable', async () => {
    renderReportsPage();

    const trigger = await screen.findByRole('button', { name: 'Download Trainees by Program' });
    await waitFor(() => expect(trigger).toBeEnabled());

    trigger.focus();
    expect(trigger).toHaveFocus();
  });
});
