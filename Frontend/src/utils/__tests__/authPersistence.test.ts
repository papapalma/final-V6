import { describe, it, expect, beforeEach } from 'vitest';
import {
  AUTH_REFRESH_TOKEN_KEY,
  AUTH_TOKEN_KEY,
  AUTH_USER_KEY,
  clearAllAuthStorage,
  getRememberMePreference,
  getStoredUser,
  setRememberMePreference,
  setStoredUser,
} from '../authStorage';
import {
  clearEncryptionKey,
  getEncryptedToken,
  setEncryptedToken,
} from '../encryption';

describe('PWA persistent auth storage & encryption', () => {
  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await clearEncryptionKey();
  });

  it('defaults to persistent storage and survives simulated PWA restart (sessionStorage wipe)', async () => {
    expect(getRememberMePreference()).toBe(true);

    setRememberMePreference(true);
    setStoredUser({ id: 'u-1', name: 'Ana', email: 'ana@example.com', role: 'trainee' });
    await setEncryptedToken(AUTH_TOKEN_KEY, 'jwt-access-token-123');
    await setEncryptedToken(AUTH_REFRESH_TOKEN_KEY, 'refresh-token-xyz');

    expect(localStorage.getItem(AUTH_USER_KEY)).toBeTruthy();
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBeTruthy();
    expect(sessionStorage.getItem(AUTH_TOKEN_KEY)).toBeNull();

    // Simulate closing the browser/PWA (sessionStorage wiped, localStorage retained)
    sessionStorage.clear();

    expect(getStoredUser<{ id: string }>()?.id).toBe('u-1');
    expect(await getEncryptedToken(AUTH_TOKEN_KEY)).toBe('jwt-access-token-123');
    expect(await getEncryptedToken(AUTH_REFRESH_TOKEN_KEY)).toBe('refresh-token-xyz');
  });

  it('uses sessionStorage only when Keep me signed in is unchecked', async () => {
    setRememberMePreference(false);
    setStoredUser({ id: 'u-2', name: 'Ben', email: 'ben@example.com', role: 'local_admin' });
    await setEncryptedToken(AUTH_TOKEN_KEY, 'ephemeral-jwt');

    expect(sessionStorage.getItem(AUTH_USER_KEY)).toBeTruthy();
    expect(sessionStorage.getItem(AUTH_TOKEN_KEY)).toBeTruthy();
    expect(localStorage.getItem(AUTH_USER_KEY)).toBeNull();
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBeNull();

    // Simulate closing the tab/PWA
    sessionStorage.clear();
    expect(getStoredUser()).toBeNull();
    expect(await getEncryptedToken(AUTH_TOKEN_KEY)).toBeNull();
  });

  it('clears all auth tokens, user data, and encryption keys on logout cleanup', async () => {
    setRememberMePreference(true);
    setStoredUser({ id: 'u-3', role: 'trainee' });
    await setEncryptedToken(AUTH_TOKEN_KEY, 'access-3');
    await setEncryptedToken(AUTH_REFRESH_TOKEN_KEY, 'refresh-3');

    clearAllAuthStorage();
    await clearEncryptionKey();

    expect(localStorage.getItem(AUTH_USER_KEY)).toBeNull();
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBeNull();
    expect(localStorage.getItem(AUTH_REFRESH_TOKEN_KEY)).toBeNull();
    expect(sessionStorage.getItem(AUTH_USER_KEY)).toBeNull();
    expect(await getEncryptedToken(AUTH_TOKEN_KEY)).toBeNull();
  });
});
