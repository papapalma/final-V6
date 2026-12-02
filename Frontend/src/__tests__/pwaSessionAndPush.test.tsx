import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, fireEvent, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';

// Mock dependencies used by AuthContext & PWANotificationPrompt
vi.mock('../services/authService', () => ({
  default: {
    login: vi.fn(),
    getCurrentUser: vi.fn(),
    logout: vi.fn(),
    selectTenant: vi.fn(),
  },
}));

vi.mock('../utils/pushSubscription', () => ({
  isPushNotificationSupported: vi.fn(() => true),
  requestNotificationPermission: vi.fn(async () => true),
  subscribeToPushNotifications: vi.fn(async () => 'sub-123'),
  unsubscribeFromPushNotifications: vi.fn(async () => true),
  syncPushSubscriptions: vi.fn(async () => undefined),
  getPushSubscriptionState: vi.fn(async () => ({
    supported: true,
    permission: 'default',
    subscribed: false,
    requiresIosInstall: false,
  })),
}));

vi.mock('../utils/pwa', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    canInstallPWA: vi.fn(() => false),
    isIOS: vi.fn(() => false),
    isStandalone: vi.fn(() => true),
  };
});

vi.mock('../utils/postAuthHandler', () => ({
  handlePostAuth: vi.fn(async () => ({ targetPath: '/dashboard' })),
}));

vi.mock('../utils/activityLogger', () => ({
  authLogger: { login: vi.fn(), logout: vi.fn(), loginFailed: vi.fn() },
}));

vi.mock('../utils/logger', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
  },
}));

import { AuthProvider, useAuth } from '../contexts/AuthContext';
import authService from '../services/authService';
import {
  syncPushSubscriptions,
  unsubscribeFromPushNotifications,
  requestNotificationPermission,
  subscribeToPushNotifications,
} from '../utils/pushSubscription';
import { setRememberMePreference, setStoredUser } from '../utils/authStorage';
import PWANotificationPrompt from '../components/PWANotificationPrompt';
import LandingPage from '../pages/NewLandingPage';

vi.mock('../contexts/BrandingContext', () => ({
  useBranding: () => ({
    branding: {},
    applyBrandingContent: vi.fn(),
  }),
}));

vi.mock('../contexts/ThemeContext', () => ({
  useTheme: () => ({
    isDark: false,
    toggleTheme: vi.fn(),
  }),
}));

vi.mock('../contexts/ProgramsContext', () => ({
  usePrograms: () => ({
    programs: [],
    loading: false,
  }),
}));

describe('PWA session retention, push lifecycle & notification opt-in', () => {
  const originalOnLine = navigator.onLine;
  const originalNotification = (window as any).Notification;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    (window as any).Notification = { permission: 'default' };
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(navigator, 'onLine', { value: originalOnLine, configurable: true });
    (window as any).Notification = originalNotification;
  });

  it('retains cached user on offline PWA launch without clearing storage', async () => {
    setRememberMePreference(true);
    setStoredUser({
      id: 'u-offline',
      name: 'Offline Admin',
      email: 'admin@bmdc.ph',
      role: 'local_admin',
      tenantId: 'tenant-1',
    });
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });

    const wrapper = ({ children }: { children: ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    );
    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.isAuthReady).toBe(true));
    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.user?.id).toBe('u-offline');
    expect(authService.getCurrentUser).not.toHaveBeenCalled();
  });

  it('retains cached user on transient 503 error, but clears on confirmed 401', async () => {
    setRememberMePreference(true);
    setStoredUser({
      id: 'u-transient',
      name: 'Trainee',
      email: 't@bmdc.ph',
      role: 'trainee',
    });

    vi.mocked(authService.getCurrentUser).mockRejectedValueOnce({
      response: { status: 503 },
    });

    const wrapper = ({ children }: { children: ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    );
    const { result, unmount } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.isAuthReady).toBe(true));
    expect(result.current.isAuthenticated).toBe(true);
    unmount();

    // Confirmed 401 must clear the cached user
    vi.mocked(authService.getCurrentUser).mockRejectedValueOnce({
      response: { status: 401 },
    });

    const { result: result401 } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result401.current.isAuthReady).toBe(true));
    expect(result401.current.isAuthenticated).toBe(false);
    expect(localStorage.getItem('bmdc-user')).toBeNull();
  });

  it('auto-syncs push subscriptions for staff/admin when granted and unsubscribes on logout', async () => {
    (window as any).Notification = { permission: 'granted' };
    setRememberMePreference(true);
    setStoredUser({
      id: 'admin-1',
      name: 'Admin User',
      email: 'admin@bmdc.ph',
      role: 'local_admin',
      tenantId: 'tenant-1',
    });
    vi.mocked(authService.getCurrentUser).mockResolvedValue({
      id: 'admin-1',
      username: 'Admin User',
      email: 'admin@bmdc.ph',
      role: 'local_admin',
    });
    vi.mocked(authService.logout).mockResolvedValue(undefined);

    const wrapper = ({ children }: { children: ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    );
    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(syncPushSubscriptions).toHaveBeenCalled());

    await act(async () => {
      await result.current.logout();
    });

    expect(unsubscribeFromPushNotifications).toHaveBeenCalledTimes(1);
    expect(authService.logout).toHaveBeenCalledTimes(1);
    expect(result.current.user).toBeNull();
  });

  it('shows PWANotificationPrompt on authenticated routes and subscribes on user click', async () => {
    vi.useFakeTimers();
    setRememberMePreference(true);
    setStoredUser({
      id: 'trainee-1',
      name: 'Juan',
      email: 'juan@bmdc.ph',
      role: 'trainee',
    });
    vi.mocked(authService.getCurrentUser).mockResolvedValue({
      id: 'trainee-1',
      username: 'Juan',
      email: 'juan@bmdc.ph',
      role: 'trainee',
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/trainee/dashboard']}>
          <PWANotificationPrompt />
          <Routes>
            <Route path="/trainee/dashboard" element={<div>Trainee Dashboard</div>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    await act(async () => {
      vi.advanceTimersByTime(1500);
    });

    expect(screen.getByText('Turn On Push Alerts')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Enable Notifications' }));
    });

    expect(requestNotificationPermission).toHaveBeenCalledTimes(1);
    expect(subscribeToPushNotifications).toHaveBeenCalledTimes(1);
  });

  it('auto-redirects authenticated users from / straight to their role dashboard', async () => {
    setRememberMePreference(true);
    setStoredUser({
      id: 'trainee-9',
      name: 'Maria',
      email: 'maria@bmdc.ph',
      role: 'trainee',
    });
    vi.mocked(authService.getCurrentUser).mockResolvedValue({
      id: 'trainee-9',
      username: 'Maria',
      email: 'maria@bmdc.ph',
      role: 'trainee',
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/?source=pwa']}>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/trainee/dashboard" element={<div>Trainee Home</div>} />
            <Route path="/dashboard" element={<div>Admin Home</div>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    expect(await screen.findByText('Trainee Home')).toBeInTheDocument();
  });

  it('re-syncs push subscriptions when the service worker reports PUSH_SUBSCRIPTION_CHANGED', async () => {
    (window as any).Notification = { permission: 'granted' };
    setRememberMePreference(true);
    setStoredUser({
      id: 'trainee-rotate',
      name: 'Juan',
      email: 'juan@bmdc.ph',
      role: 'trainee',
      tenantId: 'tenant-1',
    });
    vi.mocked(authService.getCurrentUser).mockResolvedValue({
      id: 'trainee-rotate',
      username: 'Juan',
      email: 'juan@bmdc.ph',
      role: 'trainee',
    });

    const swListeners = new Set<(event: MessageEvent) => void>();
    const originalSw = (navigator as any).serviceWorker;
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        addEventListener: (_type: string, cb: (event: MessageEvent) => void) => swListeners.add(cb),
        removeEventListener: (_type: string, cb: (event: MessageEvent) => void) => swListeners.delete(cb),
      },
    });

    try {
      const wrapper = ({ children }: { children: ReactNode }) => (
        <AuthProvider>{children}</AuthProvider>
      );
      renderHook(() => useAuth(), { wrapper });

      await waitFor(() => expect(syncPushSubscriptions).toHaveBeenCalledTimes(1));

      act(() => {
        swListeners.forEach((cb) =>
          cb({ data: { type: 'PUSH_SUBSCRIPTION_CHANGED' } } as MessageEvent)
        );
      });

      await waitFor(() => expect(syncPushSubscriptions).toHaveBeenCalledTimes(2));
    } finally {
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: originalSw,
      });
    }
  });
});
