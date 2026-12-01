import { describe, it, expect } from 'vitest';
import { normalizeTraineeApplication } from './traineeApplication';

describe('normalizeTraineeApplication', () => {
  it('maps raw /registrations/me row with registration_status approved and enrollment program', () => {
    const result = normalizeTraineeApplication({
      id: 'app-1234-5678',
      first_name: 'Maria',
      middle_name: 'Santos',
      last_name: 'Reyes',
      email: 'maria@example.com',
      phone: '09171234567',
      sex: 'Female',
      birth_date: '2000-05-10',
      street: '123 Rizal St',
      barangay: 'Poblacion',
      municipality: 'Bongabong',
      province: 'Oriental Mindoro',
      educational_attainment: 'College Graduate',
      course: 'BSIT',
      year_graduated: '2022',
      classification: 'Youth',
      employment_status: 'Unemployed',
      registration_status: 'approved',
      registration_reviewed_at: '2026-10-01T10:00:00Z',
      created_at: '2026-09-27T11:56:25Z',
      enrollments: [
        {
          id: 'enr-1',
          program_id: 'prog-1',
          status: 'enrolled',
          enrollment_date: '2026-10-01',
          programs: {
            id: 'prog-1',
            name: 'Computer Systems Servicing NC II',
            description: 'Hardware and networking',
            start_date: '2026-10-15',
            end_date: '2026-12-15',
            status: 'active',
          },
        },
      ],
    });

    expect(result.status).toBe('approved');
    expect(result.reviewedAt).toBe('2026-10-01T10:00:00Z');
    expect(result.enrollmentStatus).toBe('enrolled');
    expect(result.enrollmentDate).toBe('2026-10-01');
    expect(result.program).toEqual({
      id: 'prog-1',
      name: 'Computer Systems Servicing NC II',
      description: 'Hardware and networking',
      start_date: '2026-10-15',
      end_date: '2026-12-15',
      status: 'active',
    });
    expect(result.applicant).toEqual({
      fullName: 'Maria Santos Reyes',
      email: 'maria@example.com',
      phone: '09171234567',
      sex: 'Female',
      birthDate: '2000-05-10',
      address: '123 Rizal St, Poblacion, Bongabong, Oriental Mindoro',
      education: 'College Graduate · BSIT · 2022',
      classification: 'Youth',
      employmentStatus: 'Unemployed',
    });
  });

  it('returns unknown (never rejected) when status is missing or unrecognized', () => {
    expect(normalizeTraineeApplication({ id: '1' }).status).toBe('unknown');
    expect(normalizeTraineeApplication({ id: '2', registration_status: 'archived' }).status).toBe('unknown');
    expect(normalizeTraineeApplication({ id: '3', status: '' }).status).toBe('unknown');
  });

  it('picks enrolled enrollment over dropped enrollment when multiple exist', () => {
    const result = normalizeTraineeApplication({
      id: 'app-2',
      registration_status: 'approved',
      created_at: '2026-09-27T00:00:00Z',
      enrollments: [
        {
          id: 'enr-dropped',
          program_id: 'prog-old',
          status: 'dropped',
          updated_at: '2026-10-10T00:00:00Z',
          programs: { id: 'prog-old', name: 'Old Program' },
        },
        {
          id: 'enr-enrolled',
          program_id: 'prog-new',
          status: 'enrolled',
          updated_at: '2026-10-05T00:00:00Z',
          programs: { id: 'prog-new', name: 'Active Program' },
        },
      ],
    });

    expect(result.enrollmentStatus).toBe('enrolled');
    expect(result.program?.id).toBe('prog-new');
    expect(result.program?.name).toBe('Active Program');
  });

  it('handles programs returned as an array', () => {
    const result = normalizeTraineeApplication({
      id: 'app-3',
      registration_status: 'pending',
      created_at: '2026-09-27T00:00:00Z',
      enrollments: [
        {
          id: 'enr-1',
          program_id: 'prog-arr',
          status: 'active',
          programs: [{ id: 'prog-arr', name: 'Array Program', description: 'Desc' }],
        },
      ],
    });

    expect(result.program).toEqual({
      id: 'prog-arr',
      name: 'Array Program',
      description: 'Desc',
      start_date: null,
      end_date: null,
      status: null,
    });
  });

  it('returns program: null when there are no enrollments or fallback program', () => {
    const result = normalizeTraineeApplication({
      id: 'app-4',
      registration_status: 'pending',
      created_at: '2026-09-27T00:00:00Z',
      enrollments: [],
    });

    expect(result.program).toBeNull();
    expect(result.enrollmentStatus).toBeNull();
  });

  it('maps rejectionReason from registration_rejection_reason', () => {
    const result = normalizeTraineeApplication({
      id: 'app-5',
      registration_status: 'rejected',
      registration_rejection_reason: 'Incomplete documents submitted',
      registration_reviewed_at: '2026-09-28T08:00:00Z',
      created_at: '2026-09-27T00:00:00Z',
    });

    expect(result.status).toBe('rejected');
    expect(result.rejectionReason).toBe('Incomplete documents submitted');
    expect(result.reviewedAt).toBe('2026-09-28T08:00:00Z');
  });
});
