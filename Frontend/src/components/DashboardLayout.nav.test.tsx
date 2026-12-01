import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DashboardLayout from './DashboardLayout';

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'trainee-1',
      name: 'Julianne Magcuha',
      role: 'trainee',
      tenantName: 'Bongabong Manpower Development Center',
    },
    logout: vi.fn(),
    hasPermission: () => false,
    isAuthReady: true,
    isAuthenticated: true,
  }),
}));

vi.mock('../contexts/BrandingContext', () => ({
  useBranding: () => ({
    companyName: 'Bongabong Manpower Development Center',
    tagline: 'Training Center',
    logoUrl: null,
  }),
  getBrandInitials: () => 'BM',
}));

vi.mock('../contexts/ThemeContext', () => ({
  useTheme: () => ({ isDark: false, toggleTheme: vi.fn() }),
}));

vi.mock('../contexts/LanguageContext', () => ({
  useLanguage: () => ({
    language: 'en',
    toggleLanguage: vi.fn(),
    t: (key: string) => key,
    tx: (v: string) => v,
  }),
}));

vi.mock('../i18n/portalDomLocalizer', () => ({
  usePortalDomLocalizer: () => {},
}));

vi.mock('../contexts/MessengerContext', () => ({
  useMessenger: () => ({ totalUnreadCount: 0 }),
}));

vi.mock('../contexts/ReviewAlertsContext', () => ({
  useReviewAlerts: () => ({ cvTotal: 0, ocrTotal: 0, streamNonce: 0 }),
}));

vi.mock('./OverdueBellNotification', () => ({
  default: () => null,
}));

vi.mock('./messenger/TraineeMessengerDrawer', () => ({
  TraineeMessengerDrawer: () => null,
}));

describe('DashboardLayout navigation without hamburger drawer', () => {
  it('omits the hamburger button/drawer and renders bottom nav below 1024px with 4 tabs + More for trainees', () => {
    localStorage.setItem('pin_attendance_default', 'false');
    try {
      render(
        <MemoryRouter initialEntries={['/trainee/applications']}>
          <DashboardLayout title="Applications">
            <div>Content</div>
          </DashboardLayout>
        </MemoryRouter>
      );

      expect(screen.queryByRole('button', { name: 'nav.openNavMenuAria' })).toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();

      const bottomNav = screen.getByRole('navigation', { name: 'nav.mobileNavAria' });
      expect(bottomNav.className).toContain('lg:hidden');
      expect(bottomNav.className).not.toContain('md:hidden');

      expect(within(bottomNav).getByRole('link', { name: 'nav.dashboard' })).toBeTruthy();
      expect(within(bottomNav).getByRole('link', { name: 'nav.programs' })).toBeTruthy();
      expect(within(bottomNav).getByRole('link', { name: 'nav.applications' })).toBeTruthy();
      expect(within(bottomNav).getByRole('link', { name: 'nav.messenger' })).toBeTruthy();
      expect(within(bottomNav).getByRole('button', { name: 'nav.moreOptionsAria' })).toBeTruthy();
      expect(within(bottomNav).queryByRole('link', { name: 'nav.profile' })).toBeNull();
    } finally {
      localStorage.removeItem('pin_attendance_default');
    }
  });

  it('auto-opens Settings group in trainee sidebar on /trainee/profile with Profile and Preferences inside it', () => {
    render(
      <MemoryRouter initialEntries={['/trainee/profile']}>
        <DashboardLayout title="Profile">
          <div>Content</div>
        </DashboardLayout>
      </MemoryRouter>
    );

    const mainNav = screen.getByRole('navigation', { name: 'nav.mainNavAria' });
    const profileLink = within(mainNav).getByRole('link', { name: 'nav.profile' });
    const preferencesLink = within(mainNav).getByRole('link', { name: 'nav.preferences' });

    expect(profileLink).toBeTruthy();
    expect(preferencesLink).toBeTruthy();
    expect(profileLink.getAttribute('href')).toBe('/trainee/profile');
    expect(preferencesLink.getAttribute('href')).toBe('/settings');

    const topLevelLinks = Array.from(mainNav.querySelectorAll(':scope > ul > li > a'));
    expect(topLevelLinks.some((el) => el.getAttribute('href') === '/trainee/profile')).toBe(false);
  });
});
