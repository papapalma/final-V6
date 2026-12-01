import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AttendanceDetailModal from './AttendanceDetailModal';
import type { AttendanceRecord } from '../../services/attendanceService';

const mockResolveCvAlert = vi.fn();
const mockOptimisticallyClearCvAlert = vi.fn();
const mockMarkAttendance = vi.fn();

vi.mock('../../contexts/ReviewAlertsContext', () => ({
  useReviewAlerts: () => ({
    resolveCvAlert: (...args: any[]) => mockResolveCvAlert(...args),
    optimisticallyClearCvAlert: (...args: any[]) => mockOptimisticallyClearCvAlert(...args),
  }),
}));

vi.mock('../../services/attendanceService', () => ({
  default: {
    markAttendance: (...args: any[]) => mockMarkAttendance(...args),
  },
}));

vi.mock('./AuthenticatedImage', () => ({
  default: ({ alt }: { alt: string }) => <div data-testid={`auth-img-${alt}`}>{alt}</div>,
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

function makeRecord(withStaffReview = false): AttendanceRecord {
  return {
    id: 'att-1',
    session_id: 'sess-1',
    trainee_id: 'tr-1',
    status: 'late',
    submission_method: 'self_service',
    afternoon_time_out: '2026-11-28T05:19:00.000Z',
    afternoon_status: 'late',
    selfie_afternoon_path: '/uploads/t1/images/attendance/pm.jpg',
    cv_verification: {
      morning: null,
      afternoon: {
        status: 'needs_review',
        face_detected: true,
        face_count: 1,
        similarity_score: null,
        liveness_status: 'unverified',
        liveness_cue: 'none',
        reference_photo_available: true,
        reasons: ['Could not extract face from profile reference photo'],
        model_version: 'face-api-tiny-resnet-v1',
        inference_ms: 108,
        evaluated_at: '2026-11-28T05:19:00.000Z',
      },
      overall_status: 'needs_review',
      updated_at: '2026-11-28T05:19:00.000Z',
      ...(withStaffReview
        ? {
            staff_review: {
              reviewed_by: 'admin-1',
              reviewed_at: '2026-11-28T06:00:00.000Z',
              action: 'confirmed' as const,
            },
          }
        : {}),
    },
    trainee: {
      id: 'tr-1',
      first_name: 'Julianne',
      last_name: 'Magcuha',
      middle_name: '',
      email: 'julianne@example.com',
    },
  } as AttendanceRecord;
}

describe('AttendanceDetailModal CV review resolution', () => {
  beforeEach(() => {
    mockResolveCvAlert.mockReset();
    mockOptimisticallyClearCvAlert.mockReset();
    mockMarkAttendance.mockReset();
  });

  it('shows Confirm / Mark Reviewed button for unreviewed CV alerts and resolves on click', async () => {
    mockResolveCvAlert.mockResolvedValue(true);
    const onStatusUpdated = vi.fn();

    render(
      <AttendanceDetailModal
        record={makeRecord(false)}
        trainee={null}
        sessionId="sess-1"
        canOverride
        isOpen
        onClose={vi.fn()}
        onStatusUpdated={onStatusUpdated}
      />
    );

    const confirmBtn = screen.getByRole('button', { name: /Confirm \/ Mark Reviewed/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mockResolveCvAlert).toHaveBeenCalledWith('att-1', 'confirmed');
      expect(onStatusUpdated).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText(/Reviewed by staff/i)).toBeTruthy();
  });

  it('hides Confirm button and renders Reviewed by staff badge when staff_review already exists', () => {
    render(
      <AttendanceDetailModal
        record={makeRecord(true)}
        trainee={null}
        sessionId="sess-1"
        canOverride
        isOpen
        onClose={vi.fn()}
        onStatusUpdated={vi.fn()}
      />
    );

    expect(screen.queryByRole('button', { name: /Confirm \/ Mark Reviewed/i })).toBeNull();
    expect(screen.getByText(/Reviewed by staff/i)).toBeTruthy();
  });
});
