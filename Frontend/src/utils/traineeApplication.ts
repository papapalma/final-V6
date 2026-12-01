export type ApplicationStatus = 'pending' | 'approved' | 'completed' | 'rejected' | 'unknown';

export interface TraineeApplicationProgram {
  id: string;
  name: string;
  description?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  status?: string | null;
}

export interface TraineeApplication {
  id: string;
  status: ApplicationStatus;
  rejectionReason: string | null;
  reviewedAt: string | null;
  createdAt: string;
  program: TraineeApplicationProgram | null;
  enrollmentStatus: string | null;
  enrollmentDate: string | null;
  applicant: {
    fullName: string;
    email: string;
    phone: string;
    sex: string;
    birthDate: string;
    address: string;
    education: string;
    classification: string;
    employmentStatus: string;
  };
}

const KNOWN_STATUSES = new Set<ApplicationStatus>(['pending', 'approved', 'completed', 'rejected']);

const ENROLLMENT_PRIORITY: Record<string, number> = {
  enrolled: 3,
  active: 2,
  dropped: 1,
  failed: 1,
  completed: 0,
};

function cleanStr(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function joinNonEmpty(parts: unknown[], separator: string): string {
  return parts
    .map(cleanStr)
    .filter((part) => part.length > 0)
    .join(separator);
}

function pickTargetEnrollment(enrollments: unknown): any | undefined {
  if (!Array.isArray(enrollments) || enrollments.length === 0) return undefined;
  if (enrollments.length === 1) return enrollments[0];

  return [...enrollments].sort((a: any, b: any) => {
    const prioDiff = (ENROLLMENT_PRIORITY[b?.status] ?? -1) - (ENROLLMENT_PRIORITY[a?.status] ?? -1);
    if (prioDiff !== 0) return prioDiff;
    const timeA = new Date(a?.updated_at || a?.created_at || a?.enrollment_date || 0).getTime();
    const timeB = new Date(b?.updated_at || b?.created_at || b?.enrollment_date || 0).getTime();
    return timeB - timeA;
  })[0];
}

function normalizeStatus(rawStatus: unknown): ApplicationStatus {
  const normalized = cleanStr(rawStatus).toLowerCase() as ApplicationStatus;
  return KNOWN_STATUSES.has(normalized) ? normalized : 'unknown';
}

function extractProgram(targetEnrollment: any, fallbackProgram: any): TraineeApplicationProgram | null {
  const rawProgram = targetEnrollment?.programs ?? fallbackProgram;
  const program = Array.isArray(rawProgram) ? rawProgram[0] : rawProgram;
  if (!program || typeof program !== 'object') return null;

  return {
    id: cleanStr(program.id),
    name: cleanStr(program.name),
    description: program.description ?? null,
    start_date: program.start_date ?? null,
    end_date: program.end_date ?? null,
    status: program.status ?? null,
  };
}

/** Normalize raw `/registrations/me` trainee rows or pre-normalized rows for UI display. */
export function normalizeTraineeApplication(row: any): TraineeApplication {
  const source = row ?? {};
  const targetEnrollment = pickTargetEnrollment(source.enrollments);
  const program = extractProgram(targetEnrollment, source.program);

  return {
    id: cleanStr(source.id),
    status: normalizeStatus(source.registration_status ?? source.status),
    rejectionReason: source.registration_rejection_reason ?? source.rejection_reason ?? null,
    reviewedAt: source.registration_reviewed_at ?? source.reviewed_at ?? null,
    createdAt: cleanStr(source.created_at),
    program,
    enrollmentStatus: targetEnrollment?.status ? cleanStr(targetEnrollment.status) : null,
    enrollmentDate: targetEnrollment?.enrollment_date ?? null,
    applicant: {
      fullName: joinNonEmpty([source.first_name, source.middle_name, source.last_name], ' '),
      email: cleanStr(source.email),
      phone: cleanStr(source.phone),
      sex: cleanStr(source.sex),
      birthDate: cleanStr(source.birth_date),
      address: joinNonEmpty([source.street, source.barangay, source.municipality, source.province], ', '),
      education: joinNonEmpty([source.educational_attainment, source.course, source.year_graduated], ' · '),
      classification: cleanStr(source.classification),
      employmentStatus: cleanStr(source.employment_status),
    },
  };
}
