/**
 * Unit & Regression Tests for Mobile-Hardened OTPInput Component
 *
 * Covers the single transparent native input (`autoComplete="one-time-code"`)
 * overlaid on 6 visual digit slots:
 * - Rendering & mobile autofill attributes
 * - Digit sanitization, backspace, and clipboard paste
 * - Single-fire onComplete loop protection across parent re-renders
 * - One-shot autoFocus (no focus stealing on loading/disabled toggles)
 * - Loading, disabled, error, and complete visual states
 */

import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OTPInput } from '../OTPInput';

function ControlledOTP({
  initial = '',
  onComplete,
  error,
  isLoading,
  disabled,
  autoFocus = true,
}: {
  initial?: string;
  onComplete?: (val: string) => void;
  error?: string;
  isLoading?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const [val, setVal] = useState(initial);
  return (
    <OTPInput
      value={val}
      onChange={setVal}
      onComplete={onComplete}
      error={error}
      isLoading={isLoading}
      disabled={disabled}
      autoFocus={autoFocus}
    />
  );
}

describe('OTPInput Component (Mobile-Hardened Single Native Input)', () => {
  describe('Rendering & Mobile Accessibility', () => {
    it('renders one accessible native input overlaid on six visual digit slots', () => {
      const { container } = render(<OTPInput value="" onChange={vi.fn()} />);

      const input = screen.getByRole('textbox', { name: /6-digit verification code/i });
      expect(input).toBeInTheDocument();
      expect(input).toHaveAttribute('autocomplete', 'one-time-code');
      expect(input).toHaveAttribute('inputmode', 'numeric');
      expect(input).toHaveAttribute('dir', 'ltr');
      expect(input).toHaveAttribute('maxlength', '6');

      const slots = container.querySelectorAll('[data-slot="otp-digit"]');
      expect(slots).toHaveLength(6);
    });

    it('renders current digits across the 6 visual slots', () => {
      const { container } = render(<OTPInput value="123456" onChange={vi.fn()} />);
      const slots = container.querySelectorAll('[data-slot="otp-digit"]');

      expect(Array.from(slots).map((el) => el.textContent)).toEqual(['1', '2', '3', '4', '5', '6']);
    });

    it('renders custom placeholder for empty slots', () => {
      const { container } = render(<OTPInput value="12" onChange={vi.fn()} placeholder="*" autoFocus={false} />);
      const slots = container.querySelectorAll('[data-slot="otp-digit"]');

      expect(Array.from(slots).map((el) => el.textContent)).toEqual(['1', '2', '*', '*', '*', '*']);
    });
  });

  describe('Typing, Backspace, Autofill & Paste', () => {
    it('strips non-numeric characters and updates digits in forward order', async () => {
      const user = userEvent.setup();
      const { container } = render(<ControlledOTP />);
      const input = screen.getByRole('textbox', { name: /6-digit verification code/i }) as HTMLInputElement;

      await user.type(input, '1a2b3c4');
      expect(input.value).toBe('1234');

      const slots = container.querySelectorAll('[data-slot="otp-digit"]');
      expect(slots[0].textContent).toBe('1');
      expect(slots[3].textContent).toBe('4');
    });

    it('handles mobile backspace reliably from right to left', async () => {
      const user = userEvent.setup();
      render(<ControlledOTP initial="4829" />);
      const input = screen.getByRole('textbox', { name: /6-digit verification code/i }) as HTMLInputElement;

      await user.click(input);
      await user.keyboard('{Backspace}{Backspace}');
      expect(input.value).toBe('48');
    });

    it('handles clipboard paste and OS Gmail/SMS autofill containing text and hyphens', () => {
      const onChange = vi.fn();
      render(<OTPInput value="" onChange={onChange} />);
      const input = screen.getByRole('textbox', { name: /6-digit verification code/i });

      fireEvent.paste(input, {
        clipboardData: {
          getData: () => 'Your BMDC code is 482-910',
        },
      });

      expect(onChange).toHaveBeenCalledWith('482910');
    });

    it('handles multi-digit OS autofill delivered directly via onChange', () => {
      const onChange = vi.fn();
      render(<OTPInput value="" onChange={onChange} />);
      const input = screen.getByRole('textbox', { name: /6-digit verification code/i });

      fireEvent.change(input, { target: { value: '901234' } });
      expect(onChange).toHaveBeenCalledWith('901234');
    });
  });

  describe('onComplete Single-Fire Loop Guard (Countdown Tick Regression)', () => {
    it('calls onComplete exactly once even when parent re-renders with new callback references', async () => {
      const verifySpy = vi.fn();

      const { rerender } = render(
        <OTPInput
          value="123456"
          onChange={vi.fn()}
          onComplete={(code) => verifySpy(code)}
        />
      );

      await waitFor(() => {
        expect(verifySpy).toHaveBeenCalledTimes(1);
        expect(verifySpy).toHaveBeenCalledWith('123456');
      });

      // Simulate resendCountdown ticking every second with a brand new inline onComplete prop
      for (let tick = 0; tick < 5; tick++) {
        rerender(
          <OTPInput
            value="123456"
            onChange={vi.fn()}
            onComplete={(code) => verifySpy(code)}
          />
        );
      }

      expect(verifySpy).toHaveBeenCalledTimes(1);
    });

    it('re-arms onComplete after backspace and entering a new 6-digit code', async () => {
      const onComplete = vi.fn();

      const { rerender } = render(
        <OTPInput value="111111" onChange={vi.fn()} onComplete={onComplete} />
      );

      await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));

      // Backspace to 5 digits resets the guard
      rerender(<OTPInput value="11111" onChange={vi.fn()} onComplete={onComplete} />);
      // Enter corrected 6th digit
      rerender(<OTPInput value="111112" onChange={vi.fn()} onComplete={onComplete} />);

      await waitFor(() => {
        expect(onComplete).toHaveBeenCalledTimes(2);
        expect(onComplete).toHaveBeenLastCalledWith('111112');
      });
    });

    it('does not call onComplete with fewer than 6 digits', () => {
      const onComplete = vi.fn();
      render(<OTPInput value="12345" onChange={vi.fn()} onComplete={onComplete} />);
      expect(onComplete).not.toHaveBeenCalled();
    });
  });

  describe('AutoFocus, Loading, Disabled & Error States', () => {
    it('focuses on initial mount when autoFocus is true and does not yank focus later', () => {
      const { rerender } = render(
        <>
          <OTPInput value="" onChange={vi.fn()} autoFocus={true} disabled={false} />
          <button type="button">Outside Button</button>
        </>
      );

      const input = screen.getByRole('textbox', { name: /6-digit verification code/i });
      expect(document.activeElement).toBe(input);

      const button = screen.getByRole('button', { name: 'Outside Button' });
      button.focus();
      expect(document.activeElement).toBe(button);

      // Toggling disabled true -> false must NOT steal focus back to OTP input
      rerender(
        <>
          <OTPInput value="" onChange={vi.fn()} autoFocus={true} disabled={true} />
          <button type="button">Outside Button</button>
        </>
      );
      rerender(
        <>
          <OTPInput value="" onChange={vi.fn()} autoFocus={true} disabled={false} />
          <button type="button">Outside Button</button>
        </>
      );
      expect(document.activeElement).toBe(button);
    });

    it('disables input and dims container when isLoading is true', () => {
      const { container } = render(
        <OTPInput value="123456" onChange={vi.fn()} isLoading={true} />
      );

      const input = screen.getByRole('textbox', { name: /6-digit verification code/i });
      expect(input).toBeDisabled();
      expect(container.querySelector('.opacity-50')).toBeTruthy();
    });

    it('renders accessible alert with aria-invalid when error is provided', () => {
      render(<OTPInput value="123456" onChange={vi.fn()} error="Invalid verification code" />);

      const input = screen.getByRole('textbox', { name: /6-digit verification code/i });
      expect(input).toHaveAttribute('aria-invalid', 'true');

      const alert = screen.getByRole('alert');
      expect(alert).toHaveAttribute('aria-live', 'polite');
      expect(alert).toHaveTextContent('Invalid verification code');
    });

    it('renders completion state with check icon when 6 digits are entered without error', () => {
      const { container } = render(<OTPInput value="123456" onChange={vi.fn()} />);
      expect(screen.getByText(/6-digit code entered/i)).toBeInTheDocument();
      expect(container.querySelector('svg')).toBeTruthy();
    });

    it('uses mobile-friendly touch sizing on digit slots', () => {
      const { container } = render(<OTPInput value="" onChange={vi.fn()} />);
      const slots = container.querySelectorAll('[data-slot="otp-digit"]');
      slots.forEach((slot) => {
        expect(slot.className).toContain('w-10');
        expect(slot.className).toContain('h-12');
      });
    });
  });
});
