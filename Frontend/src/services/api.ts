import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse, AxiosError } from 'axios';
import { logger } from '../utils/logger';
import { clearEncryptionKey, getEncryptedToken, setEncryptedToken } from '../utils/encryption';
import {
  AUTH_REFRESH_TOKEN_KEY,
  AUTH_TOKEN_KEY,
  clearAllAuthStorage,
  getAuthItem,
  getStoredUser,
  getStoredUserRaw,
  setStoredUser,
} from '../utils/authStorage';

// ---------------------------------------------------------------------------
// Secure Short-Lived In-Memory GET Cache & In-Flight Request Deduplication
// ---------------------------------------------------------------------------
const DEFAULT_GET_CACHE_TTL_MS = 15_000;
const MAX_GET_CACHE_ENTRIES = 100;
const NON_CACHEABLE_PREFIXES = ['/auth/', '/messages', '/notifications', '/csrf'];

interface CachedGetEntry {
  data: any;
  expiresAt: number;
}

const getResponseCache = new Map<string, CachedGetEntry>();
const inFlightGetRequests = new Map<string, Promise<any>>();

function clearGetCacheStore(): void {
  getResponseCache.clear();
  inFlightGetRequests.clear();
}

function isNonCacheableUrl(url: string): boolean {
  const normalized = url.startsWith('/') ? url : `/${url}`;
  return NON_CACHEABLE_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

function hashString(input: string): string {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = ((h << 5) - h) + input.charCodeAt(i);
    h |= 0;
  }
  return Math.abs(h).toString(16);
}

function getSessionCacheScope(): string {
  try {
    const encryptedToken = getAuthItem(AUTH_TOKEN_KEY);
    const savedUser = getStoredUserRaw() || '';
    if (!encryptedToken && !savedUser) return 'anon';
    return hashString(`${encryptedToken || ''}|${savedUser}`);
  } catch {
    return 'anon';
  }
}

// Single-flight refresh lock so concurrent 401 responses share one rotating refresh request
let refreshInFlight: Promise<string | null> | null = null;

function isDefinitiveAuthRejection(err: unknown): boolean {
  const status = (err as AxiosError | undefined)?.response?.status;
  return status === 401 || status === 403;
}

function handleConfirmedSessionExpiry(): void {
  clearGetCacheStore();
  clearAllAuthStorage();
  void clearEncryptionKey();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bmdc:auth-expired'));
    if (window.location.pathname !== '/') {
      window.location.href = '/';
    }
  }
}

async function performSingleFlightRefresh(): Promise<string> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const refreshToken = await getEncryptedToken(AUTH_REFRESH_TOKEN_KEY);
      if (!refreshToken) {
        const missingErr = new Error('No refresh token available') as Error & {
          response?: { status: number };
        };
        missingErr.response = { status: 401 };
        throw missingErr;
      }

      const response = await apiClient.post<{
        data?: {
          token?: string;
          refreshToken?: string;
          user?: {
            id?: string;
            email?: string;
            username?: string;
            role?: string;
            tenantId?: string;
            tenantName?: string;
            preferred_language?: 'en' | 'fil';
          };
        };
      }>(
        '/auth/refresh',
        { refreshToken },
        { _retry: true } as AxiosRequestConfig & { _retry?: boolean }
      );

      const newToken = response.data?.data?.token;
      if (!newToken) {
        const invalidErr = new Error('Refresh response missing token') as Error & {
          response?: { status: number };
        };
        invalidErr.response = { status: 401 };
        throw invalidErr;
      }

      await setEncryptedToken(AUTH_TOKEN_KEY, newToken);
      if (response.data?.data?.refreshToken) {
        await setEncryptedToken(AUTH_REFRESH_TOKEN_KEY, response.data.data.refreshToken);
      }

      const refreshedUser = response.data?.data?.user;
      if (refreshedUser) {
        const existingUser = getStoredUser<Record<string, unknown>>() || {};
        setStoredUser({
          ...existingUser,
          id: refreshedUser.id ?? existingUser.id,
          name: refreshedUser.username ?? existingUser.name,
          email: refreshedUser.email ?? existingUser.email,
          role: refreshedUser.role ?? existingUser.role,
          ...(refreshedUser.tenantId ? { tenantId: refreshedUser.tenantId } : {}),
          ...(refreshedUser.tenantName ? { tenantName: refreshedUser.tenantName } : {}),
          ...(refreshedUser.preferred_language
            ? { preferredLanguage: refreshedUser.preferred_language }
            : {}),
        });
      }

      clearGetCacheStore();
      return newToken;
    })().catch((refreshError) => {
      // Only wipe stored session on definitive 401/403 rejection (never on offline / 5xx).
      if (isDefinitiveAuthRejection(refreshError)) {
        handleConfirmedSessionExpiry();
      }
      throw refreshError;
    }).finally(() => {
      refreshInFlight = null;
    });
  }

  const token = await refreshInFlight;
  if (!token) {
    throw new Error('Token refresh returned empty token');
  }
  return token;
}

function stableSerializeParams(params: unknown): string {
  if (!params || typeof params !== 'object') return '';
  const entries = Object.entries(params as Record<string, unknown>)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify(entries);
}

function cloneCachedValue<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      // Fallback below
    }
  }
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return value;
  }
}

function setCacheEntry(key: string, data: any): void {
  if (getResponseCache.size >= MAX_GET_CACHE_ENTRIES) {
    const oldestKey = getResponseCache.keys().next().value;
    if (oldestKey !== undefined) {
      getResponseCache.delete(oldestKey);
    }
  }
  getResponseCache.set(key, {
    data: cloneCachedValue(data),
    expiresAt: Date.now() + DEFAULT_GET_CACHE_TTL_MS,
  });
}

/**
 * API Configuration
 * Central configuration for all API calls in the application
 */

// API Base URL - Change this to your backend URL
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || (
  typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? 'http://localhost:3003/api'  // In development (localhost), explicitly target backend port 3004
    : `${window.location.protocol}//${window.location.host}/api`  // In production, use same origin
);

// Log the API URL for debugging (visible in browser console)
if (typeof window !== 'undefined') {
  console.log('[API Config] API_BASE_URL:', API_BASE_URL);
  console.log('[API Config] VITE_API_BASE_URL:', import.meta.env.VITE_API_BASE_URL);
}

/**
 * Create Axios Instance
 */
const apiClient: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000, // 30 seconds
  headers: {
    'Accept': 'application/json',
  },
  // withCredentials disabled — tokens are sent via Authorization header, not cookies
});

/**
 * Request Interceptor
 * Log requests in development and handle auth token with device fingerprint validation
 */
apiClient.interceptors.request.use(
  async (config) => {
    // Get encrypted token from sessionStorage (cached by ciphertext in memory)
    const token = await getEncryptedToken('bmdc-auth-token');
    
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
      if (import.meta.env.DEV) {
        logger.debug(`[API Request] Adding Authorization header`);
      }
    }

    // For FormData, remove Content-Type header to let the browser set it with the boundary
    if (config.data instanceof FormData) {
      delete config.headers['Content-Type'];
    }

    // Log request in development
    if (import.meta.env.DEV) {
      logger.debug(`[API Request] ${config.method?.toUpperCase()} ${config.url}`, {
        params: config.params,
        hasAuth: !!token,
      });
    }

    return config;
  },
  (error) => {
    logger.error('[API Request Error]', { error });
    return Promise.reject(error);
  }
);

/**
 * Response Interceptor
 * Handle responses and errors globally
 */
apiClient.interceptors.response.use(
  (response: AxiosResponse) => {
    // Invalidate GET cache on any mutating request (covers direct apiClient callers too)
    const method = response.config.method?.toLowerCase();
    if (method && method !== 'get' && method !== 'head' && method !== 'options') {
      clearGetCacheStore();
    }

    // Log response in development
    if (import.meta.env.DEV) {
      logger.debug(`[API Response] ${response.config.url}`);
    }

    return response;
  },
  async (error: AxiosError) => {
    const originalRequest = error.config as AxiosRequestConfig & { _retry?: boolean };

    const status = error.response?.status;

    // Log expected client/auth failures as warnings so fallback-driven flows
    // do not flood the console with errors.
    if (import.meta.env.DEV) {
      const logPayload = {
        url: error.config?.url,
        status,
        message: error.message,
        data: error.response?.data,
      };

      if (status && status >= 500) {
        logger.error('[API Error]', logPayload);
      } else if (status) {
        logger.warn('[API Warning]', logPayload);
      } else {
        logger.error('[API Error]', logPayload);
      }
    }

    // Handle 401 Unauthorized with single-flight silent refresh.
    if (status === 401 && originalRequest && !originalRequest._retry) {
      const requestUrl = originalRequest.url || '';
      const isAuthCredentialEndpoint =
        requestUrl.includes('/auth/login') ||
        requestUrl.includes('/auth/logout') ||
        requestUrl.includes('/auth/select-tenant') ||
        requestUrl.includes('/auth/register');

      if (isAuthCredentialEndpoint) {
        return Promise.reject(error);
      }

      originalRequest._retry = true;

      // Avoid infinite loop when refresh endpoint itself fails.
      if (requestUrl.includes('/auth/refresh')) {
        handleConfirmedSessionExpiry();
        return Promise.reject(error);
      }

      const hasSessionToRecover = Boolean(
        getStoredUserRaw() || getAuthItem(AUTH_REFRESH_TOKEN_KEY)
      );

      // Anonymous requests have no session to recover.
      if (!hasSessionToRecover) {
        return Promise.reject(error);
      }

      try {
        const newToken = await performSingleFlightRefresh();

        if (originalRequest.headers && typeof (originalRequest.headers as any).set === 'function') {
          (originalRequest.headers as any).set('Authorization', `Bearer ${newToken}`);
        } else {
          originalRequest.headers = {
            ...(originalRequest.headers || {}),
            Authorization: `Bearer ${newToken}`,
          };
        }

        return apiClient(originalRequest);
      } catch (refreshError) {
        return Promise.reject(refreshError);
      }
    }

    // Handle 403 Forbidden
    if (status === 403) {
      logger.warn('Access forbidden - insufficient permissions');
    }

    // Handle 404 Not Found
    if (status === 404) {
      logger.warn('Resource not found');
    }

    // Handle 500 Server Error
    if (status === 500) {
      logger.error('Server error - please try again later');
    }

    // Handle Network Error
    if (error.message === 'Network Error') {
      logger.warn('Network error - please check your connection');
    }

    return Promise.reject(error);
  }
);

/**
 * API Response Interface
 */
export interface ApiResponse<T = any> {
  success: boolean;
  data: T;
  message?: string;
  /** Present on error responses from the backend (errorResponse utility) */
  error?: string;
  errors?: any;
  pagination?: {
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
  };
  meta?: {
    page?: number;
    perPage?: number;
    total?: number;
    totalPages?: number;
  };
}

/**
 * API Error Interface
 */
export interface ApiError {
  message: string;
  status?: number;
  errors?: any;
}

/**
 * Generic API Request Handler
 */
class ApiService {
  /**
   * Clear all cached GET responses and in-flight deduplication entries.
   * Called automatically on writes, auth transitions, and manual refreshes.
   */
  clearCache(): void {
    clearGetCacheStore();
  }

  /**
   * GET Request (with 15s session-scoped cache & in-flight deduplication)
   */
  async get<T = any>(
    url: string,
    params?: any,
    config?: AxiosRequestConfig
  ): Promise<ApiResponse<T>> {
    const rawHeaders = (config?.headers || {}) as Record<string, any>;
    const skipCache =
      Boolean(rawHeaders['X-Skip-Cache'] || rawHeaders['x-skip-cache']) ||
      config?.responseType === 'blob' ||
      Boolean(config?.signal) ||
      isNonCacheableUrl(url);

    // Strip internal cache-control header so CORS preflight never sees an unlisted header
    let requestConfig = config;
    if (rawHeaders['X-Skip-Cache'] || rawHeaders['x-skip-cache']) {
      const { 'X-Skip-Cache': _a, 'x-skip-cache': _b, ...cleanHeaders } = rawHeaders;
      requestConfig = { ...config, headers: cleanHeaders };
    }

    const cacheKey = skipCache
      ? null
      : `${getSessionCacheScope()}::${url}::${stableSerializeParams(params)}`;

    if (cacheKey) {
      const cached = getResponseCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cloneCachedValue(cached.data) as ApiResponse<T>;
      }
      if (cached) {
        getResponseCache.delete(cacheKey);
      }

      const existingInFlight = inFlightGetRequests.get(cacheKey);
      if (existingInFlight) {
        const sharedData = await existingInFlight;
        return cloneCachedValue(sharedData) as ApiResponse<T>;
      }
    }

    const requestPromise = (async () => {
      try {
        const response = await apiClient.get<ApiResponse<T>>(url, {
          params,
          ...requestConfig,
        });
        if (cacheKey) {
          setCacheEntry(cacheKey, response.data);
        }
        return response.data;
      } catch (error) {
        throw this.handleError(error as AxiosError);
      } finally {
        if (cacheKey) {
          inFlightGetRequests.delete(cacheKey);
        }
      }
    })();

    if (cacheKey) {
      inFlightGetRequests.set(cacheKey, requestPromise);
    }

    const data = await requestPromise;
    return cacheKey ? cloneCachedValue(data) : data;
  }

  /**
   * POST Request
   */
  async post<T = any>(
    url: string,
    data?: any,
    config?: AxiosRequestConfig
  ): Promise<ApiResponse<T>> {
    try {
      // Ensure Content-Type is set to application/json for JSON data (not FormData)
      const finalConfig = {
        ...config,
        headers: {
          ...config?.headers,
          ...(!(data instanceof FormData) && { 'Content-Type': 'application/json' }),
        },
      };
      const response = await apiClient.post<ApiResponse<T>>(url, data, finalConfig);
      clearGetCacheStore();
      return response.data;
    } catch (error) {
      throw this.handleError(error as AxiosError);
    }
  }

  /**
   * PUT Request
   */
  async put<T = any>(
    url: string,
    data?: any,
    config?: AxiosRequestConfig
  ): Promise<ApiResponse<T>> {
    try {
      const response = await apiClient.put<ApiResponse<T>>(url, data, config);
      clearGetCacheStore();
      return response.data;
    } catch (error) {
      throw this.handleError(error as AxiosError);
    }
  }

  /**
   * PATCH Request
   */
  async patch<T = any>(
    url: string,
    data?: any,
    config?: AxiosRequestConfig
  ): Promise<ApiResponse<T>> {
    try {
      const response = await apiClient.patch<ApiResponse<T>>(url, data, config);
      clearGetCacheStore();
      return response.data;
    } catch (error) {
      throw this.handleError(error as AxiosError);
    }
  }

  /**
   * DELETE Request
   */
  async delete<T = any>(
    url: string,
    config?: AxiosRequestConfig
  ): Promise<ApiResponse<T>> {
    try {
      const response = await apiClient.delete<ApiResponse<T>>(url, config);
      clearGetCacheStore();
      return response.data;
    } catch (error) {
      throw this.handleError(error as AxiosError);
    }
  }

  /**
   * Upload File
   */
  async uploadFile<T = any>(
    url: string,
    file: File,
    onUploadProgress?: (progressEvent: any) => void
  ): Promise<ApiResponse<T>> {
    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await apiClient.post<ApiResponse<T>>(url, formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
        onUploadProgress,
      });
      clearGetCacheStore();
      return response.data;
    } catch (error) {
      throw this.handleError(error as AxiosError);
    }
  }

  /**
   * Download File
   */
  async downloadFile(
    url: string,
    filename: string,
    params?: any
  ): Promise<void> {
    try {
      logger.debug('[API] Starting file download', { url, filename });
      
      const response = await apiClient.get(url, {
        params,
        responseType: 'blob',
      });

      logger.debug('[API] Download response received', { 
        blobSize: response.data instanceof Blob ? response.data.size : 'unknown',
        contentType: response.headers['content-type']
      });

      // response.data is already a Blob, don't wrap it again
      const blob = response.data instanceof Blob ? response.data : new Blob([response.data]);
      
      logger.debug('[API] Creating blob URL', { 
        blobType: blob.type,
        blobSize: blob.size
      });

      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = filename;
      document.body.appendChild(link);
      
      logger.debug('[API] Triggering download click', { filename, href: link.href.substring(0, 50) });
      
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(downloadUrl);
      
      logger.debug('[API] Download complete', { filename });
    } catch (error) {
      logger.error('[API] Download failed', { error, url, filename });
      throw this.handleError(error as AxiosError);
    }
  }

  /**
   * Handle API Errors
   */
  private handleError(error: AxiosError): ApiError {
    if (error.response) {
      // Server responded with error
      const data = error.response.data as any;
      const validationMessages = data?.errors
        ? Object.values(data.errors)
            .flatMap((entry: any) => Array.isArray(entry) ? entry : [String(entry)])
            .filter(Boolean)
        : [];

      const message =
        data?.message
        || data?.error
        || (validationMessages.length > 0 ? validationMessages[0] : undefined)
        || 'An error occurred';

      return {
        message,
        status: error.response.status,
        errors: data?.errors ?? validationMessages,
      };
    } else if (error.request) {
      // No response received
      return {
        message: 'No response from server. Please check your connection.',
        status: 0,
      };
    } else {
      // Request setup error
      return {
        message: error.message || 'An error occurred',
      };
    }
  }
}

// Export singleton instance
export const api = new ApiService();

// Export axios instance for custom usage
export { apiClient };

// Export base URL for reference
export { API_BASE_URL };

/**
 * Backend static-file base URL (no /api suffix).
 * Use this to build full URLs for images and uploads stored on the backend.
 */
export const BACKEND_BASE_URL =
  (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
  API_BASE_URL.replace(/\/api$/, '');

export const DEFAULT_THUMBNAIL_PATH = '/uploads/images/defaults/blank-thumbnail.webp';

/**
 * UUID pattern used to detect tenant-scoped upload paths.
 * Tenant paths look like: /uploads/{uuid}/images/items/photo.jpg
 */
const TENANT_PATH_RE = /^\/uploads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\//i;

/**
 * Convert a relative upload path returned by the backend into a full URL the
 * browser can load.
 *
 * - Tenant-scoped paths (/uploads/{tenant_id}/...) are routed through the
 *   secure /api/files/{tenant_id}/... proxy so the backend can enforce
 *   tenant isolation (Req 15.3, 15.4).
 * - Legacy flat paths (/uploads/images/...) are served directly from the
 *   public directory as before.
 * - Absolute URLs, blob: and data: URLs are passed through unchanged.
 */
export function getFileUrl(path: string | null | undefined, version?: string | number): string {
  if (!path) return '';
  if (path.startsWith('http') || path.startsWith('blob:') || path.startsWith('data:')) {
    return path;
  }

  const normalized = path.replace(/\\/g, '/').replace(/^\/+/, '/');

  // Compute a stable version tag: caller provided version, or deterministic hash of the path
  const vTag = version !== undefined && version !== null
    ? String(version)
    : Math.abs(normalized.split('').reduce((h, c) => ((h << 5) - h) + c.charCodeAt(0), 0)).toString(16);

  // Tenant-scoped path → route through the secure API proxy (/api/files/{tenant_id}/...)
  if (TENANT_PATH_RE.test(normalized)) {
    const withoutUploadsPrefix = normalized.replace(/^\/uploads\//, '');
    return `${API_BASE_URL}/files/${withoutUploadsPrefix}?v=${vTag}`;
  }

  // Check if relative path starts with tenant UUID directly: e.g. "194876de-.../images/..."
  const rawTenantMatch = normalized.match(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\//i);
  if (rawTenantMatch) {
    return `${API_BASE_URL}/files/${normalized}?v=${vTag}`;
  }

  // Legacy flat path (/uploads/images/...) → serve from BACKEND_BASE_URL
  const cleanPath = normalized.startsWith('/') ? normalized : `/${normalized}`;
  return `${BACKEND_BASE_URL}${cleanPath}?v=${vTag}`;
}

/**
 * Resolve a source image path to its matching thumbnail path.
 * Falls back to a reusable blank thumbnail when no source image exists.
 *
 * Handles both:
 *   - Tenant-scoped paths: /uploads/{tenant_id}/images/{sub}/photo.jpg
 *     → /uploads/{tenant_id}/images/{sub}/thumbnails/photo.webp
 *   - Legacy flat paths: /uploads/images/{category}/photo.jpg
 *     → /uploads/images/{category}/thumbnails/photo.webp
 */
export function getThumbnailPath(path: string | null | undefined): string {
  if (!path) {
    return DEFAULT_THUMBNAIL_PATH;
  }

  if (path.startsWith('http') || path.startsWith('blob:') || path.startsWith('data:')) {
    return path;
  }

  const normalizedPath = path.replace(/\\/g, '/').replace(/^\/+/, '/');

  if (normalizedPath.includes('/thumbnails/')) {
    return normalizedPath;
  }

  // Tenant-scoped path: /uploads/{uuid}/images/{sub}/{filename}
  const tenantMatch = normalizedPath.match(
    /^\/uploads\/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\/images\/([^/]+)\/(.+)$/
  );
  if (tenantMatch) {
    const [, tenantId, sub, remainder] = tenantMatch;
    const filename = remainder.split('/').pop() || '';
    const baseName = filename.replace(/\.[^.]+$/, '');
    if (!baseName) return DEFAULT_THUMBNAIL_PATH;
    return `/uploads/${tenantId}/images/${sub}/thumbnails/${baseName}.webp`;
  }

  // Legacy flat path: /uploads/images/{category}/{filename}
  const legacyMatch = normalizedPath.match(/^\/uploads\/images\/([^/]+)\/(.+)$/);
  if (!legacyMatch) {
    return DEFAULT_THUMBNAIL_PATH;
  }

  const [, category, remainder] = legacyMatch;
  if (category === 'defaults') {
    return DEFAULT_THUMBNAIL_PATH;
  }

  const filename = remainder.split('/').pop() || '';
  const baseName = filename.replace(/\.[^.]+$/, '');
  if (!baseName) {
    return DEFAULT_THUMBNAIL_PATH;
  }

  return `/uploads/images/${category}/thumbnails/${baseName}.webp`;
}

/**
 * Convert a source image path to a full thumbnail URL.
 * Returns empty string ('') when no real image exists (or when path points to the blank placeholder)
 * so components render their semantic fallback icons / avatars instead of an empty gray box.
 */
export function getThumbnailUrl(path: string | null | undefined, version?: string | number): string {
  if (!path || path.includes('blank-thumbnail')) {
    return '';
  }
  const thumbnailPath = getThumbnailPath(path);
  if (!thumbnailPath || thumbnailPath === DEFAULT_THUMBNAIL_PATH || thumbnailPath.includes('blank-thumbnail')) {
    return '';
  }
  return getFileUrl(thumbnailPath, version);
}

export default api;




