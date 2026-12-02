import { createContext, useContext, useState, useMemo, useRef, ReactNode, useEffect } from 'react';
import { UserRole, getRolePermissions, Permission } from '../utils/roles';
import { authLogger } from '../utils/activityLogger';
import authService, { AuthResponse, TenantSelectionResponse } from '../services/authService';
import { logger } from '../utils/logger';
import { handlePostAuth } from '../utils/postAuthHandler';
import {
  clearAllAuthStorage,
  getStoredUser,
  getStoredUserRaw,
  setRememberMePreference,
  setStoredUser,
} from '../utils/authStorage';
import {
  syncPushSubscriptions,
  unsubscribeFromPushNotifications,
} from '../utils/pushSubscription';

interface User {
  id: string;
  name: string;
  displayName?: string;
  email: string;
  role: UserRole;
  preferredLanguage?: 'en' | 'fil';
  avatar?: string;
  tenantId?: string;
  tenantName?: string;
}

/** Returned by login() when the backend requires tenant selection */
export interface TenantSelectionRequired {
  requiresTenantSelection: true;
  selectionToken: string;
  tenants: Array<{ id: string; name: string; is_primary: boolean }>;
}

interface AuthContextType {
  user: User | null;
  login: (
    email: string,
    password: string,
    rememberMe?: boolean
  ) => Promise<boolean | TenantSelectionRequired>;
  selectTenant: (
    selectionToken: string,
    tenantId: string,
    rememberMe?: boolean
  ) => Promise<boolean>;
  logout: () => Promise<void>;
  updateUserPreferredLanguage?: (lang: 'en' | 'fil') => void;
  updateUserProfile?: (updates: { avatar?: string | null; displayName?: string }) => void;
  isAuthenticated: boolean;
  isAuthReady: boolean;
  permissions: Permission;
  hasPermission: (permission: keyof Permission) => boolean;
  getPostAuthRedirectPath: () => string | null;
  getLastLoginError?: () => string | null;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const DEFAULT_PERMISSIONS: Permission = {
  canManageTrainees: false,
  canManageItems: false,
  canManageLendings: false,
  canViewReports: false,
  canManageSettings: false,
  canDeleteRecords: false,
  canScanQR: false,
  canManagePrograms: false,
  canManageCMS: false,
  canManageAccounts: false,
  canViewAnomalies: false,
  canResolveAnomalies: false,
  canConfigureDetection: false,
  canExportAnomalies: false,
  canTriggerDetection: false,
  canViewActivityLogs: false,
  canExportActivityLogs: false,
};

function notifyServiceWorkerClearUserCache(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    navigator.serviceWorker.controller?.postMessage({ type: 'CLEAR_USER_CACHE' });
    if (typeof navigator.serviceWorker.getRegistration === 'function') {
      void navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          reg?.active?.postMessage({ type: 'CLEAR_USER_CACHE' });
        })
        .catch(() => {
          // Non-critical if SW is unavailable
        });
    }
  } catch {
    // Ignore SW postMessage errors
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(() => getStoredUser<User>());
  const [postAuthRedirectPath, setPostAuthRedirectPath] = useState<string | null>(null);
  const lastLoginErrorRef = useRef<string | null>(null);

  // Sync React auth state if api.ts clears an expired/revoked session
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleAuthExpired = () => {
      setUser(null);
      setPostAuthRedirectPath(null);
    };
    window.addEventListener('bmdc:auth-expired', handleAuthExpired);
    return () => {
      window.removeEventListener('bmdc:auth-expired', handleAuthExpired);
    };
  }, []);

  // Hydrate and verify persisted session (offline-safe: never wipe user when offline/5xx)
  useEffect(() => {
    let mounted = true;
    const savedUserRaw = getStoredUserRaw();

    if (!savedUserRaw) {
      setUser(null);
      setIsAuthReady(true);
      return () => {
        mounted = false;
      };
    }

    const verifyPersistedSession = () => {
      return authService
        .getCurrentUser()
        .then((currentUser) => {
          if (!mounted) return;

          const existing = getStoredUser<Partial<User>>() || {};
          const resolvedLanguage =
            currentUser.preferred_language === 'fil' || currentUser.preferred_language === 'en'
              ? currentUser.preferred_language
              : existing.preferredLanguage;
          const userData: User = {
            id: currentUser.id,
            name: currentUser.username,
            displayName: currentUser.displayName ?? existing.displayName,
            email: currentUser.email,
            role: currentUser.role as UserRole,
            preferredLanguage: resolvedLanguage,
            avatar: currentUser.avatar ?? existing.avatar,
            tenantId: (currentUser as any).tenantId ?? existing.tenantId,
            tenantName: (currentUser as any).tenantName ?? existing.tenantName,
          };

          setUser(userData);
          try {
            setStoredUser(userData);
          } catch {
            logger.warn('Failed to save user to auth storage');
          }
        })
        .catch((err) => {
          if (!mounted) return;
          const status = (err as any)?.response?.status;
          // Only clear session on confirmed 401/403 (after api.ts silent refresh failed).
          // Keep cached user when offline, timed out, or experiencing transient 5xx.
          if (status === 401 || status === 403) {
            setUser(null);
            clearAllAuthStorage();
          } else {
            logger.warn('Session verification deferred due to network/server error', {
              status,
            });
          }
        })
        .finally(() => {
          if (!mounted) return;
          setIsAuthReady(true);
        });
    };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsAuthReady(true);
      const handleOnline = () => {
        if (!mounted) return;
        void verifyPersistedSession();
      };
      window.addEventListener('online', handleOnline, { once: true });
      return () => {
        mounted = false;
        window.removeEventListener('online', handleOnline);
      };
    }

    void verifyPersistedSession();

    return () => {
      mounted = false;
    };
  }, []);

  // Automatically sync device Web Push subscription for ALL authenticated roles
  useEffect(() => {
    if (!user?.id) return;
    if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
    if (Notification.permission !== 'granted') return;

    let lastVisibilitySyncAt = 0;

    const syncIfOnline = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      void syncPushSubscriptions().catch((err) => {
        logger.warn('Background push subscription sync failed', { error: err });
      });
    };

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastVisibilitySyncAt < 60_000) return;
      lastVisibilitySyncAt = now;
      syncIfOnline();
    };

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'PUSH_SUBSCRIPTION_CHANGED') {
        syncIfOnline();
      }
    };

    syncIfOnline();
    window.addEventListener('online', syncIfOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    const sw =
      typeof navigator !== 'undefined' && 'serviceWorker' in navigator
        ? navigator.serviceWorker
        : undefined;
    if (typeof sw?.addEventListener === 'function') {
      sw.addEventListener('message', handleSwMessage);
    }

    return () => {
      window.removeEventListener('online', syncIfOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (typeof sw?.removeEventListener === 'function') {
        sw.removeEventListener('message', handleSwMessage);
      }
    };
  }, [user?.id, user?.tenantId]);

  const permissions = useMemo(() => {
    if (!user || !user.role) {
      return DEFAULT_PERMISSIONS;
    }
    return getRolePermissions(user.role);
  }, [user]);

  const hasPermission = (permission: keyof Permission): boolean => {
    if (!user || !user.role) {
      return false;
    }
    const userPermissions = getRolePermissions(user.role);
    return userPermissions?.[permission] ?? false;
  };

  const login = async (
    email: string,
    password: string,
    rememberMe = true
  ): Promise<boolean | TenantSelectionRequired> => {
    lastLoginErrorRef.current = null;
    try {
      setRememberMePreference(rememberMe);
      const response = await authService.login({ email, password });

      // Multi-tenant selection required
      if ('requires_tenant_selection' in response && response.requires_tenant_selection) {
        const tenantResp = response as TenantSelectionResponse;
        return {
          requiresTenantSelection: true,
          selectionToken: tenantResp.selection_token,
          tenants: tenantResp.tenants,
        };
      }

      // Single-tenant direct login
      const authResp = response as AuthResponse;
      const userData: User = {
        id: authResp.user.id,
        name: authResp.user.username,
        displayName: authResp.user.displayName,
        email: authResp.user.email,
        role: authResp.user.role as UserRole,
        preferredLanguage: authResp.user.preferred_language === 'fil' ? 'fil' : 'en',
        avatar: authResp.user.avatar,
        tenantId: authResp.user.tenantId,
        tenantName: authResp.user.tenantName,
      };

      setUser(userData);
      try {
        setStoredUser(userData);
      } catch {
        logger.warn('Failed to save user to auth storage during login');
      }

      authLogger.login(userData.name, userData.id, userData.role);

      // Handle post-auth routing based on program context (Requirements 4.1, 4.2, 5.1)
      const postAuthResult = await handlePostAuth(userData.id, 'login', userData.role);
      setPostAuthRedirectPath(postAuthResult.targetPath);

      return true;
    } catch (error) {
      const errorData =
        error && typeof error === 'object' && 'response' in error
          ? (error as any).response?.data
          : null;
      const resolvedMessage =
        errorData?.error ||
        errorData?.message ||
        (error &&
          typeof error === 'object' &&
          'message' in error &&
          typeof (error as any).message === 'string'
          ? (error as any).message
          : null);
      lastLoginErrorRef.current =
        resolvedMessage && resolvedMessage.trim() ? resolvedMessage.trim() : null;
      const errorMsg = lastLoginErrorRef.current || String(error);
      logger.error('Login error', { error: errorMsg, details: errorData, fullError: error });
      authLogger.loginFailed(email, lastLoginErrorRef.current || 'Invalid credentials');
      return false;
    }
  };

  const selectTenant = async (
    selectionToken: string,
    tenantId: string,
    rememberMe?: boolean
  ): Promise<boolean> => {
    try {
      if (typeof rememberMe === 'boolean') {
        setRememberMePreference(rememberMe);
      }
      const response = await authService.selectTenant(selectionToken, tenantId);

      const userData: User = {
        id: response.user.id,
        name: response.user.username,
        displayName: response.user.displayName,
        email: response.user.email,
        role: response.user.role as UserRole,
        preferredLanguage: response.user.preferred_language === 'fil' ? 'fil' : 'en',
        avatar: response.user.avatar,
        tenantId: (response.user as any).tenantId,
        tenantName: (response.user as any).tenantName,
      };

      setUser(userData);
      try {
        setStoredUser(userData);
      } catch {
        logger.warn('Failed to save user to auth storage during tenant selection');
      }

      authLogger.login(userData.name, userData.id, userData.role);

      const postAuthResult = await handlePostAuth(userData.id, 'login', userData.role);
      setPostAuthRedirectPath(postAuthResult.targetPath);

      return true;
    } catch (error) {
      logger.error('Tenant selection error', { error });
      return false;
    }
  };

  const logout = async () => {
    if (user) {
      authLogger.logout(user.name, user.id);
    }

    // Best-effort, time-bounded push cleanup so logout can never stall
    try {
      await Promise.race([
        unsubscribeFromPushNotifications(),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    } catch {
      // Non-blocking: always continue logout even if offline or SW unavailable
    }

    await authService.logout();
    setUser(null);
    setPostAuthRedirectPath(null);
    clearAllAuthStorage();
    notifyServiceWorkerClearUserCache();

    if (typeof document !== 'undefined') {
      const unlockBody = () => {
        document.body.style.pointerEvents = '';
        document.body.style.overflow = '';
        document.body.removeAttribute('data-scroll-locked');
        document.documentElement.style.pointerEvents = '';
        document.documentElement.style.overflow = '';
      };
      unlockBody();
      setTimeout(unlockBody, 50);
    }
  };

  const updateUserPreferredLanguage = (lang: 'en' | 'fil') => {
    setUser((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, preferredLanguage: lang };
      try {
        setStoredUser(updated);
      } catch {
        // Ignore storage errors
      }
      return updated;
    });
  };

  const updateUserProfile = (updates: { avatar?: string | null; displayName?: string }) => {
    setUser((prev) => {
      if (!prev) return prev;
      const nextAvatar =
        updates.avatar === undefined ? prev.avatar : updates.avatar || undefined;
      const nextDisplayName =
        updates.displayName === undefined ? prev.displayName : updates.displayName || undefined;
      if (nextAvatar === prev.avatar && nextDisplayName === prev.displayName) {
        return prev;
      }
      const updated: User = {
        ...prev,
        avatar: nextAvatar,
        displayName: nextDisplayName,
      };
      try {
        setStoredUser(updated);
      } catch {
        // Ignore storage errors
      }
      return updated;
    });
  };

  const getPostAuthRedirectPath = (): string | null => {
    return postAuthRedirectPath;
  };

  const getLastLoginError = (): string | null => {
    return lastLoginErrorRef.current;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        login,
        selectTenant,
        logout,
        updateUserPreferredLanguage,
        updateUserProfile,
        isAuthenticated: !!user,
        isAuthReady,
        permissions,
        hasPermission,
        getPostAuthRedirectPath,
        getLastLoginError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
