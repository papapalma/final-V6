import { createContext, useContext, useState, useMemo, useRef, ReactNode, useEffect } from 'react';
import { UserRole, getRolePermissions, Permission } from '../utils/roles';
import { authLogger } from '../utils/activityLogger';
import authService, { TenantSelectionResponse } from '../services/authService';
import { logger } from '../utils/logger';
import { handlePostAuth } from '../utils/postAuthHandler';

interface User {
  id: string;
  name: string;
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
  login: (email: string, password: string) => Promise<boolean | TenantSelectionRequired>;
  selectTenant: (selectionToken: string, tenantId: string) => Promise<boolean>;
  logout: () => Promise<void>;
  updateUserPreferredLanguage?: (lang: 'en' | 'fil') => void;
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(() => {
    try {
      const saved = sessionStorage.getItem('bmdc-user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [postAuthRedirectPath, setPostAuthRedirectPath] = useState<string | null>(null);
  const lastLoginErrorRef = useRef<string | null>(null);

  useEffect(() => {
    let mounted = true;
    const savedUser = sessionStorage.getItem('bmdc-user');

    // Only probe /auth/me when the client already has a cached session.
    if (!savedUser) {
      setUser(null);
      setIsAuthReady(true);
      return () => {
        mounted = false;
      };
    }

    authService.getCurrentUser()
      .then((currentUser) => {
        if (!mounted) return;

        const existing = savedUser ? JSON.parse(savedUser) : {};
        const resolvedLanguage =
          currentUser.preferred_language === 'fil' || currentUser.preferred_language === 'en'
            ? currentUser.preferred_language
            : existing.preferredLanguage;
        const userData: User = {
          id: currentUser.id,
          name: currentUser.username,
          email: currentUser.email,
          role: currentUser.role as UserRole,
          preferredLanguage: resolvedLanguage,
          tenantId: existing.tenantId,
          tenantName: existing.tenantName,
        };

        setUser(userData);
        try {
          sessionStorage.setItem('bmdc-user', JSON.stringify(userData));
        } catch {
          // Storage quota exceeded or unavailable, continue without persistence
          logger.warn('Failed to save user to sessionStorage');
        }
      })
      .catch(() => {
        if (!mounted) return;
        setUser(null);
        try {
          sessionStorage.removeItem('bmdc-user');
        } catch {
          // Ignore storage errors on cleanup
        }
      })
      .finally(() => {
        if (!mounted) return;
        setIsAuthReady(true);
      });

    return () => {
      mounted = false;
    };
  }, []);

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

  const login = async (email: string, password: string): Promise<boolean | TenantSelectionRequired> => {
    lastLoginErrorRef.current = null;
    try {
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
      const userData: User = {
        id: response.user.id,
        name: response.user.username,
        email: response.user.email,
        role: response.user.role as UserRole,
        preferredLanguage: response.user.preferred_language === 'fil' ? 'fil' : 'en',
        tenantId: (response.user as any).tenantId,
        tenantName: (response.user as any).tenantName,
      };

      setUser(userData);
      try {
        sessionStorage.setItem('bmdc-user', JSON.stringify(userData));
      } catch {
        logger.warn('Failed to save user to sessionStorage during login');
      }

      authLogger.login(userData.name, userData.id, userData.role);

      // Handle post-auth routing based on program context (Requirements 4.1, 4.2, 5.1)
      const postAuthResult = await handlePostAuth(userData.id, 'login', userData.role);
      setPostAuthRedirectPath(postAuthResult.targetPath);

      // Login successful - component handles navigation using getPostAuthRedirectPath()
      return true;
    } catch (error) {
      const errorData = error && typeof error === 'object' && 'response' in error
        ? (error as any).response?.data
        : null;
      const resolvedMessage =
        errorData?.error ||
        errorData?.message ||
        (error && typeof error === 'object' && 'message' in error && typeof (error as any).message === 'string'
          ? (error as any).message
          : null);
      lastLoginErrorRef.current = resolvedMessage && resolvedMessage.trim() ? resolvedMessage.trim() : null;
      const errorMsg = lastLoginErrorRef.current || String(error);
      logger.error('Login error', { error: errorMsg, details: errorData, fullError: error });
      authLogger.loginFailed(email, lastLoginErrorRef.current || 'Invalid credentials');
      return false;
    }
  };

  const selectTenant = async (selectionToken: string, tenantId: string): Promise<boolean> => {
    try {
      const response = await authService.selectTenant(selectionToken, tenantId);

      const userData: User = {
        id: response.user.id,
        name: response.user.username,
        email: response.user.email,
        role: response.user.role as UserRole,
        preferredLanguage: response.user.preferred_language === 'fil' ? 'fil' : 'en',
        tenantId: (response.user as any).tenantId,
        tenantName: (response.user as any).tenantName,
      };

      setUser(userData);
      try {
        sessionStorage.setItem('bmdc-user', JSON.stringify(userData));
      } catch {
        logger.warn('Failed to save user to sessionStorage during tenant selection');
      }

      authLogger.login(userData.name, userData.id, userData.role);

      // Handle post-auth routing based on program context (Requirements 4.1, 4.2, 5.1)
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

    await authService.logout();
    setUser(null);
    setPostAuthRedirectPath(null);
    try {
      sessionStorage.removeItem('bmdc-user');
    } catch {
      // Ignore storage errors on logout
    }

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
        sessionStorage.setItem('bmdc-user', JSON.stringify(updated));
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
    <AuthContext.Provider value={{ user, login, selectTenant, logout, updateUserPreferredLanguage, isAuthenticated: !!user, isAuthReady, permissions, hasPermission, getPostAuthRedirectPath, getLastLoginError }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
