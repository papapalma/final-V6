/**
 * Persistent & Session Auth Storage Helper
 *
 * Defaults to persistent `localStorage` so installed PWAs retain login state
 * across download, app close/reopen, and device restarts. When a user unchecks
 * "Keep me signed in on this device", auth data is stored strictly in
 * `sessionStorage` instead.
 */

export const AUTH_REMEMBER_KEY = 'bmdc-remember-me';
export const AUTH_USER_KEY = 'bmdc-user';
export const AUTH_TOKEN_KEY = 'bmdc-auth-token';
export const AUTH_REFRESH_TOKEN_KEY = 'bmdc-refresh-token';
export const AUTH_SELECTION_TOKEN_KEY = 'bmdc-selection-token';
export const AUTH_ENCRYPTION_KEY = 'bmdc-encryption-key';

const ALL_AUTH_KEYS = [
  AUTH_USER_KEY,
  AUTH_TOKEN_KEY,
  AUTH_REFRESH_TOKEN_KEY,
  AUTH_SELECTION_TOKEN_KEY,
] as const;

function safeGetLocalStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function safeGetSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null;
  } catch {
    return null;
  }
}

/**
 * Whether persistent login is enabled. Defaults to `true` for PWA retention.
 */
export function getRememberMePreference(): boolean {
  const ls = safeGetLocalStorage();
  if (!ls) return false;
  try {
    return ls.getItem(AUTH_REMEMBER_KEY) !== '0';
  } catch {
    return true;
  }
}

/**
 * Update persistence preference before writing a new login session.
 * Clears auth keys from the opposite storage to prevent stale dual-storage state.
 */
export function setRememberMePreference(remember: boolean): void {
  const ls = safeGetLocalStorage();
  const ss = safeGetSessionStorage();
  try {
    ls?.setItem(AUTH_REMEMBER_KEY, remember ? '1' : '0');
  } catch {
    // Ignore quota/privacy-mode errors
  }

  const opposite = remember ? ss : ls;
  if (opposite) {
    for (const key of ALL_AUTH_KEYS) {
      try {
        opposite.removeItem(key);
      } catch {
        // Ignore storage errors
      }
    }
    try {
      opposite.removeItem(AUTH_ENCRYPTION_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

/**
 * Determine which storage currently holds the active session, or the preferred
 * storage when no session exists yet.
 */
export function getActiveAuthStorage(): Storage | null {
  const ls = safeGetLocalStorage();
  const ss = safeGetSessionStorage();

  const hasAuthIn = (store: Storage | null): boolean => {
    if (!store) return false;
    try {
      return Boolean(
        store.getItem(AUTH_USER_KEY) ||
          store.getItem(AUTH_TOKEN_KEY) ||
          store.getItem(AUTH_REFRESH_TOKEN_KEY)
      );
    } catch {
      return false;
    }
  };

  if (getRememberMePreference()) {
    if (hasAuthIn(ls)) return ls;
    if (hasAuthIn(ss)) return ss;
    return ls ?? ss;
  }

  if (hasAuthIn(ss)) return ss;
  if (hasAuthIn(ls)) return ls;
  return ss ?? ls;
}

/**
 * Target storage for writes based on the current remember-me setting.
 */
export function getWriteAuthStorage(): Storage | null {
  const ls = safeGetLocalStorage();
  const ss = safeGetSessionStorage();
  return getRememberMePreference() ? (ls ?? ss) : (ss ?? ls);
}

/**
 * Read an auth key from active storage with fallback to the secondary storage.
 */
export function getAuthItem(key: string): string | null {
  const primary = getActiveAuthStorage();
  const ls = safeGetLocalStorage();
  const ss = safeGetSessionStorage();
  const secondary = primary === ls ? ss : ls;

  try {
    const val = primary?.getItem(key);
    if (val !== null && val !== undefined) return val;
  } catch {
    // Try secondary
  }

  try {
    return secondary?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/**
 * Write an auth key into the preferred storage and clean any stale copy
 * from the opposite storage.
 */
export function setAuthItem(key: string, value: string): void {
  const target = getWriteAuthStorage();
  const ls = safeGetLocalStorage();
  const ss = safeGetSessionStorage();
  const opposite = target === ls ? ss : ls;

  try {
    target?.setItem(key, value);
  } catch {
    // Fallback to opposite storage if primary fails (e.g., quota/restricted mode)
    try {
      opposite?.setItem(key, value);
      return;
    } catch {
      return;
    }
  }

  try {
    opposite?.removeItem(key);
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Remove an auth key from BOTH localStorage and sessionStorage.
 */
export function removeAuthItem(key: string): void {
  const ls = safeGetLocalStorage();
  const ss = safeGetSessionStorage();
  try {
    ls?.removeItem(key);
  } catch {
    // Ignore
  }
  try {
    ss?.removeItem(key);
  } catch {
    // Ignore
  }
}

/**
 * Clear all auth keys from both localStorage and sessionStorage.
 */
export function clearAllAuthStorage(): void {
  for (const key of ALL_AUTH_KEYS) {
    removeAuthItem(key);
  }
  removeAuthItem(AUTH_ENCRYPTION_KEY);
}

export function getStoredUserRaw(): string | null {
  return getAuthItem(AUTH_USER_KEY);
}

export function getStoredUser<T = Record<string, unknown>>(): T | null {
  const raw = getStoredUserRaw();
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function setStoredUser(user: unknown): void {
  setAuthItem(AUTH_USER_KEY, JSON.stringify(user));
}
