/**
 * Regression Tests: Post-Registration Login Password Caret & Mobile Gmail OTP Flow
 *
 * Verifies:
 * 1. Typing in LoginModal password preserves exact forward order (never reversed)
 *    and toggling visibility preserves value without clearing/reversing.
 * 2. LoginModal pre-fills Email (not username), clears pre-fill on close, and
 *    surfaces real backend 403 pending-approval errors instead of "Invalid email or password".
 * 3. RegistrationModal Step 8 passes tenantId on send-code, fires verifyCode once
 *    upon 6-digit completion (no infinite loop across countdown ticks), and hands
 *    off form.email cleanly after registration submit.
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import LoginModal from '../LoginModal';
import RegistrationModal from '../RegistrationModal';

beforeAll(() => {
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = vi.fn();
  }
  if (!HTMLElement.prototype.hasPointerCapture) {
    HTMLElement.prototype.hasPointerCapture = vi.fn().mockReturnValue(false);
  }
  if (!HTMLElement.prototype.releasePointerCapture) {
    HTMLElement.prototype.releasePointerCapture = vi.fn();
  }
});

const mockLogin = vi.fn();
const mockGetLastLoginError = vi.fn();
const mockSendVerificationCode = vi.fn();
const mockVerifyCode = vi.fn();
const mockSubmitRegistration = vi.fn();

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    login: mockLogin,
    selectTenant: vi.fn(),
    isAuthenticated: false,
    user: null,
    getLastLoginError: mockGetLastLoginError,
  }),
}));

vi.mock('../../services/verificationService', () => ({
  verificationService: {
    sendVerificationCode: (...args: any[]) => mockSendVerificationCode(...args),
    verifyCode: (...args: any[]) => mockVerifyCode(...args),
  },
}));

vi.mock('../../services/registrationService', () => ({
  default: {
    submitRegistration: (...args: any[]) => mockSubmitRegistration(...args),
  },
}));

vi.mock('../../services/programService', () => ({
  default: {
    getPrograms: vi.fn().mockResolvedValue([
      {
        id: 'prog-1',
        name: 'Welding NC II',
        description: 'Hands-on training',
        start_date: '2026-06-01',
        end_date: '2026-08-01',
        status: 'active',
      },
    ]),
  },
}));

vi.mock('../../services/tenantService', () => ({
  default: {
    getActiveTenants: vi.fn().mockResolvedValue([
      { id: 'tenant-1', name: 'BMDC Main Campus' },
    ]),
  },
}));

vi.mock('../../services/api', () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: [] }),
    post: vi.fn().mockResolvedValue({ data: {} }),
  },
  getFileUrl: (p: string) => p || '',
}));

vi.mock('../../contexts/BrandingContext', () => ({
  useBranding: () => ({
    logoUrl: null,
    companyName: 'BMDC',
    tagline: 'Training Center',
    isLoaded: true,
    refreshBranding: vi.fn(),
    applyBrandingContent: vi.fn(),
  }),
  getBrandInitials: () => 'BMDC',
}));

vi.mock('../ui/select', () => {
  const React = require('react');
  const SelectContext = React.createContext({
    value: '',
    onValueChange: (_v: string) => {},
  });
  return {
    Select: ({ value, onValueChange, children }: any) =>
      React.createElement(
        SelectContext.Provider,
        { value: { value: value || '', onValueChange: onValueChange || (() => {}) } },
        React.createElement('div', { 'data-mock-select': 'true' }, children)
      ),
    SelectTrigger: ({ children, ...props }: any) =>
      React.createElement('button', { type: 'button', role: 'combobox', ...props }, children),
    SelectValue: ({ placeholder }: any) => {
      const ctx = React.useContext(SelectContext);
      return React.createElement('span', null, ctx.value || placeholder || '');
    },
    SelectContent: ({ children }: any) => React.createElement('div', null, children),
    SelectItem: ({ value, children }: any) => {
      const ctx = React.useContext(SelectContext);
      return React.createElement(
        'button',
        {
          type: 'button',
          role: 'option',
          'data-select-value': value,
          onClick: () => ctx.onValueChange(value),
        },
        children
      );
    },
  };
});

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}));

describe('LoginModal — Password Caret Integrity, Pre-Fill & Real Error Surfacing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetLastLoginError.mockReturnValue(null);
  });

  it('types password in strict forward LTR order and submits exact password even after toggling visibility', async () => {
    const user = userEvent.setup();
    mockLogin.mockResolvedValue(true);

    render(
      <MemoryRouter>
        <LoginModal
          open={true}
          onOpenChange={vi.fn()}
          preFilledEmail="trainee@gmail.com"
          onClearPreFill={vi.fn()}
        />
      </MemoryRouter>
    );

    const emailInput = screen.getByLabelText(/Email Address/i) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(/^Password$/i) as HTMLInputElement;

    expect(emailInput.value).toBe('trainee@gmail.com');
    expect(passwordInput).toHaveAttribute('dir', 'ltr');
    expect(passwordInput).toHaveAttribute('autocomplete', 'current-password');
    expect(passwordInput.id).toBe('login-password');

    await user.type(passwordInput, 'MyPass123!');
    expect(passwordInput.value).toBe('MyPass123!');

    // Toggle visibility to text and back to password
    const toggleBtn = screen.getByRole('button', { name: /Show password/i });
    await user.click(toggleBtn);
    expect(passwordInput.type).toBe('text');
    expect(passwordInput.value).toBe('MyPass123!');

    await user.click(screen.getByRole('button', { name: /Sign In/i }));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('trainee@gmail.com', 'MyPass123!');
    });
  });

  it('displays the real backend 403 pending-approval error instead of generic invalid credentials', async () => {
    const user = userEvent.setup();
    const pendingMsg =
      'Your registration is pending administrator approval. You will be able to log in once your account has been approved.';
    mockLogin.mockResolvedValue(false);
    mockGetLastLoginError.mockReturnValue(pendingMsg);

    render(
      <MemoryRouter>
        <LoginModal
          open={true}
          onOpenChange={vi.fn()}
          preFilledEmail="newuser@gmail.com"
        />
      </MemoryRouter>
    );

    const passwordInput = screen.getByLabelText(/^Password$/i);
    await user.type(passwordInput, 'ValidPass1!');
    await user.click(screen.getByRole('button', { name: /Sign In/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(pendingMsg);
    });
  });

  it('calls onClearPreFill when modal closes so stale pre-filled emails never persist', async () => {
    const user = userEvent.setup();
    const onClearPreFill = vi.fn();
    const onOpenChange = vi.fn();

    render(
      <MemoryRouter>
        <LoginModal
          open={true}
          onOpenChange={onOpenChange}
          preFilledEmail="fresh@gmail.com"
          onClearPreFill={onClearPreFill}
        />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('button', { name: /Close/i }));

    expect(onClearPreFill).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('RegistrationModal — Gmail OTP Stability & Clean Email Handoff', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendVerificationCode.mockResolvedValue({ success: true, message: 'Code sent' });
    mockVerifyCode.mockResolvedValue({ success: true, message: 'Verified' });
    mockSubmitRegistration.mockResolvedValue({ id: 'trainee-1', upload_token: 'tok-1' });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses unique register-* IDs and LTR new-password attributes on Step 1', () => {
    render(<RegistrationModal open={true} onOpenChange={vi.fn()} />);

    const emailInput = screen.getByLabelText(/Email Address/i);
    const passwordInput = screen.getByLabelText(/^Password \*/i);
    const confirmInput = screen.getByLabelText(/Confirm Password/i);

    expect(emailInput.id).toBe('register-email');
    expect(passwordInput.id).toBe('register-password');
    expect(confirmInput.id).toBe('register-confirm-password');
    expect(passwordInput).toHaveAttribute('dir', 'ltr');
    expect(passwordInput).toHaveAttribute('autocomplete', 'new-password');
  });

  it('verifies Step 8 Gmail OTP once without looping and passes form.email (not username) on handoff', async () => {
    const onRegistrationComplete = vi.fn();

    const { baseElement } = render(
      <RegistrationModal
        open={true}
        onOpenChange={vi.fn()}
        onRegistrationComplete={onRegistrationComplete}
        initialTenantId="tenant-1"
        initialProgramId="prog-1"
      />
    );

    // Step 1: Account
    fireEvent.change(screen.getByLabelText(/Username/i), { target: { value: 'juan_dc' } });
    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'juan@gmail.com' } });
    fireEvent.change(screen.getByLabelText(/^Password \*/i), { target: { value: 'Strong123' } });
    fireEvent.change(screen.getByLabelText(/Confirm Password/i), { target: { value: 'Strong123' } });
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));

    // Step 2: Personal
    await waitFor(() => expect(screen.getByText('Step 2 of 8')).toBeInTheDocument());
    fireEvent.change(screen.getByPlaceholderText('Juan'), { target: { value: 'Juan' } });
    fireEvent.change(screen.getByPlaceholderText('Dela Cruz'), { target: { value: 'Dela Cruz' } });
    fireEvent.change(screen.getByPlaceholderText('09XX-XXX-XXXX'), { target: { value: '09171234567' } });
    const dateInput = baseElement.querySelector('input[type="date"]') as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: '2000-01-15' } });
    fireEvent.change(screen.getByPlaceholderText('City/Municipality'), { target: { value: 'Bongabong' } });
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));

    // Step 3: Address
    await waitFor(() => expect(screen.getByText('Step 3 of 8')).toBeInTheDocument());
    fireEvent.change(screen.getByPlaceholderText('e.g. Laguna'), { target: { value: 'Oriental Mindoro' } });
    fireEvent.change(screen.getByPlaceholderText('e.g. Calamba'), { target: { value: 'Bongabong' } });
    fireEvent.change(screen.getByPlaceholderText('e.g. Brgy. Uno'), { target: { value: 'Poblacion' } });
    fireEvent.change(screen.getByPlaceholderText('House No. / Street Name'), { target: { value: '123 Main St' } });
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));

    // Step 4: Background
    await waitFor(() => expect(screen.getByText('Step 4 of 8')).toBeInTheDocument());
    fireEvent.change(screen.getByPlaceholderText('2024'), { target: { value: '2024' } });
    fireEvent.change(screen.getByPlaceholderText(/BSIT/i), { target: { value: 'BSIT' } });

    // Select comboboxes (Educational Attainment, Classification, Employment Status)
    const selectWrappers = baseElement.querySelectorAll('[data-mock-select="true"]');
    expect(selectWrappers.length).toBeGreaterThanOrEqual(3);
    fireEvent.click(selectWrappers[0].querySelector('[data-select-value="College"]')!);
    fireEvent.click(selectWrappers[1].querySelector('[data-select-value="Student"]')!);
    fireEvent.click(selectWrappers[2].querySelector('[data-select-value="Unemployed"]')!);
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));

    // Step 5: Tenant (pre-selected via initialTenantId)
    await waitFor(() => expect(screen.getByText('Step 5 of 8')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));

    // Step 6: Requirements (empty list mocked -> passes)
    await waitFor(() => expect(screen.getByText('Step 6 of 8')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));

    // Step 7: Program (pre-selected via initialProgramId)
    await waitFor(() => expect(screen.getByText('Step 7 of 8')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));

    // Step 8: Email Verification
    await waitFor(() => expect(screen.getByText('Step 8 of 8')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Send Verification Code/i }));

    await waitFor(() => {
      expect(mockSendVerificationCode).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'juan@gmail.com',
          tenantId: 'tenant-1',
          registrationContext: true,
        })
      );
    });

    // Enter 6-digit OTP into single native input
    const otpInput = await screen.findByRole('textbox', { name: /6-digit verification code/i });
    fireEvent.change(otpInput, { target: { value: '482910' } });

    await waitFor(() => {
      expect(mockVerifyCode).toHaveBeenCalledTimes(1);
      expect(mockVerifyCode).toHaveBeenCalledWith('juan@gmail.com', '482910');
    });

    // Submit registration
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Submit Registration/i })).not.toBeDisabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit Registration/i }));

    // Confirmation screen appears with manual "Continue to Sign In" button
    const continueBtn = await screen.findByRole('button', { name: /Continue to Sign In/i });
    expect(continueBtn).toBeInTheDocument();
    fireEvent.click(continueBtn);

    // Must pass form.email ("juan@gmail.com"), NOT form.username ("juan_dc")
    expect(onRegistrationComplete).toHaveBeenCalledTimes(1);
    expect(onRegistrationComplete).toHaveBeenCalledWith('juan@gmail.com');
  });
});
