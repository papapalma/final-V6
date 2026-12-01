import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DashboardLayout from './DashboardLayout';

const mockUserState: {
  user: {
    id: string;
    name: string;
    displayName?: string;
    role: string;
    avatar?: string;
    tenantName?: string;
  };
} = {
  user: {
    id: 'trainee-1',
    name: 'Renqa123',
    displayName: 'Karen Reyes',
    role: 'trainee',
    avatar: '/uploads/11111111-1111-1111-1111-111111111111/images/trainees/karen.jpg',
    tenantName: 'Bongabong Manpower Development Center',
  },
};

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: mockUserState.user,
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

describe('DashboardLayout navigation and profile menu', () => {
  beforeEach(() => {
    mockUserState.user = {
      id: 'trainee-1',
      name: 'Renqa123',
      displayName: 'Karen Reyes',
      role: 'trainee',
      avatar: '/uploads/11111111-1111-1111-1111-111111111111/images/trainees/karen.jpg',
      tenantName: 'Bongabong Manpower Development Center',
    };
  });

  it('renders standalone Settings in trainee mobile bottom nav without Messenger, Profile, or More when Attendance is unpinned', () => {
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
      expect(bottomNav.className).toContain('ds-bottom-nav');

      expect(within(bottomNav).getByRole('link', { name: 'nav.dashboard' })).toBeTruthy();
      expect(within(bottomNav).getByRole('link', { name: 'nav.programs' })).toBeTruthy();
      const appsLink = within(bottomNav).getByRole('link', { name: 'nav.applications' });
      expect(appsLink.getAttribute('aria-current')).toBe('page');
      const settingsLink = within(bottomNav).getByRole('link', { name: 'nav.settings' });
      expect(settingsLink.getAttribute('href')).toBe('/settings');

      expect(within(bottomNav).queryByRole('link', { name: 'nav.messenger' })).toBeNull();
      expect(within(bottomNav).queryByRole('link', { name: 'nav.profile' })).toBeNull();
      expect(within(bottomNav).queryByRole('button', { name: 'nav.moreOptionsAria' })).toBeNull();
    } finally {
      localStorage.removeItem('pin_attendance_default');
    }
  });

  it('keeps Settings standalone as the 5th mobile tab when Attendance is pinned', () => {
    localStorage.setItem('pin_attendance_default', 'true');
    try {
      render(
        <MemoryRouter initialEntries={['/trainee/dashboard']}>
          <DashboardLayout title="Dashboard">
            <div>Content</div>
          </DashboardLayout>
        </MemoryRouter>
      );

      const bottomNav = screen.getByRole('navigation', { name: 'nav.mobileNavAria' });
      expect(within(bottomNav).getByRole('link', { name: 'nav.dashboard' })).toBeTruthy();
      expect(within(bottomNav).getByRole('link', { name: 'Attendance' })).toBeTruthy();
      expect(within(bottomNav).getByRole('link', { name: 'nav.programs' })).toBeTruthy();
      expect(within(bottomNav).getByRole('link', { name: 'nav.applications' })).toBeTruthy();
      expect(within(bottomNav).getByRole('link', { name: 'nav.settings' }).getAttribute('href')).toBe('/settings');

      expect(within(bottomNav).queryByRole('button', { name: 'nav.moreOptionsAria' })).toBeNull();
      expect(within(bottomNav).queryByRole('link', { name: 'nav.messenger' })).toBeNull();
      expect(within(bottomNav).queryByRole('link', { name: 'nav.profile' })).toBeNull();
    } finally {
      localStorage.removeItem('pin_attendance_default');
    }
  });

  it('places Profile in the top-right account menu for trainees, omits duplicate Settings, and displays real name & initials', () => {
    render(
      <MemoryRouter initialEntries={['/trainee/dashboard']}>
        <DashboardLayout title="Dashboard">
          <div>Content</div>
        </DashboardLayout>
      </MemoryRouter>
    );

    const accountBtn = screen.getByRole('button', { name: 'nav.openAccountMenuAria' });
    expect(accountBtn.className).toContain('size-11');
    expect(within(accountBtn).getByText('KR')).toBeTruthy();

    // Open Radix dropdown menu via pointerDown + click
    fireEvent.pointerDown(accountBtn, { button: 0, ctrlKey: false });
    fireEvent.click(accountBtn);

    const menu = screen.getByRole('menu');
    expect(within(menu).getByText('Karen Reyes')).toBeTruthy();
    expect(within(menu).queryByText('Renqa123')).toBeNull();

    const profileItem = within(menu).getByRole('menuitem', { name: 'nav.profile' });
    expect(profileItem.getAttribute('href')).toBe('/trainee/profile');
    expect(within(menu).queryByRole('menuitem', { name: 'nav.settings' })).toBeNull();
  });

  it('keeps desktop trainee sidebar unchanged with Messenger and Settings group (Profile + Preferences)', () => {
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
    const messengerLink = within(mainNav).getByRole('link', { name: 'nav.messenger' });

    expect(profileLink.getAttribute('href')).toBe('/trainee/profile');
    expect(preferencesLink.getAttribute('href')).toBe('/settings');
    expect(messengerLink.getAttribute('href')).toBe('/messages');

    const topLevelLinks = Array.from(mainNav.querySelectorAll(':scope > ul > li > a'));
    expect(topLevelLinks.some((el) => el.getAttribute('href') === '/trainee/profile')).toBe(false);
  });

  it('renders the resolved profile photo image in the top bar and sidebar avatars', async () => {
    const OriginalImage = window.Image;
    class LoadedImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      private _src = '';
      set src(value: string) {
        this._src = value;
        queueMicrotask(() => this.onload?.());
      }
      get src() {
        return this._src;
      }
      addEventListener(event: string, cb: () => void) {
        if (event === 'load') this.onload = cb;
      }
      removeEventListener() {}
    }
    // @ts-expect-error test image shim for Radix AvatarImage
    window.Image = LoadedImage;

    try {
      render(
        <MemoryRouter initialEntries={['/trainee/dashboard']}>
          <DashboardLayout title="Dashboard">
            <div>Content</div>
          </DashboardLayout>
        </MemoryRouter>
      );

      const images = await screen.findAllByAltText('Karen Reyes');
      expect(images.length).toBeGreaterThanOrEqual(2);
      for (const img of images) {
        expect(img.getAttribute('src')).toContain('/files/11111111-1111-1111-1111-111111111111/images/trainees/karen.jpg');
      }
    } finally {
      window.Image = OriginalImage;
    }
  });

  it('keeps Settings (not Profile) in the mobile top account menu for non-trainee roles', () => {
    mockUserState.user = {
      id: 'admin-1',
      name: 'admin_user',
      displayName: 'Maria Clara',
      role: 'local_admin',
      tenantName: 'Bongabong Manpower Development Center',
    };

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <DashboardLayout title="Dashboard">
          <div>Content</div>
        </DashboardLayout>
      </MemoryRouter>
    );

    const accountBtn = screen.getByRole('button', { name: 'nav.openAccountMenuAria' });
    fireEvent.pointerDown(accountBtn, { button: 0, ctrlKey: false });
    fireEvent.click(accountBtn);

    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'nav.settings' }).getAttribute('href')).toBe('/settings');
    expect(within(menu).queryByRole('menuitem', { name: 'nav.profile' })).toBeNull();
  });
});
