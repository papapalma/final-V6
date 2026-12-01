import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import { apiClient } from '../api';
import {
  AUTH_REFRESH_TOKEN_KEY,
  AUTH_TOKEN_KEY,
  AUTH_USER_KEY,
  setRememberMePreference,
  setStoredUser,
} from '../../utils/authStorage';
import {
  clearEncryptionKey,
  getEncryptedToken,
  setEncryptedToken,
} from '../../utils/encryption';

describe('apiClient 401 single-flight refresh interceptor', () => {
  const originalAdapter = apiClient.defaults.adapter;

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await clearEncryptionKey();
    setRememberMePreference(true);
    setStoredUser({ id: 'u-1', name: 'Trainee', email: 't@example.com', role: 'trainee' });
    await setEncryptedToken(AUTH_TOKEN_KEY, 'expired-access-token');
    await setEncryptedToken(AUTH_REFRESH_TOKEN_KEY, 'valid-refresh-token');
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    vi.restoreAllMocks();
  });

  it('sends { refreshToken } in body, coalesces concurrent 401s into 1 refresh, and retries with new token', async () => {
    let refreshCallCount = 0;
    let receivedRefreshBody: any = null;

    const mockAdapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
      const url = config.url || '';
      const authHeader =
        (config.headers as any)?.get?.('Authorization') ??
        (config.headers as any)?.Authorization;

      if (url.includes('/auth/refresh')) {
        refreshCallCount += 1;
        receivedRefreshBody =
          typeof config.data === 'string' ? JSON.parse(config.data) : config.data;
        // Small async yield so all concurrent 401s hit the single-flight lock together
        await new Promise((r) => setTimeout(r, 15));
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            data: {
              token: 'fresh-access-token',
              refreshToken: 'rotated-refresh-token',
              user: {
                id: 'u-1',
                username: 'Trainee',
                email: 't@example.com',
                role: 'trainee',
                tenantId: 'tenant-1',
                tenantName: 'BMDC',
              },
            },
          },
        };
      }

      if (authHeader !== 'Bearer fresh-access-token') {
        const err: any = new Error('Unauthorized');
        err.isAxiosError = true;
        err.config = config;
        err.response = { status: 401, data: { error: 'Token expired' }, headers: {}, config };
        throw err;
      }

      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: { success: true, data: { ok: true, url } },
      };
    };

    apiClient.defaults.adapter = mockAdapter;

    const [r1, r2, r3] = await Promise.all([
      apiClient.get('/trainees/me'),
      apiClient.get('/programs'),
      apiClient.get('/attendance/me'),
    ]);

    expect(refreshCallCount).toBe(1);
    expect(receivedRefreshBody).toEqual({ refreshToken: 'valid-refresh-token' });
    expect(r1.data.data.ok).toBe(true);
    expect(r2.data.data.ok).toBe(true);
    expect(r3.data.data.ok).toBe(true);
    expect(await getEncryptedToken(AUTH_TOKEN_KEY)).toBe('fresh-access-token');
    expect(await getEncryptedToken(AUTH_REFRESH_TOKEN_KEY)).toBe('rotated-refresh-token');
  });

  it('preserves stored session when refresh fails due to offline/network error', async () => {
    const mockAdapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
      const url = config.url || '';
      if (url.includes('/auth/refresh')) {
        const netErr: any = new Error('Network Error');
        netErr.isAxiosError = true;
        netErr.config = config;
        throw netErr;
      }
      const err: any = new Error('Unauthorized');
      err.isAxiosError = true;
      err.config = config;
      err.response = { status: 401, data: { error: 'Expired' }, headers: {}, config };
      throw err;
    };

    apiClient.defaults.adapter = mockAdapter;

    await expect(apiClient.get('/auth/me')).rejects.toThrow('Network Error');
    expect(localStorage.getItem(AUTH_USER_KEY)).toBeTruthy();
    expect(await getEncryptedToken(AUTH_REFRESH_TOKEN_KEY)).toBe('valid-refresh-token');
  });

  it('clears persisted auth and dispatches bmdc:auth-expired on definitive 401 refresh rejection', async () => {
    const expiredListener = vi.fn();
    window.addEventListener('bmdc:auth-expired', expiredListener);

    const mockAdapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
      const err: any = new Error('Unauthorized');
      err.isAxiosError = true;
      err.config = config;
      err.response = { status: 401, data: { error: 'Revoked refresh token' }, headers: {}, config };
      throw err;
    };

    apiClient.defaults.adapter = mockAdapter;

    await expect(apiClient.get('/auth/me')).rejects.toThrow('Unauthorized');

    expect(expiredListener).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(AUTH_USER_KEY)).toBeNull();
    expect(await getEncryptedToken(AUTH_TOKEN_KEY)).toBeNull();
    expect(await getEncryptedToken(AUTH_REFRESH_TOKEN_KEY)).toBeNull();

    window.removeEventListener('bmdc:auth-expired', expiredListener);
  });
});
