import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as XLSX from 'xlsx';
import type { AttendanceReport } from '../services/reportService';
import { exportAttendanceToExcel, exportReportsToExcel } from './excelExport';
import { generateAttendancePDF } from './pdfGenerator';
import { formatReportType } from './printFormatters';

const { mockAutoTable, mockSave, mockAddPage, mockSetPage, mockText, mockWriteFile } = vi.hoisted(() => ({
  mockAutoTable: vi.fn(),
  mockSave: vi.fn(),
  mockAddPage: vi.fn(),
  mockSetPage: vi.fn(),
  mockText: vi.fn(),
  mockWriteFile: vi.fn(),
}));

vi.mock('xlsx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('xlsx')>();
  return {
    ...actual,
    writeFile: mockWriteFile,
  };
});

vi.mock('jspdf', () => {
  class MockJsPDF {
    internal = {
      pageSize: {
        getWidth: () => 210,
        getHeight: () => 297,
      },
      getNumberOfPages: () => 2,
      getCurrentPageInfo: () => ({ pageNumber: 1 }),
    };
    lastAutoTable = { finalY: 90 };
    setFillColor = vi.fn();
    setDrawColor = vi.fn();
    rect = vi.fn();
    setTextColor = vi.fn();
    setFontSize = vi.fn();
    setFont = vi.fn();
    text = mockText;
    addImage = vi.fn();
    addPage = mockAddPage;
    setPage = mockSetPage;
    getNumberOfPages = () => 2;
    save = mockSave;
    autoTable = mockAutoTable;
  }
  return { jsPDF: MockJsPDF };
});

vi.mock('jspdf-autotable', () => ({}));

vi.mock('../contexts/BrandingContext', () => ({
  getCachedBranding: () => ({
    companyName: 'Bongabong Manpower Development Center',
    tagline: 'TESDA Accredited Training Center',
    logoUrl: null,
  }),
  getCachedLogoDataUrl: () => null,
  getBrandInitials: () => 'BMDC',
  useBranding: () => ({
    companyName: 'Bongabong Manpower Development Center',
    tagline: 'TESDA Accredited Training Center',
    logoUrl: null,
  }),
}));

function createSampleAttendanceReport(multiProgram = true): AttendanceReport {
  const byProgram = [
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
    ...(multiProgram
      ? [
          {
            programId: 'prog-2',
            programName: 'Electrical Installation NC II',
            sessions: 2,
            expected: 10,
            recorded: 10,
            present: 9,
            absent: 1,
            late: 0,
            excused: 0,
            attendanceRate: 90,
            recordCoverageRate: 100,
          },
        ]
      : []),
  ];

  return {
    filters: {
      startDate: '2026-04-01',
      endDate: '2026-04-30',
    },
    summary: {
      totalSessions: multiProgram ? 7 : 5,
      excludedSessions: 1,
      activeSessions: multiProgram ? 6 : 4,
      totalExpectedRecords: multiProgram ? 30 : 20,
      totalRecordedRecords: multiProgram ? 28 : 18,
      present: multiProgram ? 23 : 14,
      absent: multiProgram ? 3 : 2,
      late: 1,
      excused: 1,
      unrecorded: 2,
      attendanceRate: multiProgram ? 83.3 : 80,
      recordCoverageRate: multiProgram ? 93.3 : 90,
    },
    byProgram,
    bySession: [
      {
        sessionId: 'sess-1',
        title: 'Day 1 Safety Orientation',
        sessionDate: '2026-04-02',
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
        date: '2026-04-02',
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

function createEmptyAttendanceReport(): AttendanceReport {
  return {
    filters: { startDate: '2026-04-01', endDate: '2026-04-30' },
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
  };
}

describe('Attendance Export Utilities & Print Formatting', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('formatReportType', () => {
    it('formats attendance report type cleanly', () => {
      expect(formatReportType('attendance')).toBe('Attendance Only');
      expect(formatReportType('all')).toBe('All Activity');
      expect(formatReportType('trainees')).toBe('Trainees Only');
    });
  });

  describe('exportAttendanceToExcel', () => {
    it('creates all 5 expected sheets with summary and trainee rows', () => {
      const report = createSampleAttendanceReport(true);

      exportAttendanceToExcel(report, {
        title: 'April Attendance',
        programName: 'Welding NC II',
        dateFrom: '2026-04-01',
        dateTo: '2026-04-30',
        customFilename: 'custom_attendance_export',
      });

      expect(mockWriteFile).toHaveBeenCalledTimes(1);
      const [workbook, filename] = mockWriteFile.mock.calls[0];
      expect(filename).toBe('custom_attendance_export.xlsx');
      expect(workbook.SheetNames).toEqual([
        'Summary',
        'By Trainee',
        'By Program',
        'By Session',
        'Daily Trend',
      ]);

      const summaryRows = XLSX.utils.sheet_to_json<{ Metric: string; Value: string | number }>(
        workbook.Sheets['Summary']
      );
      expect(summaryRows.find((r) => r.Metric === 'Attendance Rate (%)')?.Value).toBe('83.3%');
      expect(summaryRows.find((r) => r.Metric === 'Unrecorded')?.Value).toBe(2);

      const traineeRows = XLSX.utils.sheet_to_json<{ 'Trainee Name': string; Present: number }>(
        workbook.Sheets['By Trainee']
      );
      expect(traineeRows).toHaveLength(2);
      expect(traineeRows[0]['Trainee Name']).toBe('Juan Dela Cruz');
      expect(traineeRows[0].Present).toBe(3);
    });

    it('handles empty attendance data gracefully without throwing', () => {
      expect(() => exportAttendanceToExcel(createEmptyAttendanceReport())).not.toThrow();
      expect(mockWriteFile).toHaveBeenCalledTimes(1);
      const [workbook] = mockWriteFile.mock.calls[0];
      expect(workbook.SheetNames).toEqual([
        'Summary',
        'By Trainee',
        'By Program',
        'By Session',
        'Daily Trend',
      ]);
    });
  });

  describe('exportReportsToExcel', () => {
    const baseData = {
      reportTitle: 'Reports & Analytics',
      dateFrom: '2026-04-01',
      dateTo: '2026-04-30',
      summaryStats: {
        totalLendings: 12,
        itemsReturned: 10,
        activeLoans: 2,
        newTrainees: 8,
      },
      activityData: [{ date: '2026-04-02', borrowed: 3, returned: 2 }],
      categoryData: [{ name: 'Tools', value: 12 }],
      programData: [{ program: 'Welding NC II', trainees: 15 }],
    };

    it('preserves existing sheets when attendanceReport is omitted', () => {
      exportReportsToExcel(baseData, 'legacy_report');

      const [workbook, filename] = mockWriteFile.mock.calls[0];
      expect(filename).toBe('legacy_report.xlsx');
      expect(workbook.SheetNames).toEqual([
        'Summary',
        'Lending Activity',
        'Categories',
        'Trainees by Program',
      ]);
    });

    it('includes attendance KPIs and sheets when attendanceReport is provided', () => {
      exportReportsToExcel(
        {
          ...baseData,
          attendanceReport: createSampleAttendanceReport(true),
        },
        'all_activity_with_attendance'
      );

      const [workbook] = mockWriteFile.mock.calls[0];
      expect(workbook.SheetNames).toEqual([
        'Summary',
        'Lending Activity',
        'Categories',
        'Trainees by Program',
        'Attendance by Trainee',
        'Attendance by Program',
        'Attendance by Session',
        'Attendance Daily Trend',
      ]);

      const summaryRows = XLSX.utils.sheet_to_json<{ Metric: string; Value: string | number }>(
        workbook.Sheets['Summary']
      );
      expect(summaryRows.find((r) => r.Metric === 'Attendance Rate (%)')?.Value).toBe('83.3%');
      expect(summaryRows.find((r) => r.Metric === 'Attendance Present')?.Value).toBe(23);
    });
  });

  describe('generateAttendancePDF', () => {
    it('renders Summary, By Program (>1), By Trainee, By Session tables and page-numbered footer', () => {
      const report = createSampleAttendanceReport(true);

      expect(() =>
        generateAttendancePDF(report, {
          title: 'Monthly Attendance Report',
          programName: 'All Programs',
          dateFrom: '2026-04-01',
          dateTo: '2026-04-30',
        })
      ).not.toThrow();

      // Summary + By Program + By Trainee + By Session = 4 autoTable calls
      expect(mockAutoTable).toHaveBeenCalledTimes(4);
      expect(mockSetPage).toHaveBeenCalledWith(1);
      expect(mockSetPage).toHaveBeenCalledWith(2);
      expect(mockText).toHaveBeenCalledWith(
        expect.stringContaining('Page 1 of 2'),
        expect.any(Number),
        expect.any(Number),
        expect.objectContaining({ align: 'center' })
      );
      expect(mockSave).toHaveBeenCalledWith(expect.stringMatching(/^BMDC_Attendance_.*\.pdf$/));
    });

    it('omits By Program table when report contains only 1 program', () => {
      const report = createSampleAttendanceReport(false);

      generateAttendancePDF(report, { programName: 'Welding NC II' });

      // Summary + By Trainee + By Session = 3 autoTable calls
      expect(mockAutoTable).toHaveBeenCalledTimes(3);
      expect(mockSave).toHaveBeenCalledWith(
        expect.stringContaining('BMDC_Attendance_Welding_NC_II_')
      );
    });

    it('handles empty attendance report without throwing', () => {
      expect(() => generateAttendancePDF(createEmptyAttendanceReport())).not.toThrow();
      expect(mockAutoTable).toHaveBeenCalledTimes(3);
      expect(mockSave).toHaveBeenCalledTimes(1);
    });
  });
});
