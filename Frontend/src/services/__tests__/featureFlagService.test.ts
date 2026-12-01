import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  FeatureKeys,
  clearFeatureFlagCache,
  getFeatureFlags,
  upsertFeatureFlag,
  type FeatureFlag,
} from '../featureFlagService';

const mockGet = vi.fn();
const mockPost = vi.fn();
const mockPatch = vi.fn();

vi.mock('../api', () => ({
  default: {
    get: (...args: any[]) => mockGet(...args),
    post: (...args: any[]) => mockPost(...args),
    patch: (...args: any[]) => mockPatch(...args),
  },
}));

const SAMPLE_FLAG: FeatureFlag = {
  id: 'flag-1',
  tenant_id: 'tenant-1',
  feature_key: FeatureKeys.CV_FACE_VERIFICATION,
  enabled: true,
  configuration: { match_threshold: 0.5 },
  created_at: '2026-11-28T00:00:00Z',
  updated_at: '2026-11-28T00:00:00Z',
};

describe('featureFlagService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearFeatureFlagCache();
  });

  it('calls /admin/feature-flags (without duplicate /api prefix) and unwraps ApiResponse.data', async () => {
    mockGet.mockResolvedValueOnce({ success: true, data: [SAMPLE_FLAG] });

    const flags = await getFeatureFlags('tenant-1', { skipCache: true });

    expect(mockGet).toHaveBeenCalledWith(
      '/admin/feature-flags',
      { tenant_id: 'tenant-1' },
      { headers: { 'X-Skip-Cache': '1' } }
    );
    expect(flags).toEqual([SAMPLE_FLAG]);
  });

  it('uses PATCH when existingId is provided', async () => {
    mockPatch.mockResolvedValueOnce({
      success: true,
      data: { ...SAMPLE_FLAG, enabled: false },
    });

    const updated = await upsertFeatureFlag({
      existingId: 'flag-1',
      featureKey: FeatureKeys.CV_FACE_VERIFICATION,
      enabled: false,
      tenantId: 'tenant-1',
    });

    expect(mockPatch).toHaveBeenCalledWith('/admin/feature-flags/flag-1', {
      enabled: false,
    });
    expect(updated.enabled).toBe(false);
  });

  it('recovers from 409 conflict on POST by fetching fresh ID and issuing PATCH', async () => {
    mockPost.mockRejectedValueOnce({ status: 409, message: 'Already exists' });
    mockGet.mockResolvedValueOnce({
      success: true,
      data: [{ ...SAMPLE_FLAG, enabled: false }],
    });
    mockPatch.mockResolvedValueOnce({
      success: true,
      data: { ...SAMPLE_FLAG, enabled: true },
    });

    const saved = await upsertFeatureFlag({
      existingId: null,
      featureKey: FeatureKeys.CV_FACE_VERIFICATION,
      enabled: true,
      configuration: { match_threshold: 0.5 },
      tenantId: 'tenant-1',
    });

    expect(mockPost).toHaveBeenCalledWith(
      '/admin/feature-flags',
      {
        feature_key: FeatureKeys.CV_FACE_VERIFICATION,
        enabled: true,
        configuration: { match_threshold: 0.5 },
      },
      { params: { tenant_id: 'tenant-1' } }
    );
    expect(mockPatch).toHaveBeenCalledWith('/admin/feature-flags/flag-1', {
      enabled: true,
      configuration: { match_threshold: 0.5 },
    });
    expect(saved.enabled).toBe(true);
  });
});
