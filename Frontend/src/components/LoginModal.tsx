import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth, TenantSelectionRequired } from '../contexts/AuthContext';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Badge } from './ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Eye, EyeOff, Building2, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { UserRole } from '../utils/roles';
import authService from '../services/authService';
import { BrandLogo } from './BrandLogo';
import { verificationService } from '../services/verificationService';
import { OTPInput } from './auth/OTPInput';
import { OTPVerificationStep } from './auth/OTPVerificationStep';
import { getRememberMePreference } from '../utils/authStorage';

interface LoginModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSwitchToSignup?: () => void;
  preFilledEmail?: string;
  onClearPreFill?: () => void;
  /** @deprecated Use preFilledEmail instead */
  preFilledUsername?: string;
}

/** Determine the correct post-login route for a given role. */
function getDashboardRoute(role: UserRole | string): string {
  switch (role) {
    case 'super_admin':  return '/super-admin';
    case 'trainee':      return '/trainee/dashboard';
    default:             return '/dashboard';
  }
}

export default function LoginModal({
  open,
  onOpenChange,
  onSwitchToSignup,
  preFilledEmail,
  onClearPreFill,
  preFilledUsername,
}: LoginModalProps) {
  const navigate = useNavigate();
  const { login, selectTenant, isAuthenticated, user, getLastLoginError } = useAuth();
  const resolvedPreFillEmail = preFilledEmail || preFilledUsername || '';

  // ── Credentials step ─────────────────────────────────────────────────────
  const [email, setEmail]               = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe]     = useState<boolean>(() => getRememberMePreference());
  const [loading, setLoading]           = useState(false);
  const [loginError, setLoginError]     = useState<string | null>(null);
  // Uncontrolled ref-backed login password input prevents mobile IME caret-to-0 resets inside Radix Portals
  const loginPasswordRef                = useRef<HTMLInputElement>(null);
  const [formResetKey, setFormResetKey] = useState(0);
  const wasOpenRef                      = useRef(false);
  const forgotNewPasswordRef            = useRef<HTMLInputElement>(null);
  const forgotConfirmPasswordRef        = useRef<HTMLInputElement>(null);

  const toggleVisibilityPreserveCaret = (
    inputRef: React.RefObject<HTMLInputElement | null>,
    setter: React.Dispatch<React.SetStateAction<boolean>>
  ) => {
    const el = inputRef.current;
    const selStart = el?.selectionStart ?? null;
    const selEnd = el?.selectionEnd ?? null;
    const wasFocused = typeof document !== 'undefined' && document.activeElement === el;

    setter((prev) => !prev);

    if (wasFocused && el) {
      requestAnimationFrame(() => {
        const target = inputRef.current;
        if (!target) return;
        const pos = selStart ?? target.value.length;
        const end = selEnd ?? pos;
        try {
          target.focus({ preventScroll: true });
          target.setSelectionRange(pos, end);
        } catch {
          // Ignore selection errors in environments without setSelectionRange support
        }
      });
    }
  };

  // ── Forgot Password step ─────────────────────────────────────────────────
  const [forgotPasswordStep, setForgotPasswordStep] = useState(false);
  const [forgotEmail, setForgotEmail]               = useState('');
  const [forgotOTP, setForgotOTP]                   = useState('');
  const [resetToken, setResetToken]                 = useState('');
  const [newPassword, setNewPassword]               = useState('');
  const [confirmPassword, setConfirmPassword]       = useState('');
  const [showNewPassword, setShowNewPassword]       = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [forgotPasswordStep1, setForgotPasswordStep1] = useState(true);  // Email entry
  const [forgotPasswordStep2, setForgotPasswordStep2] = useState(false); // OTP verification
  const [forgotPasswordStep3, setForgotPasswordStep3] = useState(false); // New password
  const [forgotOTPSent, setForgotOTPSent]           = useState(false);
  const [forgotPasswordLoading, setForgotPasswordLoading] = useState(false);
  const [forgotPasswordError, setForgotPasswordError] = useState<string | null>(null);
  const [forgotPasswordResendCountdown, setForgotPasswordResendCountdown] = useState(0);
  const [canResendForgotPassword, setCanResendForgotPassword] = useState(true);

  // ── Tenant selection step ────────────────────────────────────────────────
  const [tenantStep, setTenantStep]         = useState(false);
  const [pendingSelection, setPendingSelection] =
    useState<TenantSelectionRequired | null>(null);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [selectingTenant, setSelectingTenant]   = useState(false);

  // ── 2FA verification step ────────────────────────────────────────────────
  const [twoFAStep, setTwoFAStep]           = useState(false);
  const [twoFAEmail, setTwoFAEmail]         = useState('');
  const [codeSent, setCodeSent]             = useState(false);
  const [codeVerified, setCodeVerified]     = useState(false);
  const [verificationCode, setVerificationCode] = useState('');
  const [verifyingCode, setVerifyingCode]   = useState(false);
  const [twoFAError, setTwoFAError]         = useState<string | null>(null);
  const [resendCountdown, setResendCountdown] = useState(0);
  const [canResend, setCanResend]           = useState(true);
  const [loginResponse, setLoginResponse]   = useState<any>(null);

  // ── Calculate current step number ──────────────────────────────────────────
  // For multi-tenant: Step 1 (Credentials) → Step 2 (Tenant) → Step 3 (2FA)
  // For single-tenant: Step 1 (Credentials) → Step 2 (2FA)
  const isMultiTenantContext = tenantStep && pendingSelection;
  const totalSteps = isMultiTenantContext ? 3 : 2;
  const currentStep = twoFAStep ? totalSteps : (tenantStep ? 2 : 1);

  // Pre-fill email once when modal transitions from closed -> open after registration
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      if (resolvedPreFillEmail) {
        setEmail(resolvedPreFillEmail);
      }
      setLoginError(null);
    }
    wasOpenRef.current = open;
  }, [open, resolvedPreFillEmail]);

  // When already authenticated, close and go to the right dashboard
  useEffect(() => {
    if (isAuthenticated && user) {
      onOpenChange(false);
      // Check if there's a program_id from a shared link
      const programId = localStorage.getItem('selected_program_id');
      console.log('[LoginModal] Authenticated, programId from localStorage:', programId);

      if (programId) {
        if (user.role === 'trainee') {
          navigate(`/programs/${programId}/enroll`);
        } else {
          localStorage.removeItem('selected_program_id');
          localStorage.removeItem('selected_program_tenant_id');
          navigate(`/programs/${programId}`);
        }
      } else {
        // Normal dashboard redirect
        navigate(getDashboardRoute(user.role));
      }
    }
  }, [isAuthenticated, user, navigate, onOpenChange]);

  // Cleanup countdown timer on unmount or when 2FA step changes
  useEffect(() => {
    if (!twoFAStep || canResend) {
      return; // No timer running
    }

    const timer = setInterval(() => {
      setResendCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setCanResend(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [twoFAStep, canResend]);

  // Forgot password countdown timer
  useEffect(() => {
    if (!forgotPasswordStep || !forgotPasswordStep2 || canResendForgotPassword) {
      return;
    }

    const timer = setInterval(() => {
      setForgotPasswordResendCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setCanResendForgotPassword(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [forgotPasswordStep, forgotPasswordStep2, canResendForgotPassword]);

  const resetState = () => {
    setEmail('');
    setLoginError(null);
    setShowPassword(false);
    if (loginPasswordRef.current) {
      loginPasswordRef.current.value = '';
    }
    setFormResetKey((k) => k + 1);
    setTenantStep(false);
    setPendingSelection(null);
    setSelectedTenantId('');
    // Reset 2FA state
    setTwoFAStep(false);
    setTwoFAEmail('');
    setCodeSent(false);
    setCodeVerified(false);
    setVerificationCode('');
    setVerifyingCode(false);
    setTwoFAError(null);
    setResendCountdown(0);
    setCanResend(true);
    setLoginResponse(null);
    // Reset forgot password state
    setForgotPasswordStep(false);
    setForgotPasswordStep1(true);
    setForgotPasswordStep2(false);
    setForgotPasswordStep3(false);
    setForgotEmail('');
    setForgotOTP('');
    setResetToken('');
    setNewPassword('');
    setConfirmPassword('');
    setForgotOTPSent(false);
    setForgotPasswordError(null);
    setForgotPasswordResendCountdown(0);
    setCanResendForgotPassword(true);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetState();
      onClearPreFill?.();
    }
    onOpenChange(nextOpen);
  };

  // ── Step 1: credential submit ─────────────────────────────────────────────
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const submittedPassword = loginPasswordRef.current?.value ?? '';
    setLoginError(null);
    setLoading(true);

    try {
      const result = await login(email.trim(), submittedPassword, rememberMe);

      if (result === false) {
        const errorMessage = getLastLoginError?.() || 'Invalid email or password';
        setLoginError(errorMessage);
        toast.error(errorMessage);
        return;
      }

      // Multi-tenant selection required
      if (typeof result === 'object' && 'requiresTenantSelection' in result && result.requiresTenantSelection) {
        setPendingSelection(result as TenantSelectionRequired);
        setSelectedTenantId(
          result.tenants.find((t) => t.is_primary)?.id ?? result.tenants[0]?.id ?? ''
        );
        setTenantStep(true);
        return;
      }

      // Single-tenant login successful (result === true)
      // Complete login immediately (no 2FA required)
      await handleLoginSuccess(email);
    } catch {
      const fallbackMsg = 'Login failed. Please try again.';
      setLoginError(fallbackMsg);
      toast.error(fallbackMsg);
    } finally {
      setLoading(false);
    }
  };

  // ── Step 1.5: Login success handler - skip 2FA ────────────────────
  const handleLoginSuccess = async (_userEmail: string, _isVerified?: boolean, _userRole?: string) => {
    // Email verification is only required during signup, not during login
    // Complete login immediately without any 2FA/verification step
    onClearPreFill?.();
    onOpenChange(false);
    resetState();
    return;
  };

  // ── Step 2: tenant select submit ──────────────────────────────────────────
  const handleSelectTenant = async () => {
    if (!pendingSelection || !selectedTenantId) return;
    setSelectingTenant(true);

    try {
      const ok = await selectTenant(pendingSelection.selectionToken, selectedTenantId, rememberMe);
      if (ok) {
        // Tenant selected successfully - complete login (no 2FA required)
        onOpenChange(false);
        resetState();
      } else {
        toast.error('Tenant selection failed. Please log in again.');
        resetState();
      }
    } catch {
      toast.error('An error occurred. Please try again.');
      resetState();
    } finally {
      setSelectingTenant(false);
    }
  };

  // ── Step 3: 2FA - Send code ──────────────────────────────────────────────────
  const handleSend2FACode = async (userEmail: string) => {
    try {
      setCodeSent(false);
      setTwoFAError(null);
      
      // Call verification service to send OTP
      const response = await verificationService.sendVerificationCode({
        email: userEmail,
        method: 'email',
      });

      if (response.success) {
        setCodeSent(true);
        toast.success(`Code sent to ${userEmail}`);
      } else {
        setTwoFAError(response.message || 'Failed to send verification code');
      }
    } catch (error) {
      console.error('Error sending 2FA code:', error);
      setTwoFAError('Failed to send code. Please try again.');
    }
  };

  // ── Step 3: 2FA - Resend code with countdown ─────────────────────────────────
  const handleResend2FACode = async () => {
    if (!canResend) return;

    try {
      setTwoFAError(null);
      setCanResend(false);
      setResendCountdown(60);

      // Call verification service to resend OTP
      const response = await verificationService.sendVerificationCode({
        email: twoFAEmail,
        method: 'email',
      });

      if (response.success) {
        toast.success('Code resent successfully');
        
        // Start countdown timer
        const timer = setInterval(() => {
          setResendCountdown((prev) => {
            if (prev <= 1) {
              clearInterval(timer);
              setCanResend(true);
              return 0;
            }
            return prev - 1;
          });
        }, 1000);
      } else {
        setTwoFAError(response.message || 'Failed to resend code');
        setCanResend(true);
      }
    } catch (error) {
      console.error('Error resending 2FA code:', error);
      setTwoFAError('Failed to resend code. Please try again.');
      setCanResend(true);
    }
  };

  // ── Step 3: 2FA - Verify code ────────────────────────────────────────────────
  const handleVerify2FACode = async (code: string) => {
    try {
      setVerifyingCode(true);
      setTwoFAError(null);

      // Call verification service to verify OTP
      const response = await verificationService.verifyCode(twoFAEmail, code);

      if (response.success) {
        setCodeVerified(true);
        toast.success('Email verified successfully!');
        
        // Close modal and navigate to dashboard
        setTimeout(() => {
          onOpenChange(false);
          // Navigation handled by isAuthenticated useEffect
        }, 500);
      } else {
        setTwoFAError(response.message || 'Invalid verification code');
        setVerificationCode('');
      }
    } catch (error) {
      console.error('Error verifying 2FA code:', error);
      setTwoFAError('Verification failed. Please try again.');
      setVerificationCode('');
    } finally {
      setVerifyingCode(false);
    }
  };

  // ── Forgot Password - Step 1: Send OTP ───────────────────────────────────────
  const handleForgotPasswordRequest = async () => {
    setForgotPasswordError(null);
    setForgotPasswordLoading(true);

    try {
      const result = await authService.requestPasswordReset(forgotEmail);
      if (result?.success) {
        setForgotOTPSent(true);
        setForgotPasswordStep1(false);
        setForgotPasswordStep2(true);
        toast.success(result.message || 'Reset code sent to your email');
        setCanResendForgotPassword(false);
        setForgotPasswordResendCountdown(60);
      } else {
        const errorMsg = (result as any)?.error || (result as any)?.message || 'Failed to send reset code. Please try again.';
        setForgotPasswordError(errorMsg);
        toast.error(errorMsg);
      }
    } catch (error: any) {
      const errorMsg = error?.response?.data?.error || error?.response?.data?.message || error?.message || 'Failed to send reset code. Please try again.';
      setForgotPasswordError(errorMsg);
      toast.error(errorMsg);
    } finally {
      setForgotPasswordLoading(false);
    }
  };

  // ── Forgot Password - Step 2: Verify OTP ─────────────────────────────────────
  const handleForgotPasswordVerifyOTP = async () => {
    setForgotPasswordError(null);
    setForgotPasswordLoading(true);

    try {
      const result = await authService.verifyPasswordResetOTP(forgotEmail, forgotOTP);
      const token = result?.resetToken || (result as any)?.data?.resetToken;
      if (result?.success && token) {
        setResetToken(token);
        setForgotPasswordStep2(false);
        setForgotPasswordStep3(true);
        toast.success('OTP verified successfully');
      } else {
        const errorMsg = (result as any)?.error || (result as any)?.message || 'Invalid OTP. Please try again.';
        setForgotPasswordError(errorMsg);
        toast.error(errorMsg);
      }
    } catch (error: any) {
      const errorMsg = error?.response?.data?.error || error?.response?.data?.message || error?.message || 'Invalid OTP. Please try again.';
      setForgotPasswordError(errorMsg);
      toast.error(errorMsg);
    } finally {
      setForgotPasswordLoading(false);
    }
  };

  // ── Forgot Password - Step 3: Reset Password ─────────────────────────────────
  const handleForgotPasswordComplete = async () => {
    setForgotPasswordError(null);

    // Validate passwords (8+ characters, uppercase, lowercase, number, special character)
    if (newPassword !== confirmPassword) {
      setForgotPasswordError('Passwords do not match');
      return;
    }

    if (newPassword.length < 8) {
      setForgotPasswordError('Password must be at least 8 characters');
      return;
    }

    if (!/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/[0-9]/.test(newPassword) || !/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(newPassword)) {
      setForgotPasswordError('Password must contain uppercase, lowercase, numbers, and a special character');
      return;
    }

    setForgotPasswordLoading(true);

    try {
      const result = await authService.resetPassword({
        email: forgotEmail,
        otp: forgotOTP,
        newPassword,
        resetToken,
      });

      if (result?.success) {
        toast.success('Password reset successfully! You can now log in with your new password.');
        resetState();
        setForgotPasswordStep(false);
      } else {
        const errorMsg = (result as any)?.error || (result as any)?.message || 'Failed to reset password. Please try again.';
        setForgotPasswordError(errorMsg);
        toast.error(errorMsg);
      }
    } catch (error: any) {
      const errorMsg = error?.response?.data?.error || error?.response?.data?.message || error?.message || 'Failed to reset password. Please try again.';
      setForgotPasswordError(errorMsg);
      toast.error(errorMsg);
    } finally {
      setForgotPasswordLoading(false);
    }
  };

  // ── Forgot Password - Resend OTP ─────────────────────────────────────────────
  const handleForgotPasswordResendOTP = async () => {
    if (!canResendForgotPassword) return;

    setCanResendForgotPassword(false);
    setForgotPasswordResendCountdown(60);
    setForgotPasswordError(null);

    try {
      await authService.requestPasswordReset(forgotEmail);
      toast.success('Reset code resent to your email');
    } catch (error: any) {
      const errorMsg = error?.response?.data?.error || error?.response?.data?.message || error?.message || 'Failed to resend code. Please try again.';
      setForgotPasswordError(errorMsg);
      setCanResendForgotPassword(true);
      setForgotPasswordResendCountdown(0);
      toast.error(errorMsg);
    }
  };

  // Password requirements calculation for Apple-style real-time validation
  const passwordReqs = {
    minLength: newPassword.length >= 8,
    uppercase: /[A-Z]/.test(newPassword),
    lowercase: /[a-z]/.test(newPassword),
    number: /[0-9]/.test(newPassword),
    special: /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(newPassword),
  };
  const allPasswordReqsMet =
    passwordReqs.minLength &&
    passwordReqs.uppercase &&
    passwordReqs.lowercase &&
    passwordReqs.number &&
    passwordReqs.special;
  const passwordsMatch =
    newPassword.length > 0 &&
    confirmPassword.length > 0 &&
    newPassword === confirmPassword;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="max-w-md max-h-[88vh] sm:max-h-[85vh] overflow-hidden flex flex-col p-0"
        style={{
          width: 'calc(100% - 2rem)',
          maxWidth: '28rem',
        }}
      >

        {/* ── 2FA verification step ── */}
        {twoFAStep ? (
          <div key="view-2fa" className="auth-step-enter flex flex-col flex-1 overflow-hidden">
            <DialogHeader className="px-4 sm:px-6 pt-6 pb-4">
              <div className="mx-auto mb-3 sm:mb-4 flex size-14 sm:size-16 items-center justify-center rounded-2xl bg-primary shadow-lg">
                <span className="text-2xl text-primary-foreground">🔐</span>
              </div>
              <div className="text-center text-sm font-medium text-muted-foreground mb-1">
                Step {currentStep} of {totalSteps}
              </div>
              <DialogTitle className="text-center">Email Verification</DialogTitle>
              <DialogDescription className="text-center">
                This is the final step to secure your account
              </DialogDescription>
            </DialogHeader>

            <div className="flex-1 overflow-y-auto px-4 sm:px-6 pb-6">
              <OTPVerificationStep
                title="Email Verification"
                description="Enter the 6-digit code sent to your email"
                recipientEmail={twoFAEmail}
                codeSent={codeSent}
                codeVerified={codeVerified}
                verificationCode={verificationCode}
                loading={verifyingCode}
                verifying={verifyingCode}
                error={twoFAError || undefined}
                canResend={canResend}
                resendCountdown={resendCountdown}
                onSendCode={() => handleSend2FACode(twoFAEmail)}
                onCodeChange={setVerificationCode}
                onVerifyCode={(code) => handleVerify2FACode(code)}
                onResendCode={handleResend2FACode}
                onBack={resetState}
                showMethodSelection={false}
              />
            </div>
          </div>
        ) : tenantStep && pendingSelection ? (
          /* ── Tenant selection step ── */
          <div key="view-tenant" className="auth-step-enter flex flex-col flex-1 overflow-hidden">
            <DialogHeader className="px-4 sm:px-6 pt-6 pb-4">
              <div className="mx-auto mb-3 sm:mb-4 flex size-14 sm:size-16 items-center justify-center rounded-2xl bg-primary shadow-lg">
                <Building2 className="size-8 text-primary-foreground" />
              </div>
              <div className="text-center text-sm font-medium text-muted-foreground mb-1">
                Step 2 of 3
              </div>
              <DialogTitle className="text-center">Select Organization</DialogTitle>
              <DialogDescription className="text-center">
                Your account belongs to multiple organizations. Choose one to continue.
              </DialogDescription>
            </DialogHeader>

            <div className="flex-1 overflow-y-auto px-4 sm:px-6 pb-4">
              <div className="space-y-2">
                {pendingSelection.tenants.map((tenant) => (
                  <button
                    key={tenant.id}
                    type="button"
                    onClick={() => setSelectedTenantId(tenant.id)}
                    className={`w-full rounded-xl border p-4 text-left transition-colors active:scale-[0.985] ${
                      selectedTenantId === tenant.id
                        ? 'border-primary bg-primary/5'
                        : 'border-border hover:bg-muted'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{tenant.name}</span>
                      {tenant.is_primary && (
                        <Badge variant="secondary" className="text-xs">Primary</Badge>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex gap-3 border-t px-4 sm:px-6 py-4 bg-muted/30">
              <Button
                variant="outline"
                className="flex-1 py-2.5 px-4 active:scale-[0.97]"
                onClick={resetState}
                disabled={selectingTenant}
              >
                Back
              </Button>
              <Button
                className="flex-1 py-2.5 px-4 active:scale-[0.97]"
                onClick={handleSelectTenant}
                disabled={!selectedTenantId || selectingTenant}
              >
                {selectingTenant ? 'Signing in...' : 'Continue'}
              </Button>
            </div>
          </div>
        ) : forgotPasswordStep ? (
          /* ── Forgot Password Flow ── */
          <div key={`view-forgot-${forgotPasswordStep1 ? 1 : forgotPasswordStep2 ? 2 : 3}`} className="auth-step-enter flex flex-col flex-1 overflow-hidden">
            <DialogHeader className="px-4 sm:px-6 pt-6 pb-4">
              <div className="mx-auto mb-4 flex size-14 sm:size-16 items-center justify-center rounded-2xl bg-primary/10 shadow-sm">
                <span className="text-2xl">🔐</span>
              </div>
              <DialogTitle className="text-center">Reset Your Password</DialogTitle>
              <DialogDescription className="text-center">
                {forgotPasswordStep1 && "We'll send a reset code to your email"}
                {forgotPasswordStep2 && "Enter the 6-digit code from your email"}
                {forgotPasswordStep3 && "Create a strong new password"}
              </DialogDescription>
            </DialogHeader>

            <div className="flex-1 overflow-y-auto px-4 sm:px-6 pb-6">
              {forgotPasswordStep1 && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="forgot-email" className="text-sm font-medium">Email Address</Label>
                    <Input
                      id="forgot-email"
                      name="forgotEmail"
                      type="email"
                      dir="ltr"
                      autoComplete="email"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="you@email.com"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      required
                      className="bg-input-background text-base md:text-sm"
                    />
                  </div>
                  {forgotPasswordError && (
                    <div className="p-3 bg-destructive/10 border border-destructive/30 rounded-lg" role="alert">
                      <p className="text-sm text-destructive">{forgotPasswordError}</p>
                    </div>
                  )}
                </div>
              )}

              {forgotPasswordStep2 && (
                <div className="space-y-6">
                  <div className="space-y-3 text-center">
                    <Label className="text-sm font-medium block">Enter 6-Digit Code</Label>
                    <p className="text-xs text-muted-foreground">Check your email for the verification code</p>
                    <OTPInput
                      value={forgotOTP}
                      onChange={(val) => {
                        setForgotOTP(val);
                        setForgotPasswordError(null);
                      }}
                      isLoading={forgotPasswordLoading}
                      error={forgotPasswordError || undefined}
                      autoFocus={false}
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <p className="text-xs text-center text-muted-foreground">
                      Didn't receive the code?
                    </p>
                    <button
                      type="button"
                      onClick={handleForgotPasswordResendOTP}
                      disabled={!canResendForgotPassword || forgotPasswordLoading}
                      className="text-sm font-medium text-primary hover:underline disabled:text-muted-foreground disabled:no-underline transition-colors"
                    >
                      {canResendForgotPassword ? '↻ Resend Code' : `Resend in ${forgotPasswordResendCountdown}s`}
                    </button>
                  </div>
                </div>
              )}

              {forgotPasswordStep3 && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="forgot-new-password" className="text-sm font-medium">New Password</Label>
                    <div className="relative">
                      <Input
                        ref={forgotNewPasswordRef}
                        id="forgot-new-password"
                        name="newPassword"
                        type={showNewPassword ? 'text' : 'password'}
                        dir="ltr"
                        autoComplete="new-password"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="••••••••••••"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        required
                        className="bg-input-background pr-10 text-base md:text-sm"
                      />
                      <button
                        type="button"
                        onPointerDown={(e) => e.preventDefault()}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => toggleVisibilityPreserveCaret(forgotNewPasswordRef, setShowNewPassword)}
                        aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground transition-transform duration-100 active:scale-90"
                      >
                        {showNewPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="forgot-confirm-password" className="text-sm font-medium">Confirm Password</Label>
                    <div className="relative">
                      <Input
                        ref={forgotConfirmPasswordRef}
                        id="forgot-confirm-password"
                        name="confirmNewPassword"
                        type={showConfirmPassword ? 'text' : 'password'}
                        dir="ltr"
                        autoComplete="new-password"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="••••••••••••"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        required
                        className="bg-input-background pr-10 text-base md:text-sm"
                      />
                      <button
                        type="button"
                        onPointerDown={(e) => e.preventDefault()}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => toggleVisibilityPreserveCaret(forgotConfirmPasswordRef, setShowConfirmPassword)}
                        aria-label={showConfirmPassword ? 'Hide confirmation field' : 'Show confirmation field'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground transition-transform duration-100 active:scale-90"
                      >
                        {showConfirmPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    </div>
                    {confirmPassword.length > 0 && (
                      <div className="pt-1">
                        {passwordsMatch ? (
                          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 transition-colors">
                            <span className="inline-flex size-4 items-center justify-center rounded-full bg-emerald-500/20 text-[10px]">✓</span> Passwords match
                          </p>
                        ) : (
                          <p className="text-xs font-medium text-amber-600 dark:text-amber-400 flex items-center gap-1.5 transition-colors">
                            <span className="inline-flex size-4 items-center justify-center rounded-full bg-amber-500/20 text-[10px]">•</span> Passwords do not match yet
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Apple Design Real-time Requirements Indicator */}
                  <div className="bg-muted/40 backdrop-blur-sm border border-border/60 rounded-xl p-3.5 space-y-2.5 transition-all">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-foreground">Password criteria</p>
                      <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full transition-colors ${
                        allPasswordReqsMet 
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold' 
                          : 'text-muted-foreground bg-muted'
                      }`}>
                        {allPasswordReqsMet ? 'All criteria met ✓' : 'Requirements pending'}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                      <div className={`flex items-center gap-1.5 transition-colors duration-150 ${
                        passwordReqs.minLength ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-muted-foreground'
                      }`}>
                        <span className={`size-3.5 rounded-full flex items-center justify-center text-[9px] ${
                          passwordReqs.minLength ? 'bg-emerald-500 text-white font-bold' : 'bg-muted-foreground/20'
                        }`}>
                          {passwordReqs.minLength ? '✓' : '•'}
                        </span>
                        <span>At least 8 characters</span>
                      </div>
                      <div className={`flex items-center gap-1.5 transition-colors duration-150 ${
                        passwordReqs.uppercase ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-muted-foreground'
                      }`}>
                        <span className={`size-3.5 rounded-full flex items-center justify-center text-[9px] ${
                          passwordReqs.uppercase ? 'bg-emerald-500 text-white font-bold' : 'bg-muted-foreground/20'
                        }`}>
                          {passwordReqs.uppercase ? '✓' : '•'}
                        </span>
                        <span>1 uppercase letter (A-Z)</span>
                      </div>
                      <div className={`flex items-center gap-1.5 transition-colors duration-150 ${
                        passwordReqs.lowercase ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-muted-foreground'
                      }`}>
                        <span className={`size-3.5 rounded-full flex items-center justify-center text-[9px] ${
                          passwordReqs.lowercase ? 'bg-emerald-500 text-white font-bold' : 'bg-muted-foreground/20'
                        }`}>
                          {passwordReqs.lowercase ? '✓' : '•'}
                        </span>
                        <span>1 lowercase letter (a-z)</span>
                      </div>
                      <div className={`flex items-center gap-1.5 transition-colors duration-150 ${
                        passwordReqs.number ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-muted-foreground'
                      }`}>
                        <span className={`size-3.5 rounded-full flex items-center justify-center text-[9px] ${
                          passwordReqs.number ? 'bg-emerald-500 text-white font-bold' : 'bg-muted-foreground/20'
                        }`}>
                          {passwordReqs.number ? '✓' : '•'}
                        </span>
                        <span>1 number (0-9)</span>
                      </div>
                      <div className={`col-span-1 sm:col-span-2 flex items-center gap-1.5 transition-colors duration-150 ${
                        passwordReqs.special ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-muted-foreground'
                      }`}>
                        <span className={`size-3.5 rounded-full flex items-center justify-center text-[9px] ${
                          passwordReqs.special ? 'bg-emerald-500 text-white font-bold' : 'bg-muted-foreground/20'
                        }`}>
                          {passwordReqs.special ? '✓' : '•'}
                        </span>
                        <span>1 special symbol (!@#$%^&*...)</span>
                      </div>
                    </div>
                  </div>

                  {forgotPasswordError && (
                    <div className="p-3 bg-destructive/10 border border-destructive/30 rounded-lg">
                      <p className="text-sm text-destructive">{forgotPasswordError}</p>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex gap-3 border-t px-4 sm:px-6 py-3 sm:py-4 bg-muted/30">
              <Button
                variant="outline"
                className="flex-1 active:scale-[0.98] transition-all duration-150"
                onClick={() => {
                  if (forgotPasswordStep2) {
                    setForgotPasswordStep2(false);
                    setForgotPasswordStep1(true);
                    setForgotOTP('');
                  } else if (forgotPasswordStep3) {
                    setForgotPasswordStep3(false);
                    setForgotPasswordStep2(true);
                    setNewPassword('');
                    setConfirmPassword('');
                  } else {
                    setForgotPasswordStep(false);
                  }
                }}
                disabled={forgotPasswordLoading}
              >
                ← Back
              </Button>
              <Button
                className="flex-1 py-2.5 px-4 active:scale-[0.97] transition-all duration-150"
                onClick={() => {
                  if (forgotPasswordStep1) {
                    handleForgotPasswordRequest();
                  } else if (forgotPasswordStep2) {
                    handleForgotPasswordVerifyOTP();
                  } else if (forgotPasswordStep3) {
                    handleForgotPasswordComplete();
                  }
                }}
                disabled={
                  forgotPasswordLoading ||
                  !forgotEmail ||
                  (forgotPasswordStep2 && (!forgotOTP || forgotOTP.length !== 6)) ||
                  (forgotPasswordStep3 && (!newPassword || !confirmPassword || !allPasswordReqsMet || !passwordsMatch))
                }
              >
                {forgotPasswordLoading 
                  ? 'Processing...' 
                  : forgotPasswordStep3 
                    ? 'Reset Password' 
                    : 'Continue'}
              </Button>
            </div>
          </div>
        ) : (
          /* ── Credentials step ── */
          <div key="view-login" className="auth-step-enter flex flex-col flex-1 overflow-hidden">
            <DialogHeader className="px-4 sm:px-6 pt-6 pb-4">
              <BrandLogo size="lg" className="mx-auto mb-3 sm:mb-4 size-14 sm:size-16 shadow-lg" />
              <div className="text-center text-sm font-medium text-muted-foreground mb-1">
                Step 1 of {totalSteps}
              </div>
              <DialogTitle className="text-center">Welcome Back</DialogTitle>
              <DialogDescription className="text-center">
                Sign in to your account to continue
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
              <div className="flex-1 overflow-y-auto px-4 sm:px-6">
                <div className="space-y-4 pb-6">
                  {resolvedPreFillEmail && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/30 p-3.5">
                      <p className="text-sm text-emerald-900 dark:text-emerald-200 leading-relaxed">
                        Registration submitted! Your account is pending staff approval. You can sign in below once approved.
                      </p>
                    </div>
                  )}

                  {loginError && (
                    <div
                      role="alert"
                      aria-live="polite"
                      className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
                    >
                      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      <span>{loginError}</span>
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="login-email">Email Address</Label>
                    <Input
                      id="login-email"
                      name="email"
                      type="email"
                      dir="ltr"
                      autoComplete="email"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="your.email@example.com"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (loginError) setLoginError(null);
                      }}
                      required
                      className="bg-input-background text-base md:text-sm"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="login-password">Password</Label>
                    <div className="relative">
                      <Input
                        key={`login-password-${formResetKey}`}
                        ref={loginPasswordRef}
                        id="login-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        defaultValue=""
                        onInput={() => {
                          if (loginError) setLoginError(null);
                        }}
                        dir="ltr"
                        autoComplete="current-password"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="••••••••"
                        required
                        className="bg-input-background pr-10 text-base md:text-sm"
                      />
                      <button
                        type="button"
                        onPointerDown={(e) => e.preventDefault()}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => toggleVisibilityPreserveCaret(loginPasswordRef, setShowPassword)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground transition-transform duration-100 active:scale-90"
                      >
                        {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5 pt-1">
                    <input
                      id="login-remember-me"
                      name="rememberMe"
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="mt-0.5 size-4 rounded border-input accent-primary focus:ring-2 focus:ring-primary/30 cursor-pointer"
                    />
                    <div className="space-y-0.5">
                      <Label
                        htmlFor="login-remember-me"
                        className="text-sm font-medium leading-none cursor-pointer"
                      >
                        Keep me signed in on this device
                      </Label>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        Retains your session when launching the installed app. Uncheck on shared computers.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3 border-t px-4 sm:px-6 py-4 bg-muted/30">
                <Button type="submit" className="w-full py-2.5 px-4 active:scale-[0.97]" disabled={loading}>
                  {loading ? 'Signing in...' : 'Sign In'}
                </Button>
                <div className="space-y-2 text-center text-sm">
                  <div className="text-muted-foreground">
                    <button
                      type="button"
                      onClick={() => setForgotPasswordStep(true)}
                      className="text-primary hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="text-muted-foreground">
                    Don't have an account?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        resetState();
                        onClearPreFill?.();
                        onOpenChange(false);
                        onSwitchToSignup?.();
                      }}
                      className="font-medium text-primary hover:underline"
                    >
                      Sign up
                    </button>
                  </div>
                </div>
              </div>
            </form>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
