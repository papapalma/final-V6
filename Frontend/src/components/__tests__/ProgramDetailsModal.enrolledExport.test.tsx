import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import * as XLSX from 'xlsx';
import ProgramDetailsModal from '../ProgramDetailsModal';
import {
  formatProgramEnrollmentRows,
  exportProgramEnrollmentsToExcel,
  exportProgramEnrollmentsToCSV,
} from '../../utils/excelExport';
import { generateProgramEnrollmentsPDF } from '../../utils/pdfGenerator';
import enrollmentService, { type Enrollment } from '../../services/enrollmentService';
import sessionService from '../../services/sessionService';
import attendanceService from '../../services/attendanceService';
import api from '../../services/api';
import { toast } from 'sonner';
import type { Program } from '../../utils/programHelpers';

const mockAutoTable = vi.fn();
const mockSave = vi.fn();
const mockWriteFile = vi.fn();

vi.mock('xlsx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('xlsx')>();
  return {
    ...actual,
    writeFile: (...args: unknown[]) => mockWriteFile(...args),
  };
});

vi.mock('jspdf', () => ({
  jsPDF: vi.fn().mockImplementation(function MockJsPDF(this: Record<string, unknown>) {
    this.internal = {
      pageSize: {
        getWidth: () => 297,
        getHeight: () => 210,
      },
    };
    this.setFillColor = vi.fn();
    this.rect = vi.fn();
    this.setTextColor = vi.fn();
    this.setFont = vi.fn();
    this.setFontSize = vi.fn();
    this.text = vi.fn();
    this.addImage = vi.fn();
    this.autoTable = mockAutoTable.mockImplementation(() => {
      this.lastAutoTable = { finalY: 90 };
    });
    this.getNumberOfPages = vi.fn(() => 1);
    this.setPage = vi.fn();
    this.save = mockSave;
  }),
}));

vi.mock('jspdf-autotable', () => ({}));

vi.mock('../../contexts/ReviewAlertsContext', () => ({
  useReviewAlerts: () => ({
    cvByProgram: {},
  }),
}));

vi.mock('../../contexts/BrandingContext', () => ({
  getCachedBranding: () => ({
    companyName: 'Bongabong Manpower Development Center',
    tagline: 'Skills Training Center',
    logoUrl: '',
  }),
  getCachedLogoDataUrl: () => null,
  getBrandInitials: () => 'BMDC',
}));

vi.mock('../../services/enrollmentService', () => ({
  default: {
    fetchEnrollments: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../../services/sessionService', () => ({
  default: {
    getSessionsByProgram: vi.fn(),
  },
}));

vi.mock('../../services/attendanceService', () => ({
  default: {
    getAttendanceStats: vi.fn(),
  },
}));

vi.mock('../../services/api', () => ({
  default: {
    get: vi.fn(),
    patch: vi.fn(),
  },
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

const MOCK_PROGRAM: Program = {
  id: 'prog-1',
  name: 'Attendance QA Testing Program',
  description: 'QA Program',
  duration: '6 weeks',
  type_of_funding: 'LGU Funded',
  icon: 'GraduationCap',
  status: 'active',
  startDate: '2026-11-02',
  endDate: '2026-12-18',
  photoUrl: '',
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
  instructor: 'QA Instructor',
  enrollment_limit: 25,
  max_trainees: 25,
};

const MOCK_ENROLLMENTS: Enrollment[] = [
  {
    id: 'enr-1',
    trainee_id: 'tr-1',
    program_id: 'prog-1',
    status: 'enrolled',
    enrollment_date: '2026-11-28',
    created_at: '2026-11-28T00:00:00Z',
    updated_at: '2026-11-28T00:00:00Z',
    trainee: {
      id: 'tr-1',
      first_name: 'Kate',
      middle_name: 'M.',
      last_name: 'Agoncillo',
      email: 'kateagoncillo71@gmail.com',
      phone: '09171234567',
      sex: 'Female',
      street: '123 Rizal St',
      barangay: 'Poblacion',
      municipality: 'Bongabong',
      province: 'Oriental Mindoro',
    },
  },
  {
    id: 'enr-2',
    trainee_id: 'tr-2',
    program_id: 'prog-1',
    status: 'active',
    enrollment_date: '2026-11-27',
    created_at: '2026-11-27T00:00:00Z',
    updated_at: '2026-11-27T00:00:00Z',
    trainee: {
      id: 'tr-2',
      first_name: 'Kenn',
      middle_name: null,
      last_name: 'Napa',
      email: 'kenntolentino05@gmail.com',
      phone: null,
      sex: 'Male',
      street: null,
      barangay: 'San Isidro',
      municipality: 'Bongabong',
      province: null,
    },
  },
];

describe('Program Enrolled Trainees Roster Exporters', () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    vi.clearAllMocks();
    URL.createObjectURL = vi.fn(() => 'blob:mock-csv-url');
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it('formats extended trainee fields (gender, contact, assembled address) with N/A fallbacks', () => {
    const rows = formatProgramEnrollmentRows(MOCK_ENROLLMENTS);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      index: 1,
      fullName: 'Kate M. Agoncillo',
      gender: 'Female',
      contactNumber: '09171234567',
      email: 'kateagoncillo71@gmail.com',
      address: '123 Rizal St, Poblacion, Bongabong, Oriental Mindoro',
      status: 'enrolled',
    });
    expect(rows[1]).toMatchObject({
      index: 2,
      fullName: 'Kenn Napa',
      gender: 'Male',
      contactNumber: 'N/A',
      address: 'San Isidro, Bongabong',
      status: 'active',
    });
  });

  it('exportProgramEnrollmentsToExcel writes Program Summary and Enrolled Trainees sheets', () => {
    exportProgramEnrollmentsToExcel(MOCK_PROGRAM, MOCK_ENROLLMENTS);

    expect(mockWriteFile).toHaveBeenCalledTimes(1);
    const [workbook, filename] = mockWriteFile.mock.calls[0] as [XLSX.WorkBook, string];
    expect(workbook.SheetNames).toEqual(['Program Summary', 'Enrolled Trainees']);
    expect(filename).toMatch(/^Attendance_QA_Testing_Program_Enrolled_Trainees_\d{4}-\d{2}-\d{2}\.xlsx$/);

    const traineeSheetRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      workbook.Sheets['Enrolled Trainees']
    );
    expect(traineeSheetRows[0]).toMatchObject({
      'Full Name': 'Kate M. Agoncillo',
      'Gender': 'Female',
      'Contact Number': '09171234567',
      'Address': '123 Rizal St, Poblacion, Bongabong, Oriental Mindoro',
    });
  });

  it('exportProgramEnrollmentsToCSV creates a UTF-8 CSV download with summary and extended columns', async () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const capturedBlobs: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      if (blob instanceof Blob) capturedBlobs.push(blob);
      return 'blob:mock-csv-url';
    });

    exportProgramEnrollmentsToCSV(MOCK_PROGRAM, MOCK_ENROLLMENTS);

    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-csv-url');
    expect(capturedBlobs).toHaveLength(1);
    const csvText = await capturedBlobs[0].text();
    expect(csvText).toContain('Program Name,Attendance QA Testing Program');
    expect(csvText).toContain('Instructor,QA Instructor');
    expect(csvText).toContain('Full Name,Gender,Contact Number,Email Address,Address,Enrollment Date,Status');
    expect(csvText).toContain('Kate M. Agoncillo,Female,09171234567');
    expect(csvText).toContain('"123 Rizal St, Poblacion, Bongabong, Oriental Mindoro"');

    clickSpy.mockRestore();
  });

  it('generateProgramEnrollmentsPDF renders Program Summary and Enrolled Trainees autoTables', () => {
    generateProgramEnrollmentsPDF(MOCK_PROGRAM, MOCK_ENROLLMENTS);

    expect(mockAutoTable).toHaveBeenCalledTimes(2);
    expect(mockSave).toHaveBeenCalledWith(
      expect.stringMatching(/^Attendance_QA_Testing_Program_Enrolled_Trainees_\d{4}-\d{2}-\d{2}\.pdf$/)
    );
  });
});

describe('ProgramDetailsModal — Enrolled Trainees Download Menu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(sessionService.getSessionsByProgram).mockResolvedValue({
      success: true,
      data: [],
    } as never);
    vi.mocked(attendanceService.getAttendanceStats).mockResolvedValue({
      success: true,
      data: { total: 0, present: 0, absent: 0, late: 0, excused: 0, attendanceRate: 0 },
    } as never);
    vi.mocked(api.get).mockResolvedValue({ data: [] } as never);
    URL.createObjectURL = vi.fn(() => 'blob:mock-csv-url');
    URL.revokeObjectURL = vi.fn();
  });

  it('renders header Download dropdown in Enrolled Trainees sub-modal and exports PDF, Excel, and CSV', async () => {
    const user = userEvent.setup();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url.startsWith('/enrollments')) {
        return Promise.resolve({ data: MOCK_ENROLLMENTS }) as never;
      }
      return Promise.resolve({ data: [] }) as never;
    });

    render(
      <MemoryRouter>
        <ProgramDetailsModal
          program={MOCK_PROGRAM}
          open={true}
          onOpenChange={vi.fn()}
          canManage={true}
        />
      </MemoryRouter>
    );

    const enrolledCardButton = await screen.findByRole('button', { name: /view enrollments/i });
    await user.click(enrolledCardButton);

    const downloadBtn = await screen.findByRole('button', { name: /download enrolled trainees/i });
    expect(downloadBtn).toBeEnabled();

    // PDF
    await user.click(downloadBtn);
    await user.click(await screen.findByRole('menuitem', { name: /export pdf/i }));
    await waitFor(() => {
      expect(mockSave).toHaveBeenCalledTimes(1);
      expect(toast.success).toHaveBeenCalledWith('Enrolled trainees PDF downloaded');
    });

    // Excel
    await user.click(downloadBtn);
    await user.click(await screen.findByRole('menuitem', { name: /export excel/i }));
    await waitFor(() => {
      expect(mockWriteFile).toHaveBeenCalledTimes(1);
      expect(toast.success).toHaveBeenCalledWith('Enrolled trainees Excel downloaded');
    });

    // CSV
    await user.click(downloadBtn);
    await user.click(await screen.findByRole('menuitem', { name: /export csv/i }));
    await waitFor(() => {
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(toast.success).toHaveBeenCalledWith('Enrolled trainees CSV downloaded');
    });

    clickSpy.mockRestore();
  });

  it('disables the Download button when no trainees are enrolled', async () => {
    const user = userEvent.setup();
    vi.mocked(api.get).mockResolvedValue({ data: [] } as never);

    render(
      <MemoryRouter>
        <ProgramDetailsModal
          program={MOCK_PROGRAM}
          open={true}
          onOpenChange={vi.fn()}
          canManage={true}
        />
      </MemoryRouter>
    );

    const enrolledCardButton = await screen.findByRole('button', { name: /view enrollments/i });
    await user.click(enrolledCardButton);

    const downloadBtn = await screen.findByRole('button', { name: /download enrolled trainees/i });
    expect(downloadBtn).toBeDisabled();
  });
});
