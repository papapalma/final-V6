/**
 * Feature Flag Service
 *
 * Provides frontend access to tenant-scoped feature flags managed via
 * `/api/admin/feature-flags` (axios `api` client already prefixes `/api`).
 * Supports cached reads plus live create-or-PATCH updates with 409 recovery.
 */

import api from './api';
import { logger } from '../utils/logger';

export const FeatureKeys = {
  INVENTORY_MANAGEMENT: 'inventory_management',
  CERTIFICATE_GENERATION: 'certificate_generation',
  QR_CODE_ATTENDANCE: 'qr_code_attendance',
  MOBILE_APP_ACCESS: 'mobile_app_access',
  WHATSAPP_NOTIFICATIONS: 'whatsapp_notifications',
  EMAIL_NOTIFICATIONS: 'email_notifications',
  SOCIAL_PROGRAM_SHARING: 'social_program_sharing',
  CV_FACE_VERIFICATION: 'cv_face_verification',
  OCR_DOCUMENT_SCREENING: 'ocr_document_screening',
} as const;

export type FeatureKey = typeof FeatureKeys[keyof typeof FeatureKeys];

export interface FeatureFlag {
  id: string;
  tenant_id: string;
  feature_key: string;
  enabled: boolean;
  description?: string | null;
  configuration?: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface UpsertFeatureFlagParams {
  existingId?: string | null;
  featureKey: string;
  enabled: boolean;
  configuration?: Record<string, unknown> | null;
  tenantId?: string;
}

// Local cache for feature flags (5-minute TTL)
const CACHE_TTL_MS = 5 * 60 * 1000;

interface CacheEntry {
  enabled: boolean;
  expiresAt: number;
}

const featureFlagCache = new Map<string, CacheEntry>();

function getCacheKey(tenantId: string, featureKey: string): string {
  return `${tenantId}:${featureKey}`;
}

function isCacheValid(entry: CacheEntry | undefined): boolean {
  if (!entry) return false;
  return Date.now() < entry.expiresAt;
}

function setCacheEntry(tenantId: string, featureKey: string, enabled: boolean): void {
  const key = getCacheKey(tenantId, featureKey);
  featureFlagCache.set(key, {
    enabled,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

function unwrapFlags(response: unknown): FeatureFlag[] {
  const body = response as any;
  if (Array.isArray(body)) return body;
  if (Array.isArray(body?.data)) return body.data;
  return [];
}

function unwrapFlag(response: unknown): FeatureFlag | null {
  const body = response as any;
  if (body && typeof body === 'object' && typeof body.id === 'string') {
    return body as FeatureFlag;
  }
  if (body?.data && typeof body.data === 'object' && typeof body.data.id === 'string') {
    return body.data as FeatureFlag;
  }
  return null;
}

/**
 * Check if a feature is enabled for a given tenant.
 * Results are cached locally for 5 minutes to reduce API calls.
 */
export async function isFeatureEnabled(
  tenantId: string,
  featureKey: string
): Promise<boolean> {
  try {
    const cacheKey = getCacheKey(tenantId, featureKey);
    const cached = featureFlagCache.get(cacheKey);

    if (isCacheValid(cached)) {
      return cached!.enabled;
    }

    const flags = await getFeatureFlags(tenantId);
    const flag = flags.find((f) => f.feature_key === featureKey);
    const enabled = flag?.enabled ?? false;

    setCacheEntry(tenantId, featureKey, enabled);
    return enabled;
  } catch (error) {
    logger.warn(`Failed to check feature flag ${featureKey} for tenant ${tenantId}`, {
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

/**
 * Get all feature flags for a tenant.
 */
export async function getFeatureFlags(
  tenantId?: string,
  options?: { skipCache?: boolean }
): Promise<FeatureFlag[]> {
  const params = tenantId ? { tenant_id: tenantId } : undefined;
  const config = options?.skipCache ? { headers: { 'X-Skip-Cache': '1' } } : undefined;

  const response = await api.get<FeatureFlag[]>('/admin/feature-flags', params, config);
  const flags = unwrapFlags(response);

  for (const flag of flags) {
    if (flag.tenant_id && flag.feature_key) {
      setCacheEntry(flag.tenant_id, flag.feature_key, flag.enabled);
    }
  }

  return flags;
}

/**
 * Create or update a tenant feature flag live via PATCH (existing) or POST (new),
 * with automatic 409 conflict recovery if the row already exists in the DB.
 */
export async function upsertFeatureFlag(
  params: UpsertFeatureFlagParams
): Promise<FeatureFlag> {
  const { existingId, featureKey, enabled, configuration, tenantId } = params;

  const updateExisting = async (id: string): Promise<FeatureFlag> => {
    const payload: Record<string, unknown> = { enabled };
    if (configuration !== undefined) {
      payload.configuration = configuration;
    }
    const res = await api.patch<FeatureFlag>(`/admin/feature-flags/${id}`, payload);
    const updated = unwrapFlag(res);
    if (!updated) {
      throw new Error('Unexpected empty response when updating feature flag');
    }
    if (updated.tenant_id) {
      setCacheEntry(updated.tenant_id, updated.feature_key, updated.enabled);
    }
    return updated;
  };

  if (existingId) {
    return updateExisting(existingId);
  }

  try {
    const res = await api.post<FeatureFlag>(
      '/admin/feature-flags',
      {
        feature_key: featureKey,
        enabled,
        ...(configuration !== undefined ? { configuration } : {}),
      },
      tenantId ? { params: { tenant_id: tenantId } } : undefined
    );
    const created = unwrapFlag(res);
    if (!created) {
      throw new Error('Unexpected empty response when creating feature flag');
    }
    if (created.tenant_id) {
      setCacheEntry(created.tenant_id, created.feature_key, created.enabled);
    }
    return created;
  } catch (err: any) {
    const status = err?.status ?? err?.response?.status;
    if (status === 409) {
      // Flag already exists in DB (created concurrently or seeded via SQL) — fetch ID and PATCH
      const fresh = await getFeatureFlags(tenantId, { skipCache: true });
      const match = fresh.find((f) => f.feature_key === featureKey);
      if (match?.id) {
        return updateExisting(match.id);
      }
    }
    throw err;
  }
}

/**
 * Clear the local feature flag cache.
 * Useful after toggling flags in the admin panel.
 */
export function clearFeatureFlagCache(tenantId?: string): void {
  if (!tenantId) {
    featureFlagCache.clear();
  } else {
    for (const key of featureFlagCache.keys()) {
      if (key.startsWith(`${tenantId}:`)) {
        featureFlagCache.delete(key);
      }
    }
  }
}

export default {
  FeatureKeys,
  isFeatureEnabled,
  getFeatureFlags,
  upsertFeatureFlag,
  clearFeatureFlagCache,
};
