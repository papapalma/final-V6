import * as XLSX from 'xlsx';
import type { AttendanceReport } from '../services/reportService';
import type { Enrollment } from '../services/enrollmentService';
import type { Program } from './programHelpers';

/**
 * Utility function to format date string as YYYY-MM-DD
 */
export function getFormattedDateString(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Export Trainees list to an Excel (.xlsx) file
 * 
 * @param trainees - List of filtered trainee records to export
 * @param customFilename - Optional custom filename without extension
 */
export function exportTraineesToExcel(trainees: any[], customFilename?: string) {
  if (!trainees || trainees.length === 0) {
    throw new Error('No trainee records to export.');
  }

  // Map each trainee record into human-readable column headers
  const rows = trainees.map((t, idx) => ({
    '#': idx + 1,
    'Trainee ID': t.traineeId || t.id || 'N/A',
    'Full Name': t.fullName || `${t.firstName || ''} ${t.lastName || ''}`.trim() || 'N/A',
    'Program': t.programName || t.program || 'N/A',
    'Status': t.status || t.trainingStatus || 'Active',
    'Contact Number': t.contactNumber || t.phone || 'N/A',
    'Email Address': t.email || 'N/A',
    'Gender': t.gender || 'N/A',
    'Birthdate': t.birthDate ? new Date(t.birthDate).toLocaleDateString() : 'N/A',
    'Address': t.address || t.barangay || 'N/A',
    'Registered Date': t.createdAt ? new Date(t.createdAt).toLocaleDateString() : 'N/A',
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);

  // Set intelligent column widths
  const colWidths = [
    { wch: 4 },  // #
    { wch: 15 }, // Trainee ID
    { wch: 25 }, // Full Name
    { wch: 30 }, // Program
    { wch: 12 }, // Status
    { wch: 16 }, // Contact
    { wch: 25 }, // Email
    { wch: 10 }, // Gender
    { wch: 14 }, // Birthdate
    { wch: 25 }, // Address
    { wch: 16 }, // Registered Date
  ];
  worksheet['!cols'] = colWidths;

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Trainees');

  const filename = customFilename || `BMDC_Trainees_${getFormattedDateString()}`;
  XLSX.writeFile(workbook, `${filename}.xlsx`);
}

export interface AttendanceExcelOptions {
  title?: string;
  programName?: string;
  dateFrom?: string;
  dateTo?: string;
  customFilename?: string;
}

function resolveUnrecorded(report: AttendanceReport): number {
  if (typeof report.summary.unrecorded === 'number') {
    return report.summary.unrecorded;
  }
  return Math.max(0, report.summary.totalExpectedRecords - report.summary.totalRecordedRecords);
}

function buildAttendanceTraineeSheet(report: AttendanceReport): XLSX.WorkSheet {
  const byTrainee = report.byTrainee ?? [];
  const rows =
    byTrainee.length > 0
      ? byTrainee.map((row, idx) => ({
          '#': idx + 1,
          'Trainee Name': row.traineeName,
          'Email': row.email || 'N/A',
          'Program': row.programName,
          'Expected': row.expected,
          'Recorded': row.recorded,
          'Present': row.present,
          'Late': row.late,
          'Excused': row.excused,
          'Absent': row.absent,
          'Unrecorded': row.unrecorded,
          'Attendance Rate (%)': Number(row.attendanceRate.toFixed(1)),
        }))
      : [
          {
            '#': '-',
            'Trainee Name': 'No trainee attendance records for selected period',
            'Email': '',
            'Program': '',
            'Expected': '',
            'Recorded': '',
            'Present': '',
            'Late': '',
            'Excused': '',
            'Absent': '',
            'Unrecorded': '',
            'Attendance Rate (%)': '',
          },
        ];

  const sheet = XLSX.utils.json_to_sheet(rows);
  sheet['!cols'] = [
    { wch: 5 },
    { wch: 26 },
    { wch: 28 },
    { wch: 28 },
    { wch: 11 },
    { wch: 11 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 12 },
    { wch: 19 },
  ];
  return sheet;
}

function buildAttendanceProgramSheet(report: AttendanceReport): XLSX.WorkSheet {
  const byProgram = report.byProgram ?? [];
  const rows =
    byProgram.length > 0
      ? byProgram.map((row, idx) => ({
          '#': idx + 1,
          'Program': row.programName,
          'Sessions': row.sessions,
          'Expected': row.expected,
          'Recorded': row.recorded,
          'Present': row.present,
          'Late': row.late,
          'Excused': row.excused,
          'Absent': row.absent,
          'Attendance Rate (%)': Number(row.attendanceRate.toFixed(1)),
          'Record Coverage (%)': Number(row.recordCoverageRate.toFixed(1)),
        }))
      : [
          {
            '#': '-',
            'Program': 'No program attendance records for selected period',
            'Sessions': '',
            'Expected': '',
            'Recorded': '',
            'Present': '',
            'Late': '',
            'Excused': '',
            'Absent': '',
            'Attendance Rate (%)': '',
            'Record Coverage (%)': '',
          },
        ];

  const sheet = XLSX.utils.json_to_sheet(rows);
  sheet['!cols'] = [
    { wch: 5 },
    { wch: 30 },
    { wch: 11 },
    { wch: 11 },
    { wch: 11 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 19 },
    { wch: 19 },
  ];
  return sheet;
}

function buildAttendanceSessionSheet(report: AttendanceReport): XLSX.WorkSheet {
  const bySession = report.bySession ?? [];
  const rows =
    bySession.length > 0
      ? bySession.map((row, idx) => ({
          '#': idx + 1,
          'Date': row.sessionDate,
          'Session': row.title,
          'Time': row.startTime && row.endTime ? `${row.startTime} - ${row.endTime}` : 'N/A',
          'Program': row.programName,
          'Expected': row.expected,
          'Recorded': row.recorded,
          'Present': row.present,
          'Late': row.late,
          'Excused': row.excused,
          'Absent': row.absent,
          'Attendance Rate (%)': Number(row.attendanceRate.toFixed(1)),
        }))
      : [
          {
            '#': '-',
            'Date': '',
            'Session': 'No session attendance records for selected period',
            'Time': '',
            'Program': '',
            'Expected': '',
            'Recorded': '',
            'Present': '',
            'Late': '',
            'Excused': '',
            'Absent': '',
            'Attendance Rate (%)': '',
          },
        ];

  const sheet = XLSX.utils.json_to_sheet(rows);
  sheet['!cols'] = [
    { wch: 5 },
    { wch: 13 },
    { wch: 28 },
    { wch: 18 },
    { wch: 28 },
    { wch: 11 },
    { wch: 11 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 19 },
  ];
  return sheet;
}

function buildAttendanceTrendSheet(report: AttendanceReport): XLSX.WorkSheet {
  const trend = report.trend ?? [];
  const rows =
    trend.length > 0
      ? trend.map((row) => ({
          'Date': row.date,
          'Expected': row.expected,
          'Recorded': row.recorded,
          'Present': row.present,
          'Late': row.late,
          'Excused': row.excused,
          'Absent': row.absent,
          'Attendance Rate (%)': Number(row.attendanceRate.toFixed(1)),
        }))
      : [
          {
            'Date': 'No daily attendance trend for selected period',
            'Expected': '',
            'Recorded': '',
            'Present': '',
            'Late': '',
            'Excused': '',
            'Absent': '',
            'Attendance Rate (%)': '',
          },
        ];

  const sheet = XLSX.utils.json_to_sheet(rows);
  sheet['!cols'] = [
    { wch: 15 },
    { wch: 11 },
    { wch: 11 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 19 },
  ];
  return sheet;
}

/**
 * Export Attendance Analytics Report to an Excel (.xlsx) workbook with 5 sheets:
 * Summary, By Trainee, By Program, By Session, Daily Trend
 */
export function exportAttendanceToExcel(
  report: AttendanceReport,
  options?: AttendanceExcelOptions
): void {
  const workbook = XLSX.utils.book_new();
  const unrecorded = resolveUnrecorded(report);
  const dateFrom = options?.dateFrom || report.filters?.startDate || 'N/A';
  const dateTo = options?.dateTo || report.filters?.endDate || 'N/A';
  const programLabel =
    options?.programName ||
    (report.byProgram.length === 1 ? report.byProgram[0].programName : 'All Programs');

  const summaryRows = [
    { 'Metric': 'Report Title', 'Value': options?.title || 'Attendance Report' },
    { 'Metric': 'Program', 'Value': programLabel },
    { 'Metric': 'Date Range', 'Value': `${dateFrom} to ${dateTo}` },
    { 'Metric': 'Generated On', 'Value': new Date().toLocaleString() },
    { 'Metric': '---', 'Value': '---' },
    { 'Metric': 'Total Sessions', 'Value': report.summary.totalSessions },
    { 'Metric': 'Active Sessions', 'Value': report.summary.activeSessions },
    { 'Metric': 'Excluded Sessions', 'Value': report.summary.excludedSessions },
    { 'Metric': 'Expected Records', 'Value': report.summary.totalExpectedRecords },
    { 'Metric': 'Recorded Records', 'Value': report.summary.totalRecordedRecords },
    { 'Metric': 'Present', 'Value': report.summary.present },
    { 'Metric': 'Late', 'Value': report.summary.late },
    { 'Metric': 'Excused', 'Value': report.summary.excused },
    { 'Metric': 'Absent', 'Value': report.summary.absent },
    { 'Metric': 'Unrecorded', 'Value': unrecorded },
    { 'Metric': 'Attendance Rate (%)', 'Value': `${report.summary.attendanceRate.toFixed(1)}%` },
    { 'Metric': 'Record Coverage (%)', 'Value': `${report.summary.recordCoverageRate.toFixed(1)}%` },
  ];

  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  summarySheet['!cols'] = [{ wch: 24 }, { wch: 34 }];
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary');
  XLSX.utils.book_append_sheet(workbook, buildAttendanceTraineeSheet(report), 'By Trainee');
  XLSX.utils.book_append_sheet(workbook, buildAttendanceProgramSheet(report), 'By Program');
  XLSX.utils.book_append_sheet(workbook, buildAttendanceSessionSheet(report), 'By Session');
  XLSX.utils.book_append_sheet(workbook, buildAttendanceTrendSheet(report), 'Daily Trend');

  const filename = options?.customFilename || `BMDC_Attendance_${getFormattedDateString()}`;
  XLSX.writeFile(workbook, `${filename}.xlsx`);
}

/**
 * Export Reports & Analytics data to an Excel (.xlsx) file with multiple sheets
 */
export function exportReportsToExcel(
  reportData: {
    reportTitle?: string;
    dateFrom?: string;
    dateTo?: string;
    summaryStats: {
      totalLendings: number;
      itemsReturned: number;
      activeLoans: number;
      newTrainees: number;
    };
    activityData: Array<{ date: string; borrowed: number; returned: number }>;
    categoryData: Array<{ name: string; value: number }>;
    programData: Array<{ program: string; trainees: number }>;
    attendanceReport?: AttendanceReport | null;
  },
  customFilename?: string
) {
  const workbook = XLSX.utils.book_new();

  // Sheet 1: Summary Statistics
  const summaryRows: Array<{ Metric: string; Value: string | number }> = [
    { 'Metric': 'Report Title', 'Value': reportData.reportTitle || 'Reports & Analytics' },
    { 'Metric': 'Date Range', 'Value': `${reportData.dateFrom || 'N/A'} to ${reportData.dateTo || 'N/A'}` },
    { 'Metric': 'Generated On', 'Value': new Date().toLocaleString() },
    { 'Metric': '---', 'Value': '---' },
    { 'Metric': 'Total Lendings', 'Value': reportData.summaryStats.totalLendings },
    { 'Metric': 'Items Returned', 'Value': reportData.summaryStats.itemsReturned },
    { 'Metric': 'Active Loans', 'Value': reportData.summaryStats.activeLoans },
    { 'Metric': 'New Trainees', 'Value': reportData.summaryStats.newTrainees },
  ];

  if (reportData.attendanceReport) {
    const att = reportData.attendanceReport;
    summaryRows.push(
      { 'Metric': '---', 'Value': '---' },
      { 'Metric': 'Attendance Rate (%)', 'Value': `${att.summary.attendanceRate.toFixed(1)}%` },
      { 'Metric': 'Active Sessions', 'Value': att.summary.activeSessions },
      { 'Metric': 'Attendance Present', 'Value': att.summary.present },
      { 'Metric': 'Attendance Late', 'Value': att.summary.late },
      { 'Metric': 'Attendance Excused', 'Value': att.summary.excused },
      { 'Metric': 'Attendance Absent', 'Value': att.summary.absent },
      { 'Metric': 'Attendance Unrecorded', 'Value': resolveUnrecorded(att) }
    );
  }

  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  summarySheet['!cols'] = [{ wch: 24 }, { wch: 30 }];
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary');

  // Sheet 2: Activity Trend
  if (reportData.activityData && reportData.activityData.length > 0) {
    const activitySheet = XLSX.utils.json_to_sheet(
      reportData.activityData.map((a) => ({
        'Date': a.date,
        'Borrowed': a.borrowed,
        'Returned': a.returned,
      }))
    );
    activitySheet['!cols'] = [{ wch: 15 }, { wch: 12 }, { wch: 12 }];
    XLSX.utils.book_append_sheet(workbook, activitySheet, 'Lending Activity');
  }

  // Sheet 3: Category Distribution
  if (reportData.categoryData && reportData.categoryData.length > 0) {
    const total = reportData.categoryData.reduce((sum, item) => sum + item.value, 0);
    const categorySheet = XLSX.utils.json_to_sheet(
      reportData.categoryData.map((c) => ({
        'Category': c.name,
        'Count': c.value,
        'Percentage': total > 0 ? `${((c.value / total) * 100).toFixed(1)}%` : '0%',
      }))
    );
    categorySheet['!cols'] = [{ wch: 20 }, { wch: 12 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(workbook, categorySheet, 'Categories');
  }

  // Sheet 4: Trainees by Program
  if (reportData.programData && reportData.programData.length > 0) {
    const programSheet = XLSX.utils.json_to_sheet(
      reportData.programData.map((p) => ({
        'Program': p.program,
        'Trainees Enrolled': p.trainees,
      }))
    );
    programSheet['!cols'] = [{ wch: 30 }, { wch: 18 }];
    XLSX.utils.book_append_sheet(workbook, programSheet, 'Trainees by Program');
  }

  // Optional Attendance Sheets (for All Activity exports)
  if (reportData.attendanceReport) {
    XLSX.utils.book_append_sheet(
      workbook,
      buildAttendanceTraineeSheet(reportData.attendanceReport),
      'Attendance by Trainee'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      buildAttendanceProgramSheet(reportData.attendanceReport),
      'Attendance by Program'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      buildAttendanceSessionSheet(reportData.attendanceReport),
      'Attendance by Session'
    );
    if (reportData.attendanceReport.trend.length > 0) {
      XLSX.utils.book_append_sheet(
        workbook,
        buildAttendanceTrendSheet(reportData.attendanceReport),
        'Attendance Daily Trend'
      );
    }
  }

  const filename = customFilename || `BMDC_Reports_${getFormattedDateString()}`;
  XLSX.writeFile(workbook, `${filename}.xlsx`);
}

export type ProgramEnrollmentExportProgram = Pick<
  Program,
  'name' | 'duration' | 'type_of_funding' | 'startDate' | 'endDate' | 'status'
> & {
  instructor?: string;
  level?: string;
  enrollment_limit?: number | null;
  max_trainees?: number;
};

export interface FormattedEnrollmentRosterRow {
  index: number;
  fullName: string;
  gender: string;
  contactNumber: string;
  email: string;
  address: string;
  enrollmentDate: string;
  status: string;
}

function formatRosterDate(value?: string | null): string {
  if (!value) return 'N/A';
  const parsed = new Date(value.includes('T') ? value : `${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatProgramEnrollmentRows(
  enrollments: Enrollment[]
): FormattedEnrollmentRosterRow[] {
  return enrollments.map((enrollment, idx) => {
    const trainee = enrollment.trainee;
    const fullName = trainee
      ? [trainee.first_name, trainee.middle_name, trainee.last_name]
          .filter((part): part is string => Boolean(part && part.trim()))
          .join(' ')
          .trim() || 'Unknown Trainee'
      : 'Unknown Trainee';

    const address = trainee
      ? [trainee.street, trainee.barangay, trainee.municipality, trainee.province]
          .filter((part): part is string => Boolean(part && part.trim()))
          .join(', ') || 'N/A'
      : 'N/A';

    return {
      index: idx + 1,
      fullName,
      gender: trainee?.sex?.trim() || 'N/A',
      contactNumber: trainee?.phone?.trim() || 'N/A',
      email: trainee?.email?.trim() || 'N/A',
      address,
      enrollmentDate: formatRosterDate(enrollment.enrollment_date),
      status: enrollment.status || 'enrolled',
    };
  });
}

function buildProgramSummaryEntries(
  program: ProgramEnrollmentExportProgram,
  enrolledCount: number
): Array<[string, string]> {
  const capacity = program.enrollment_limit ?? program.max_trainees;
  const capacityText = capacity ? `${enrolledCount} / ${capacity}` : `${enrolledCount}`;
  return [
    ['Program Name', program.name || 'N/A'],
    ['Instructor', program.instructor?.trim() || 'TBA'],
    ['Duration', program.duration || 'N/A'],
    ['Level', program.level?.trim() || 'All Levels'],
    ['Type of Funding', program.type_of_funding || 'N/A'],
    ['Start Date', formatRosterDate(program.startDate)],
    ['End Date', formatRosterDate(program.endDate)],
    ['Enrolled Trainees', capacityText],
    ['Generated On', new Date().toLocaleString()],
  ];
}

function sanitizeExportSlug(value: string): string {
  return value
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

/**
 * Export a program's Enrolled Trainees roster + Program Summary to Excel (.xlsx)
 */
export function exportProgramEnrollmentsToExcel(
  program: ProgramEnrollmentExportProgram,
  enrollments: Enrollment[],
  customFilename?: string
): void {
  if (!enrollments || enrollments.length === 0) {
    throw new Error('No enrolled trainees to export.');
  }

  const workbook = XLSX.utils.book_new();

  const summarySheet = XLSX.utils.json_to_sheet(
    buildProgramSummaryEntries(program, enrollments.length).map(([field, value]) => ({
      Field: field,
      Value: value,
    }))
  );
  summarySheet['!cols'] = [{ wch: 22 }, { wch: 42 }];
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Program Summary');

  const rosterRows = formatProgramEnrollmentRows(enrollments).map((row) => ({
    '#': row.index,
    'Full Name': row.fullName,
    'Gender': row.gender,
    'Contact Number': row.contactNumber,
    'Email Address': row.email,
    'Address': row.address,
    'Enrollment Date': row.enrollmentDate,
    'Status': row.status,
  }));

  const rosterSheet = XLSX.utils.json_to_sheet(rosterRows);
  rosterSheet['!cols'] = [
    { wch: 5 },
    { wch: 28 },
    { wch: 10 },
    { wch: 18 },
    { wch: 28 },
    { wch: 36 },
    { wch: 16 },
    { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(workbook, rosterSheet, 'Enrolled Trainees');

  const programSlug = sanitizeExportSlug(program.name || 'Program');
  const filename =
    customFilename || `${programSlug}_Enrolled_Trainees_${getFormattedDateString()}`;
  XLSX.writeFile(workbook, `${filename}.xlsx`);
}

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Export a program's Enrolled Trainees roster + Program Summary to UTF-8 CSV
 */
export function exportProgramEnrollmentsToCSV(
  program: ProgramEnrollmentExportProgram,
  enrollments: Enrollment[],
  customFilename?: string
): void {
  if (!enrollments || enrollments.length === 0) {
    throw new Error('No enrolled trainees to export.');
  }

  const summaryLines = buildProgramSummaryEntries(program, enrollments.length).map(
    ([field, value]) => `${escapeCsvCell(field)},${escapeCsvCell(value)}`
  );

  const headers = [
    '#',
    'Full Name',
    'Gender',
    'Contact Number',
    'Email Address',
    'Address',
    'Enrollment Date',
    'Status',
  ];

  const dataLines = formatProgramEnrollmentRows(enrollments).map((row) =>
    [
      row.index,
      row.fullName,
      row.gender,
      row.contactNumber,
      row.email,
      row.address,
      row.enrollmentDate,
      row.status,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const csvContent = `\uFEFF${[...summaryLines, '', headers.map(escapeCsvCell).join(','), ...dataLines].join('\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const programSlug = sanitizeExportSlug(program.name || 'Program');
  const filename =
    customFilename || `${programSlug}_Enrolled_Trainees_${getFormattedDateString()}`;

  const link = document.createElement('a');
  link.href = url;
  link.download = `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
