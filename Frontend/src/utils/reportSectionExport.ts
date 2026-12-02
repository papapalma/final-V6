import { jsPDF } from 'jspdf';
import 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { getBrandInitials, getCachedBranding, getCachedLogoDataUrl } from '../contexts/BrandingContext';
import type { AttendanceReport } from '../services/reportService';
import { exportAttendanceToExcel, getFormattedDateString } from './excelExport';
import { generateAttendancePDF } from './pdfGenerator';

export type ReportSectionKey =
  | 'activity'
  | 'categories'
  | 'programs'
  | 'employment'
  | 'attendance';

export type SectionExportFormat = 'pdf' | 'excel' | 'csv';

export interface ActivityExportRow {
  date: string;
  borrowed: number;
  returned: number;
}

export interface CategoryExportRow {
  name: string;
  value: number;
}

export interface ProgramExportRow {
  id: string;
  program: string;
  trainees: number;
  enrolledCount: number;
  completedCount: number;
  completionRate: number;
  capacity: number;
  status: string;
  students: string[];
}

export interface EmploymentExportRow {
  id: string;
  name: string;
  employmentStatus: string;
  traineeStatus: string;
  programId: string | null;
  program: string;
}

interface JsPDFWithAutoTable extends jsPDF {
  autoTable: (options: Record<string, unknown>) => JsPDFWithAutoTable;
  lastAutoTable?: { finalY: number };
}

function sanitizeSlug(value: string): string {
  return (
    value
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'Report'
  );
}

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function downloadCsvFile(
  headers: string[],
  rows: Array<Array<string | number>>,
  filename: string,
  metadataRows: Array<[string, string]> = []
): void {
  const metaLines = metadataRows.map(
    ([label, value]) => `${escapeCsvCell(label)},${escapeCsvCell(value)}`
  );
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  const lines = metaLines.length > 0 ? [...metaLines, '', headerLine, ...dataLines] : [headerLine, ...dataLines];

  const csvContent = `\uFEFF${lines.join('\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function writeWorkbookFile(
  sheets: Array<{
    name: string;
    rows: Array<Record<string, string | number>>;
    colWidths?: number[];
  }>,
  filename: string
): void {
  const workbook = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const ws = XLSX.utils.json_to_sheet(sheet.rows);
    if (sheet.colWidths) {
      ws['!cols'] = sheet.colWidths.map((wch) => ({ wch }));
    }
    XLSX.utils.book_append_sheet(workbook, ws, sheet.name.slice(0, 31));
  }
  XLSX.writeFile(workbook, `${filename}.xlsx`);
}

function tryAddBrandLogo(pdf: jsPDF, x: number, y: number, width: number, height: number): boolean {
  const logoDataUrl = getCachedLogoDataUrl();
  if (!logoDataUrl) return false;
  try {
    const format =
      logoDataUrl.startsWith('data:image/jpeg') || logoDataUrl.startsWith('data:image/jpg')
        ? 'JPEG'
        : 'PNG';
    pdf.addImage(logoDataUrl, format, x, y, width, height);
    return true;
  } catch {
    return false;
  }
}

interface BrandedPdfTableOptions {
  title: string;
  subtitle?: string;
  metadata: Array<[string, string]>;
  headers: string[];
  rows: Array<Array<string | number>>;
  footerRow?: Array<string | number>;
  filename: string;
  orientation?: 'p' | 'l';
}

function generateBrandedTablePDF(options: BrandedPdfTableOptions): void {
  const orientation = options.orientation ?? 'p';
  const pdf = new jsPDF(orientation, 'mm', 'a4') as JsPDFWithAutoTable;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const branding = getCachedBranding();
  const shortBrand = getBrandInitials(branding.companyName);

  // Header band
  pdf.setFillColor(25, 118, 210);
  pdf.rect(0, 0, pageWidth, 34, 'F');
  tryAddBrandLogo(pdf, 10, 5, 22, 22);

  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(15);
  pdf.text(shortBrand, pageWidth / 2, 11.5, { align: 'center' });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.text(branding.companyName, pageWidth / 2, 17.5, { align: 'center' });

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text(options.title, pageWidth / 2, 24, { align: 'center' });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  const generatedText = `Generated: ${new Date().toLocaleDateString('en-PH', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })}`;
  pdf.text(
    options.subtitle ? `${options.subtitle}  •  ${generatedText}` : generatedText,
    pageWidth / 2,
    30,
    { align: 'center' }
  );

  // Filter / Summary Metadata table
  let nextY = 40;
  if (options.metadata.length > 0) {
    pdf.autoTable({
      startY: nextY,
      body: options.metadata,
      theme: 'grid',
      styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [15, 23, 42] },
      columnStyles: {
        0: { fontStyle: 'bold', cellWidth: 44, fillColor: [248, 250, 252] },
      },
      margin: { left: 10, right: 10 },
    });
    nextY = (pdf.lastAutoTable?.finalY ?? 64) + 6;
  }

  // Main Data Table
  pdf.autoTable({
    startY: nextY,
    head: [options.headers],
    body: options.rows,
    ...(options.footerRow ? { foot: [options.footerRow] } : {}),
    theme: 'grid',
    headStyles: {
      fillColor: [25, 118, 210],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    bodyStyles: {
      fontSize: 8,
      textColor: [15, 23, 42],
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    margin: { left: 10, right: 10, bottom: 16 },
  });

  // Page numbers
  const totalPages = pdf.getNumberOfPages();
  for (let page = 1; page <= totalPages; page++) {
    pdf.setPage(page);
    pdf.setFontSize(8);
    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(128, 128, 128);
    pdf.text(
      `${branding.companyName}  •  ${options.title}  •  Page ${page} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 8,
      { align: 'center' }
    );
  }

  pdf.save(`${options.filename}.pdf`);
}

// ---------------------------------------------------------------------------
// 1. Borrowing Activity Trend
// ---------------------------------------------------------------------------
export function exportActivitySection(
  format: SectionExportFormat,
  data: ActivityExportRow[],
  options: {
    dateFrom: string;
    dateTo: string;
    totalLendings: number;
    itemsReturned: number;
    activeLoans: number;
  }
): void {
  if (data.length === 0) {
    throw new Error('No borrowing activity data available for the selected date range.');
  }

  const totalBorrowed = data.reduce((sum, r) => sum + (r.borrowed || 0), 0);
  const totalReturned = data.reduce((sum, r) => sum + (r.returned || 0), 0);
  const dateStamp = getFormattedDateString();
  const filename = `BMDC_Borrowing_Activity_${options.dateFrom}_to_${options.dateTo}`;
  const metadata: Array<[string, string]> = [
    ['Date Range', `${options.dateFrom} to ${options.dateTo}`],
    ['Total Borrowed', String(options.totalLendings)],
    ['Items Returned', String(options.itemsReturned)],
    ['Active Borrowings', String(options.activeLoans)],
  ];

  if (format === 'csv') {
    downloadCsvFile(
      ['Date', 'Borrowed', 'Returned'],
      [...data.map((r) => [r.date, r.borrowed, r.returned]), ['Total', totalBorrowed, totalReturned]],
      filename,
      metadata
    );
    return;
  }

  if (format === 'excel') {
    writeWorkbookFile(
      [
        {
          name: 'Summary',
          rows: metadata.map(([Metric, Value]) => ({ Metric, Value })),
          colWidths: [22, 30],
        },
        {
          name: 'Borrowing Activity',
          rows: [
            ...data.map((r) => ({ Date: r.date, Borrowed: r.borrowed, Returned: r.returned })),
            { Date: 'Total', Borrowed: totalBorrowed, Returned: totalReturned },
          ],
          colWidths: [18, 14, 14],
        },
      ],
      filename || `BMDC_Borrowing_Activity_${dateStamp}`
    );
    return;
  }

  generateBrandedTablePDF({
    title: 'Borrowing Activity Trend Report',
    subtitle: `${options.dateFrom} to ${options.dateTo}`,
    metadata,
    headers: ['Date', 'Borrowed', 'Returned'],
    rows: data.map((r) => [r.date, r.borrowed, r.returned]),
    footerRow: ['Total', totalBorrowed, totalReturned],
    filename,
  });
}

// ---------------------------------------------------------------------------
// 2. Items by Category
// ---------------------------------------------------------------------------
export function exportCategorySection(
  format: SectionExportFormat,
  data: CategoryExportRow[]
): void {
  if (data.length === 0) {
    throw new Error('No inventory category data available to export.');
  }

  const totalItems = data.reduce((sum, item) => sum + (item.value || 0), 0);
  const formatShare = (val: number) =>
    totalItems > 0 ? `${((val / totalItems) * 100).toFixed(1)}%` : '0.0%';

  const filename = `BMDC_Items_By_Category_${getFormattedDateString()}`;
  const metadata: Array<[string, string]> = [
    ['Categories', String(data.length)],
    ['Total Items', String(totalItems)],
  ];

  if (format === 'csv') {
    downloadCsvFile(
      ['Category', 'Count', 'Percentage'],
      [
        ...data.map((row) => [row.name, row.value, formatShare(row.value)]),
        ['Total', totalItems, '100.0%'],
      ],
      filename,
      metadata
    );
    return;
  }

  if (format === 'excel') {
    writeWorkbookFile(
      [
        {
          name: 'Items by Category',
          rows: [
            ...data.map((row) => ({
              Category: row.name,
              Count: row.value,
              Percentage: formatShare(row.value),
            })),
            { Category: 'Total', Count: totalItems, Percentage: '100.0%' },
          ],
          colWidths: [28, 14, 14],
        },
      ],
      filename
    );
    return;
  }

  generateBrandedTablePDF({
    title: 'Items by Category Report',
    metadata,
    headers: ['Category', 'Count', 'Share'],
    rows: data.map((row) => [row.name, row.value, formatShare(row.value)]),
    footerRow: ['Total', totalItems, '100.0%'],
    filename,
  });
}

// ---------------------------------------------------------------------------
// 3. Trainees by Program (respects active Program filter)
// ---------------------------------------------------------------------------
export function exportProgramEnrollmentSection(
  format: SectionExportFormat,
  data: ProgramExportRow[],
  options: { selectedProgramName?: string }
): void {
  if (data.length === 0) {
    throw new Error('No program enrollment data available for the active filter.');
  }

  const filterLabel = options.selectedProgramName || 'All Programs';
  const totalEnrolled = data.reduce((sum, p) => sum + (p.enrolledCount ?? p.students.length), 0);
  const totalCompleted = data.reduce((sum, p) => sum + (p.completedCount ?? 0), 0);
  const slug = options.selectedProgramName ? sanitizeSlug(options.selectedProgramName) : 'All_Programs';
  const filename = `BMDC_Trainees_By_Program_${slug}_${getFormattedDateString()}`;

  const metadata: Array<[string, string]> = [
    ['Program Filter', filterLabel],
    ['Programs Included', String(data.length)],
    ['Total Enrolled', String(totalEnrolled)],
    ['Total Completed', String(totalCompleted)],
  ];

  // Expanded roster rows (one per enrolled trainee, or placeholder row when program has 0 students)
  const rosterRows: Array<{
    index: number;
    program: string;
    status: string;
    enrolled: string;
    completed: number;
    completionRate: string;
    trainee: string;
  }> = [];

  let counter = 1;
  for (const program of data) {
    const enrolled = program.enrolledCount ?? program.students.length;
    const enrolledRatio = program.capacity ? `${enrolled}/${program.capacity}` : String(enrolled);
    const completionRate = `${program.completionRate ?? 0}%`;

    if (program.students.length > 0) {
      for (const student of program.students) {
        rosterRows.push({
          index: counter++,
          program: program.program,
          status: program.status || 'active',
          enrolled: enrolledRatio,
          completed: program.completedCount ?? 0,
          completionRate,
          trainee: student,
        });
      }
    } else {
      rosterRows.push({
        index: counter++,
        program: program.program,
        status: program.status || 'active',
        enrolled: enrolledRatio,
        completed: program.completedCount ?? 0,
        completionRate,
        trainee: 'No students enrolled',
      });
    }
  }

  if (format === 'csv') {
    downloadCsvFile(
      ['#', 'Program', 'Status', 'Enrolled / Capacity', 'Completed', 'Completion Rate', 'Trainee'],
      rosterRows.map((r) => [
        r.index,
        r.program,
        r.status,
        r.enrolled,
        r.completed,
        r.completionRate,
        r.trainee,
      ]),
      filename,
      metadata
    );
    return;
  }

  if (format === 'excel') {
    writeWorkbookFile(
      [
        {
          name: 'Program Summary',
          rows: data.map((p) => ({
            Program: p.program,
            Status: p.status || 'active',
            Enrolled: p.enrolledCount ?? p.students.length,
            Capacity: p.capacity || 0,
            Completed: p.completedCount ?? 0,
            'Completion Rate (%)': p.completionRate ?? 0,
          })),
          colWidths: [34, 14, 12, 12, 12, 20],
        },
        {
          name: 'Enrolled Trainees',
          rows: rosterRows.map((r) => ({
            '#': r.index,
            Program: r.program,
            Trainee: r.trainee,
            Status: r.status,
            'Enrolled / Capacity': r.enrolled,
            'Completion Rate': r.completionRate,
          })),
          colWidths: [6, 34, 28, 12, 18, 16],
        },
      ],
      filename
    );
    return;
  }

  generateBrandedTablePDF({
    title: options.selectedProgramName
      ? `${options.selectedProgramName} — Enrolled Trainees`
      : 'Trainees by Program Report',
    subtitle: `Filter: ${filterLabel}`,
    metadata,
    headers: ['#', 'Program', 'Trainee', 'Enrolled / Cap', 'Completed', 'Rate'],
    rows: rosterRows.map((r) => [
      r.index,
      r.program,
      r.trainee,
      r.enrolled,
      r.completed,
      r.completionRate,
    ]),
    filename,
    orientation: 'l',
  });
}

// ---------------------------------------------------------------------------
// 4. Employment Status (respects active Program + Trainee Status filters)
// ---------------------------------------------------------------------------
export function exportEmploymentStatusSection(
  format: SectionExportFormat,
  records: EmploymentExportRow[],
  options: {
    programFilterLabel: string;
    traineeStatusFilterLabel: string;
  }
): void {
  if (records.length === 0) {
    throw new Error('No employment status records match the active filters.');
  }

  const breakdownCounts = records.reduce<Record<string, number>>((acc, rec) => {
    const key = rec.employmentStatus || 'Unknown';
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});

  const breakdownSummary = Object.entries(breakdownCounts)
    .sort(([, a], [, b]) => b - a)
    .map(([status, count]) => `${status}: ${count}`)
    .join(' | ');

  const programSlug = sanitizeSlug(options.programFilterLabel);
  const statusSlug = sanitizeSlug(options.traineeStatusFilterLabel);
  const filename = `BMDC_Employment_Status_${programSlug}_${statusSlug}_${getFormattedDateString()}`;

  const metadata: Array<[string, string]> = [
    ['Program Filter', options.programFilterLabel],
    ['Trainee Status Filter', options.traineeStatusFilterLabel],
    ['Matching Trainees', String(records.length)],
    ['Breakdown', breakdownSummary],
  ];

  if (format === 'csv') {
    downloadCsvFile(
      ['#', 'Trainee', 'Employment Status', 'Trainee Status', 'Program'],
      records.map((r, idx) => [
        idx + 1,
        r.name,
        r.employmentStatus,
        r.traineeStatus,
        r.program,
      ]),
      filename,
      metadata
    );
    return;
  }

  if (format === 'excel') {
    writeWorkbookFile(
      [
        {
          name: 'Summary',
          rows: [
            { Metric: 'Program Filter', Value: options.programFilterLabel },
            { Metric: 'Trainee Status Filter', Value: options.traineeStatusFilterLabel },
            { Metric: 'Matching Trainees', Value: records.length },
            ...Object.entries(breakdownCounts).map(([status, count]) => ({
              Metric: status,
              Value: count,
            })),
          ],
          colWidths: [24, 34],
        },
        {
          name: 'Employment Status',
          rows: records.map((r, idx) => ({
            '#': idx + 1,
            Trainee: r.name,
            'Employment Status': r.employmentStatus,
            'Trainee Status': r.traineeStatus,
            Program: r.program,
          })),
          colWidths: [6, 28, 22, 16, 36],
        },
      ],
      filename
    );
    return;
  }

  generateBrandedTablePDF({
    title: 'Trainee Employment Status Report',
    subtitle: `${options.programFilterLabel} • ${options.traineeStatusFilterLabel}`,
    metadata,
    headers: ['#', 'Trainee', 'Employment Status', 'Trainee Status', 'Program'],
    rows: records.map((r, idx) => [
      idx + 1,
      r.name,
      r.employmentStatus,
      r.traineeStatus,
      r.program,
    ]),
    filename,
    orientation: 'l',
  });
}

// ---------------------------------------------------------------------------
// 5. Attendance Analytics (respects active Program + Date Range filters)
// ---------------------------------------------------------------------------
export function exportAttendanceSection(
  format: SectionExportFormat,
  report: AttendanceReport | null,
  options: {
    programName?: string;
    dateFrom: string;
    dateTo: string;
  }
): void {
  if (!report) {
    throw new Error('No attendance analytics data available to export.');
  }

  const title = options.programName
    ? `${options.programName} — Attendance Report`
    : 'Attendance Analytics Report';

  if (format === 'pdf') {
    generateAttendancePDF(report, {
      title,
      programName: options.programName,
      dateFrom: options.dateFrom,
      dateTo: options.dateTo,
    });
    return;
  }

  if (format === 'excel') {
    exportAttendanceToExcel(report, {
      title,
      programName: options.programName,
      dateFrom: options.dateFrom,
      dateTo: options.dateTo,
    });
    return;
  }

  // Client-side CSV matching active screen data 1:1
  const slug = options.programName ? sanitizeSlug(options.programName) : 'All_Programs';
  const filename = `BMDC_Attendance_${slug}_${options.dateFrom}_to_${options.dateTo}`;
  const unrecorded =
    typeof report.summary.unrecorded === 'number'
      ? report.summary.unrecorded
      : Math.max(0, report.summary.totalExpectedRecords - report.summary.totalRecordedRecords);

  const metadata: Array<[string, string]> = [
    ['Program', options.programName || 'All Programs'],
    ['Date Range', `${options.dateFrom} to ${options.dateTo}`],
    ['Attendance Rate', `${report.summary.attendanceRate.toFixed(1)}%`],
    ['Record Coverage', `${report.summary.recordCoverageRate.toFixed(1)}%`],
    ['Active Sessions', `${report.summary.activeSessions} of ${report.summary.totalSessions}`],
    [
      'Totals',
      `Present ${report.summary.present} | Late ${report.summary.late} | Excused ${report.summary.excused} | Absent ${report.summary.absent} | Unrecorded ${unrecorded}`,
    ],
  ];

  if (report.byTrainee.length > 0) {
    downloadCsvFile(
      [
        'Trainee Name',
        'Email',
        'Program',
        'Expected Sessions',
        'Present',
        'Late',
        'Excused',
        'Absent',
        'Unrecorded',
        'Attendance Rate (%)',
      ],
      report.byTrainee.map((row) => [
        row.traineeName,
        row.email || '',
        row.programName,
        row.expected,
        row.present,
        row.late,
        row.excused,
        row.absent,
        row.unrecorded,
        Number(row.attendanceRate.toFixed(1)),
      ]),
      filename,
      metadata
    );
    return;
  }

  downloadCsvFile(
    ['Date', 'Session', 'Program', 'Expected', 'Present', 'Late', 'Excused', 'Absent', 'Attendance Rate (%)'],
    report.bySession.map((row) => [
      row.sessionDate,
      row.title,
      row.programName,
      row.expected,
      row.present,
      row.late,
      row.excused,
      row.absent,
      Number(row.attendanceRate.toFixed(1)),
    ]),
    filename,
    metadata
  );
}
