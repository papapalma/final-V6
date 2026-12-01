import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import SettingsPage from '../../pages/SettingsPage';
import { LanguageProvider } from '../../contexts/LanguageContext';
import { FeatureKeys, type FeatureFlag } from '../../services/featureFlagService';

let currentRole:
  | 'local_admin'
  | 'super_admin'
  | 'staff_training_coordinator'
  | 'trainee' = 'local_admin';

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'user-1',
      name: 'Local Admin User',
      email: 'admin@bmdc.site',
      role: currentRole,
      tenantId: 'tenant-123',
      preferredLanguage: 'en' as const,
    },
    isAuthenticated: true,
    isAuthReady: true,
    hasPermission: () => false,
    logout: vi.fn(),
    updateUserPreferredLanguage: vi.fn(),
  }),
}));

vi.mock('../../contexts/BrandingContext', () => ({
  useBranding: () => ({
    companyName: 'Bongabong MDC',
    tagline: 'Official Training Center',
    logoUrl: '',
  }),
  getBrandInitials: () => 'BM',
}));

vi.mock('../../contexts/ThemeContext', () => ({
  useTheme: () => ({
    isDark: false,
    toggleTheme: vi.fn(),
  }),
}));

vi.mock('../../contexts/MessengerContext', () => ({
  useMessenger: () => ({
    totalUnreadCount: 0,
  }),
}));

vi.mock('../../components/messenger/TraineeMessengerDrawer', () => ({
  TraineeMessengerDrawer: () => null,
}));

vi.mock('../../components/OverdueBellNotification', () => ({
  default: () => null,
}));

vi.mock('../../components/PWAStatus', () => ({
  default: () => <div data-testid="pwa-status-mock">PWA Status</div>,
}));

vi.mock('../../utils/pushSubscription', () => ({
  subscribeToPushNotifications: vi.fn(),
  unsubscribeFromPushNotifications: vi.fn(),
  getUserPushSubscriptions: vi.fn().mockResolvedValue([]),
}));

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
vi.mock('sonner', () => ({
  toast: {
    success: (...args: any[]) => mockToastSuccess(...args),
    info: vi.fn(),
    error: (...args: any[]) => mockToastError(...args),
  },
}));

const mockGetFeatureFlags = vi.fn();
const mockUpsertFeatureFlag = vi.fn();

vi.mock('../../services/featureFlagService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/featureFlagService')>();
  return {
    ...actual,
    getFeatureFlags: (...args: any[]) => mockGetFeatureFlags(...args),
    upsertFeatureFlag: (...args: any[]) => mockUpsertFeatureFlag(...args),
  };
});

function renderSettings() {
  return render(
    <MemoryRouter initialEntries={['/settings']}>
      <LanguageProvider>
        <SettingsPage />
      </LanguageProvider>
    </MemoryRouter>
  );
}

describe('SettingsPage AI & Computer Vision Feature Flags (local_admin only)', () => {
  beforeEach(() => {
    currentRole = 'local_admin';
    vi.clearAllMocks();
    localStorage.clear();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  it('hides the AI & Computer Vision card and makes zero API calls for non-local_admin roles', () => {
    for (const role of ['trainee', 'staff_training_coordinator', 'super_admin'] as const) {
      currentRole = role;
      const { unmount } = renderSettings();
      expect(screen.queryByTestId('ai-feature-flags-desktop-card')).not.toBeInTheDocument();
      expect(screen.queryByTestId('ai-feature-flags-mobile-accordion')).not.toBeInTheDocument();
      expect(mockGetFeatureFlags).not.toHaveBeenCalled();
      unmount();
    }
  });

  it('renders both Desktop Card and Mobile Accordion for local_admin with calibrated summary & RA 10173 note', async () => {
    const initialFlags: FeatureFlag[] = [
      {
        id: 'flag-cv-1',
        tenant_id: 'tenant-123',
        feature_key: FeatureKeys.CV_FACE_VERIFICATION,
        enabled: true,
        configuration: { match_threshold: 0.5 },
        created_at: '2026-11-28T00:00:00Z',
        updated_at: '2026-11-28T00:00:00Z',
      },
    ];
    mockGetFeatureFlags.mockResolvedValue(initialFlags);

    renderSettings();

    expect(screen.getByTestId('ai-feature-flags-desktop-card')).toBeInTheDocument();
    expect(screen.getByTestId('ai-feature-flags-mobile-accordion')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByLabelText('Toggle Attendance Face Verification')).toHaveAttribute(
        'data-state',
        'checked'
      );
    });

    expect(screen.getByLabelText('Toggle Requirement Document OCR')).toHaveAttribute(
      'data-state',
      'unchecked'
    );
    expect(screen.getByText('Match ≥ 50%')).toBeInTheDocument();
    expect(screen.getByText('Blur ≥ 80')).toBeInTheDocument();
    expect(screen.getByText(/RA 10173 Zero-Template Privacy/i)).toBeInTheDocument();
  });

  it('follows Strict Server-Wait: disables switch while saving, updates only on resolve, and preserves state on failure', async () => {
    mockGetFeatureFlags.mockResolvedValue([]);

    let resolveMutation!: (value: FeatureFlag) => void;
    mockUpsertFeatureFlag.mockImplementationOnce(
      () =>
        new Promise<FeatureFlag>((resolve) => {
          resolveMutation = resolve;
        })
    );

    renderSettings();

    const cvSwitch = await screen.findByLabelText('Toggle Attendance Face Verification');
    expect(cvSwitch).toHaveAttribute('data-state', 'unchecked');

    // Click toggle: Strict Server-Wait keeps switch unchecked & disabled until backend responds
    fireEvent.click(cvSwitch);

    expect(cvSwitch).toBeDisabled();
    expect(cvSwitch).toHaveAttribute('data-state', 'unchecked');
    expect(screen.getByText('Saving…')).toBeInTheDocument();
    expect(mockUpsertFeatureFlag).toHaveBeenCalledWith(
      expect.objectContaining({
        existingId: null,
        featureKey: FeatureKeys.CV_FACE_VERIFICATION,
        enabled: true,
        tenantId: 'tenant-123',
      })
    );

    // Resolve server response -> switch flips to checked and re-enables
    resolveMutation({
      id: 'flag-cv-new',
      tenant_id: 'tenant-123',
      feature_key: FeatureKeys.CV_FACE_VERIFICATION,
      enabled: true,
      configuration: { match_threshold: 0.5 },
      created_at: '2026-11-28T00:00:00Z',
      updated_at: '2026-11-28T00:00:00Z',
    });

    await waitFor(() => {
      expect(cvSwitch).not.toBeDisabled();
      expect(cvSwitch).toHaveAttribute('data-state', 'checked');
    });
    expect(mockToastSuccess).toHaveBeenCalledWith('Attendance Face Verification enabled');

    // Simulate backend failure on OCR toggle -> switch remains unchecked and shows error toast
    mockUpsertFeatureFlag.mockRejectedValueOnce(new Error('Database unavailable'));
    const ocrSwitch = screen.getByLabelText('Toggle Requirement Document OCR');
    fireEvent.click(ocrSwitch);

    await waitFor(() => {
      expect(ocrSwitch).not.toBeDisabled();
      expect(ocrSwitch).toHaveAttribute('data-state', 'unchecked');
    });
    expect(mockToastError).toHaveBeenCalledWith('Database unavailable');
  });
});
