import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  exportActivitySection,
  exportAttendanceSection,
  exportCategorySection,
  exportEmploymentStatusSection,
  exportProgramEnrollmentSection,
} from './reportSectionExport';

const { mockSave, mockAutoTable, mockWriteFile, mockGenerateAttendancePDF, mockExportAttendanceToExcel } =
  vi.hoisted(() => ({
    mockSave: vi.fn(),
    mockAutoTable: vi.fn(),
    mockWriteFile: vi.fn(),
    mockGenerateAttendancePDF: vi.fn(),
    mockExportAttendanceToExcel: vi.fn(),
  }));

vi.mock('jspdf', () => {
  class MockJsPDF {
    internal = { pageSize: { getWidth: () => 297, getHeight: () => 210 } };
    lastAutoTable = { finalY: 60 };
    setFillColor = vi.fn();
    rect = vi.fn();
    addImage = vi.fn();
    setTextColor = vi.fn();
    setFont = vi.fn();
    setFontSize = vi.fn();
    text = vi.fn();
    getNumberOfPages = () => 1;
    setPage = vi.fn();
    autoTable = (...args: unknown[]) => {
      mockAutoTable(...args);
      return this;
    };
    save = mockSave;
  }
  return { jsPDF: MockJsPDF };
});

vi.mock('jspdf-autotable', () => ({}));

vi.mock('xlsx', () => ({
  utils: {
    book_new: () => ({ SheetNames: [], Sheets: {} }),
    json_to_sheet: (rows: unknown[]) => ({ rows }),
    book_append_sheet: (wb: { SheetNames: string[]; Sheets: Record<string, unknown> }, ws: unknown, name: string) => {
      wb.SheetNames.push(name);
      wb.Sheets[name] = ws;
    },
  },
  writeFile: (...args: unknown[]) => mockWriteFile(...args),
}));

vi.mock('../contexts/BrandingContext', () => ({
  getCachedBranding: () => ({ companyName: 'BMDC', tagline: 'Training Center', logoUrl: '' }),
  getCachedLogoDataUrl: () => null,
  getBrandInitials: () => 'BMDC',
}));

vi.mock('./pdfGenerator', () => ({
  generateAttendancePDF: (...args: unknown[]) => mockGenerateAttendancePDF(...args),
}));

vi.mock('./excelExport', () => ({
  exportAttendanceToExcel: (...args: unknown[]) => mockExportAttendanceToExcel(...args),
  getFormattedDateString: () => '2026-12-02',
}));

describe('reportSectionExport', () => {
  let lastBlobText = '';
  let lastDownloadName = '';

  beforeEach(() => {
    vi.clearAllMocks();
    lastBlobText = '';
    lastDownloadName = '';

    globalThis.URL.createObjectURL = vi.fn((blob: Blob) => {
      void blob.text().then((t) => {
        lastBlobText = t;
      });
      return 'blob:mock';
    }) as typeof URL.createObjectURL;
    globalThis.URL.revokeObjectURL = vi.fn();

    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName === 'a') {
        vi.spyOn(el as HTMLAnchorElement, 'click').mockImplementation(() => {
          lastDownloadName = (el as HTMLAnchorElement).download;
        });
      }
      return el;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('exports Borrowing Activity Trend to PDF, Excel, and CSV and rejects empty data', () => {
    expect(() =>
      exportActivitySection('pdf', [], {
        dateFrom: '2026-12-01',
        dateTo: '2026-12-02',
        totalLendings: 0,
        itemsReturned: 0,
        activeLoans: 0,
      })
    ).toThrow(/No borrowing activity/i);

    const rows = [{ date: 'Dec 1', borrowed: 4, returned: 2 }];
    const opts = {
      dateFrom: '2026-12-01',
      dateTo: '2026-12-02',
      totalLendings: 4,
      itemsReturned: 2,
      activeLoans: 2,
    };

    exportActivitySection('pdf', rows, opts);
    expect(mockSave).toHaveBeenCalledWith('BMDC_Borrowing_Activity_2026-12-01_to_2026-12-02.pdf');

    exportActivitySection('excel', rows, opts);
    expect(mockWriteFile).toHaveBeenCalledWith(
      expect.objectContaining({ SheetNames: ['Summary', 'Borrowing Activity'] }),
      'BMDC_Borrowing_Activity_2026-12-01_to_2026-12-02.xlsx'
    );

    exportActivitySection('csv', rows, opts);
    expect(lastDownloadName).toBe('BMDC_Borrowing_Activity_2026-12-01_to_2026-12-02.csv');
  });

  it('exports Items by Category to PDF, Excel, and CSV', () => {
    const categories = [
      { name: 'Tools', value: 8 },
      { name: 'Safety Gear', value: 2 },
    ];

    exportCategorySection('pdf', categories);
    expect(mockSave).toHaveBeenCalledWith('BMDC_Items_By_Category_2026-12-02.pdf');

    exportCategorySection('excel', categories);
    expect(mockWriteFile).toHaveBeenCalledWith(
      expect.objectContaining({ SheetNames: ['Items by Category'] }),
      'BMDC_Items_By_Category_2026-12-02.xlsx'
    );

    exportCategorySection('csv', categories);
    expect(lastDownloadName).toBe('BMDC_Items_By_Category_2026-12-02.csv');
  });

  it('exports Trainees by Program with active program filter label and multi-sheet Excel', () => {
    const programs = [
      {
        id: 'prog-1',
        program: 'Welding NC II',
        trainees: 2,
        enrolledCount: 2,
        completedCount: 1,
        completionRate: 50,
        capacity: 25,
        status: 'active',
        students: ['Maria Santos', 'Juan Dela Cruz'],
      },
    ];

    exportProgramEnrollmentSection('pdf', programs, { selectedProgramName: 'Welding NC II' });
    expect(mockSave).toHaveBeenCalledWith('BMDC_Trainees_By_Program_Welding_NC_II_2026-12-02.pdf');

    exportProgramEnrollmentSection('excel', programs, { selectedProgramName: 'Welding NC II' });
    expect(mockWriteFile).toHaveBeenCalledWith(
      expect.objectContaining({ SheetNames: ['Program Summary', 'Enrolled Trainees'] }),
      'BMDC_Trainees_By_Program_Welding_NC_II_2026-12-02.xlsx'
    );

    exportProgramEnrollmentSection('csv', programs, { selectedProgramName: 'Welding NC II' });
    expect(lastDownloadName).toBe('BMDC_Trainees_By_Program_Welding_NC_II_2026-12-02.csv');
  });

  it('exports Employment Status with Program and Trainee Status filter metadata', async () => {
    const records = [
      {
        id: 'tr-1',
        name: 'Maria Santos',
        employmentStatus: 'Employed',
        traineeStatus: 'active',
        programId: 'prog-1',
        program: 'Welding NC II',
      },
    ];

    exportEmploymentStatusSection('pdf', records, {
      programFilterLabel: 'Welding NC II',
      traineeStatusFilterLabel: 'active',
    });
    expect(mockSave).toHaveBeenCalledWith('BMDC_Employment_Status_Welding_NC_II_active_2026-12-02.pdf');

    exportEmploymentStatusSection('excel', records, {
      programFilterLabel: 'Welding NC II',
      traineeStatusFilterLabel: 'active',
    });
    expect(mockWriteFile).toHaveBeenCalledWith(
      expect.objectContaining({ SheetNames: ['Summary', 'Employment Status'] }),
      'BMDC_Employment_Status_Welding_NC_II_active_2026-12-02.xlsx'
    );

    exportEmploymentStatusSection('csv', records, {
      programFilterLabel: 'Welding NC II',
      traineeStatusFilterLabel: 'active',
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(lastDownloadName).toBe('BMDC_Employment_Status_Welding_NC_II_active_2026-12-02.csv');
    expect(lastBlobText).toContain('Welding NC II');
    expect(lastBlobText).toContain('Maria Santos');
  });

  it('delegates Attendance Analytics PDF/Excel to branded generators and builds client-side CSV', () => {
    const report = {
      filters: {},
      summary: {
        totalSessions: 2,
        excludedSessions: 0,
        activeSessions: 2,
        totalExpectedRecords: 4,
        totalRecordedRecords: 4,
        present: 3,
        absent: 1,
        late: 0,
        excused: 0,
        unrecorded: 0,
        attendanceRate: 75,
        recordCoverageRate: 100,
      },
      byProgram: [],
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

    exportAttendanceSection('pdf', report, {
      programName: 'Welding NC II',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-02',
    });
    expect(mockGenerateAttendancePDF).toHaveBeenCalledTimes(1);

    exportAttendanceSection('excel', report, {
      programName: 'Welding NC II',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-02',
    });
    expect(mockExportAttendanceToExcel).toHaveBeenCalledTimes(1);

    exportAttendanceSection('csv', report, {
      programName: 'Welding NC II',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-02',
    });
    expect(lastDownloadName).toBe('BMDC_Attendance_Welding_NC_II_2026-12-01_to_2026-12-02.csv');
  });
});
