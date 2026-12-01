import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  ReviewAlertsProvider,
  useReviewAlerts,
  applyIncomingReviewAlert,
  applyResolvedReviewAlert,
} from './ReviewAlertsContext';
import { EMPTY_REVIEW_ALERTS_SUMMARY } from '../services/reviewAlertService';
import type { ReviewAlertItem } from '../types/advisory';

const mockUseAuth = vi.fn();
const mockGetSummary = vi.fn();
const mockResolveCv = vi.fn();
const mockResolveOcr = vi.fn();
const mockGetStreamToken = vi.fn();
const mockToast = vi.fn();

vi.mock('./AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('../services/reviewAlertService', async () => {
  const actual = await vi.importActual<typeof import('../services/reviewAlertService')>(
    '../services/reviewAlertService'
  );
  return {
    ...actual,
    default: {
      getSummary: (...args: any[]) => mockGetSummary(...args),
      resolveCvAlert: (...args: any[]) => mockResolveCv(...args),
      resolveOcrAlert: (...args: any[]) => mockResolveOcr(...args),
      getStreamToken: (...args: any[]) => mockGetStreamToken(...args),
      getStreamUrl: (token: string) => `http://localhost:3003/api/notifications/stream?token=${token}`,
    },
  };
});

vi.mock('sonner', () => ({
  toast: (...args: any[]) => mockToast(...args),
}));

const sampleCvAlert: ReviewAlertItem = {
  id: 'cv-att-1',
  kind: 'cv',
  severity: 'flagged',
  trainee_id: 'tr-1',
  trainee_name: 'Julianne Magcuha',
  attendance_id: 'att-1',
  program_id: 'prog-1',
  program_name: 'Welding NC II',
  date: '2026-11-28',
  similarity_score: 0.22,
  title: 'CV Flagged: Julianne Magcuha',
  description: 'Welding NC II · 2026-11-28 · 22% match',
  href: '/programs/prog-1/attendance?date=2026-11-28&recordId=att-1&filter=review&tab=records',
  created_at: '2026-11-28T05:00:00.000Z',
};

const sampleOcrAlert: ReviewAlertItem = {
  id: 'ocr-file-1',
  kind: 'ocr',
  severity: 'needs_review',
  trainee_id: 'tr-1',
  trainee_name: 'Julianne Magcuha',
  file_id: 'file-1',
  requirement_def_id: 'def-1',
  requirement_type: 'birth_certificate_copy',
  requirement_name: 'Birth Certificate',
  file_name: 'birth.jpg',
  title: 'OCR Review Needed: Julianne Magcuha',
  description: 'Birth Certificate · Image appears blurry',
  href: '/admin/requirements/def-1?fileId=file-1&filter=ocr_review',
  created_at: '2026-11-28T04:00:00.000Z',
};

class MockEventSource {
  static instances: MockEventSource[] = [];
  url: string;
  listeners: Record<string, Array<(evt: MessageEvent) => void>> = {};
  closed = false;

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  addEventListener(type: string, cb: (evt: MessageEvent) => void) {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(cb);
  }

  emit(type: string, data: unknown) {
    const evt = { data: JSON.stringify(data) } as MessageEvent;
    for (const cb of this.listeners[type] ?? []) {
      cb(evt);
    }
  }

  close() {
    this.closed = true;
  }
}

function ConsumerHarness() {
  const ctx = useReviewAlerts();
  return (
    <div>
      <span data-testid="cv-total">{ctx.cvTotal}</span>
      <span data-testid="ocr-total">{ctx.ocrTotal}</span>
      <span data-testid="prog-1">{ctx.cvByProgram['prog-1'] ?? 0}</span>
      <span data-testid="def-1">{ctx.ocrByRequirementDef['def-1'] ?? 0}</span>
      <span data-testid="trainee-ocr-1">{ctx.ocrByTrainee['tr-1'] ?? 0}</span>
      <button type="button" onClick={() => void ctx.resolveCvAlert('att-1', 'confirmed')}>
        resolve-cv
      </button>
    </div>
  );
}

describe('ReviewAlertsContext reducers', () => {
  it('increments and decrements CV & OCR rollup maps cleanly without negatives', () => {
    const withCv = applyIncomingReviewAlert(EMPTY_REVIEW_ALERTS_SUMMARY, sampleCvAlert);
    expect(withCv.cv_total).toBe(1);
    expect(withCv.total_count).toBe(1);
    expect(withCv.cv_by_program['prog-1']).toBe(1);
    expect(withCv.cv_by_program_date['prog-1']['2026-11-28']).toBe(1);

    // Duplicate alert id replaces rather than double-counting
    const deduped = applyIncomingReviewAlert(withCv, sampleCvAlert);
    expect(deduped.cv_total).toBe(1);

    const withBoth = applyIncomingReviewAlert(deduped, sampleOcrAlert);
    expect(withBoth.ocr_total).toBe(1);
    expect(withBoth.total_count).toBe(2);
    expect(withBoth.ocr_by_requirement_def['def-1']).toBe(1);

    const clearedCv = applyResolvedReviewAlert(
      withBoth,
      (item) => item.kind === 'cv' && item.attendance_id === 'att-1'
    );
    expect(clearedCv.cv_total).toBe(0);
    expect(clearedCv.cv_by_program['prog-1']).toBeUndefined();
    expect(clearedCv.cv_by_program_date['prog-1']).toBeUndefined();
    expect(clearedCv.ocr_total).toBe(1);
    expect(clearedCv.total_count).toBe(1);
  });
});

describe('ReviewAlertsProvider live SSE & role gating', () => {
  const OriginalEventSource = globalThis.EventSource;

  beforeEach(() => {
    MockEventSource.instances = [];
    (globalThis as any).EventSource = MockEventSource;
    mockGetSummary.mockReset();
    mockResolveCv.mockReset();
    mockResolveOcr.mockReset();
    mockGetStreamToken.mockReset();
    mockToast.mockReset();
  });

  afterEach(() => {
    (globalThis as any).EventSource = OriginalEventSource;
  });

  it('does not fetch alerts or open SSE stream for trainees', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'tr-1', role: 'trainee' },
      isAuthenticated: true,
      isAuthReady: true,
    });

    render(
      <MemoryRouter>
        <ReviewAlertsProvider>
          <ConsumerHarness />
        </ReviewAlertsProvider>
      </MemoryRouter>
    );

    expect(screen.getByTestId('cv-total').textContent).toBe('0');
    expect(mockGetSummary).not.toHaveBeenCalled();
    expect(MockEventSource.instances).toHaveLength(0);
  });

  it('connects SSE for local_admin, bumps counts + shows toast on review_alert, and decrements on review_resolved', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'admin-1', role: 'local_admin' },
      isAuthenticated: true,
      isAuthReady: true,
    });
    mockGetSummary.mockResolvedValue(EMPTY_REVIEW_ALERTS_SUMMARY);
    mockGetStreamToken.mockResolvedValue('jwt-token-123');

    render(
      <MemoryRouter>
        <ReviewAlertsProvider>
          <ConsumerHarness />
        </ReviewAlertsProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(MockEventSource.instances).toHaveLength(1));
    const stream = MockEventSource.instances[0];
    expect(stream.url).toContain('/notifications/stream?token=jwt-token-123');

    act(() => {
      stream.emit('review_alert', sampleCvAlert);
    });

    expect(screen.getByTestId('cv-total').textContent).toBe('1');
    expect(screen.getByTestId('prog-1').textContent).toBe('1');
    expect(mockToast).toHaveBeenCalledWith(
      'CV Flagged: Julianne Magcuha',
      expect.objectContaining({
        action: expect.objectContaining({ label: 'Review Now' }),
      })
    );

    act(() => {
      stream.emit('review_resolved', {
        kind: 'cv',
        id: 'cv-att-1',
        attendanceId: 'att-1',
      });
    });

    expect(screen.getByTestId('cv-total').textContent).toBe('0');
    expect(screen.getByTestId('prog-1').textContent).toBe('0');

    act(() => {
      stream.emit('review_alert', sampleOcrAlert);
    });
    expect(screen.getByTestId('ocr-total').textContent).toBe('1');
    expect(screen.getByTestId('trainee-ocr-1').textContent).toBe('1');

    act(() => {
      stream.emit('review_resolved', {
        kind: 'ocr',
        id: 'ocr-file-1',
        fileId: 'file-1',
      });
    });
    expect(screen.getByTestId('ocr-total').textContent).toBe('0');
    expect(screen.getByTestId('trainee-ocr-1').textContent).toBe('0');
  });
});
