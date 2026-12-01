import api, { API_BASE_URL } from './api';
import { getEncryptedToken } from '../utils/encryption';
import type {
  AdvisoryStaffReview,
  ReviewAlertsSummary,
} from '../types/advisory';

export const EMPTY_REVIEW_ALERTS_SUMMARY: ReviewAlertsSummary = {
  total_count: 0,
  cv_total: 0,
  ocr_total: 0,
  cv_by_program: {},
  cv_by_program_date: {},
  ocr_by_requirement_def: {},
  ocr_by_requirement_type: {},
  items: [],
  generated_at: '',
};

export interface ResolveAlertResponse {
  resolved: boolean;
  staff_review: AdvisoryStaffReview | null;
}

class ReviewAlertService {
  async getSummary(): Promise<ReviewAlertsSummary> {
    const response = await api.get<ReviewAlertsSummary>(
      '/review-alerts',
      undefined,
      { headers: { 'X-Skip-Cache': '1' } }
    );
    return response.data ?? EMPTY_REVIEW_ALERTS_SUMMARY;
  }

  async resolveCvAlert(
    attendanceId: string,
    action: 'override' | 'confirmed' = 'confirmed',
    notes?: string
  ): Promise<ResolveAlertResponse> {
    const response = await api.post<ResolveAlertResponse>('/review-alerts/resolve', {
      kind: 'cv',
      attendance_id: attendanceId,
      action,
      ...(notes ? { notes } : {}),
    });
    return response.data;
  }

  async resolveOcrAlert(
    fileId: string,
    action: 'confirmed' | 'verified' | 'rejected' | 'waived' = 'confirmed',
    notes?: string
  ): Promise<ResolveAlertResponse> {
    const response = await api.post<ResolveAlertResponse>('/review-alerts/resolve', {
      kind: 'ocr',
      file_id: fileId,
      action,
      ...(notes ? { notes } : {}),
    });
    return response.data;
  }

  async getStreamToken(): Promise<string | null> {
    return getEncryptedToken('bmdc-auth-token');
  }

  getStreamUrl(token: string): string {
    return `${API_BASE_URL}/notifications/stream?token=${encodeURIComponent(token)}`;
  }
}

export default new ReviewAlertService();
