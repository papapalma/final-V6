import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../ui/utils';
import { AlertCircle, CheckCircle2 } from 'lucide-react';

export interface OTPInputProps {
  /** Current OTP value (0-6 digits) */
  value: string;
  /** Called on each digit entry */
  onChange: (value: string) => void;
  /** Called once when 6 digits are entered */
  onComplete?: (value: string) => void;
  /** Disable during verification */
  isLoading?: boolean;
  /** Error message to display */
  error?: string;
  /** Focus input on initial mount (default: true) */
  autoFocus?: boolean;
  /** Disable input */
  disabled?: boolean;
  /** Single char placeholder for empty slots (default: "•") */
  placeholder?: string;
}

const OTP_LENGTH = 6;

/**
 * OTPInput Component
 * Single transparent native input (`autoComplete="one-time-code"`) overlaid on
 * six visual digit slots for rock-solid mobile IME, Android Gboard/Samsung
 * Keyboard backspace, clipboard paste, and iOS/Android Gmail OTP autofill.
 */
export const OTPInput = React.forwardRef<HTMLDivElement, OTPInputProps>(
  (
    {
      value,
      onChange,
      onComplete,
      isLoading = false,
      error,
      autoFocus = true,
      disabled = false,
      placeholder = '•',
    },
    ref
  ) => {
    const normalizedValue = (value || '').replace(/\D/g, '').slice(0, OTP_LENGTH);
    const isComplete = normalizedValue.length === OTP_LENGTH;
    const isErrorState = Boolean(error);
    const isDisabledState = disabled || isLoading;

    const inputRef = useRef<HTMLInputElement | null>(null);
    const onCompleteRef = useRef(onComplete);
    onCompleteRef.current = onComplete;

    // Prevents re-triggering verification on parent re-renders (e.g. resend countdown ticks)
    const lastCompletedRef = useRef<string | null>(null);
    const hasAutoFocusedRef = useRef(false);
    const prevErrorRef = useRef<string | undefined>(undefined);

    const [isFocused, setIsFocused] = useState(false);
    const [shakeKey, setShakeKey] = useState(0);

    // Fire onComplete exactly once per newly completed 6-digit code
    useEffect(() => {
      if (normalizedValue.length < OTP_LENGTH) {
        lastCompletedRef.current = null;
        return;
      }

      if (
        normalizedValue.length === OTP_LENGTH &&
        !isDisabledState &&
        lastCompletedRef.current !== normalizedValue
      ) {
        lastCompletedRef.current = normalizedValue;
        onCompleteRef.current?.(normalizedValue);
      }
    }, [normalizedValue, isDisabledState]);

    // Trigger subtle error shake only when a new error message arrives
    useEffect(() => {
      if (error && error !== prevErrorRef.current) {
        setShakeKey((k) => k + 1);
      }
      prevErrorRef.current = error;
    }, [error]);

    // One-shot auto-focus on initial mount (never yanks focus back on disabled/loading toggles)
    useEffect(() => {
      if (autoFocus && !isDisabledState && !hasAutoFocusedRef.current && inputRef.current) {
        hasAutoFocusedRef.current = true;
        inputRef.current.focus();
      }
    }, [autoFocus, isDisabledState]);

    const commitDigits = (raw: string) => {
      if (isDisabledState) return;
      const digits = raw.replace(/\D/g, '').slice(0, OTP_LENGTH);
      if (digits !== normalizedValue) {
        onChange(digits);
      }
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      commitDigits(e.target.value);
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
      e.preventDefault();
      const pastedData = e.clipboardData?.getData('text/plain') || '';
      const digits = pastedData.replace(/\D/g, '').slice(0, OTP_LENGTH);
      if (digits.length > 0) {
        commitDigits(digits);
      }
    };

    const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
      setIsFocused(true);
      const len = e.currentTarget.value.length;
      try {
        e.currentTarget.setSelectionRange(len, len);
      } catch {
        // Ignore selection errors on unsupported input environments
      }
    };

    const activeSlotIndex = isFocused
      ? Math.min(normalizedValue.length, OTP_LENGTH - 1)
      : -1;

    const renderSlot = (index: number) => {
      const char = normalizedValue[index] || '';
      const isFilled = Boolean(char);
      const isActive = isFocused && !isDisabledState && activeSlotIndex === index;

      return (
        <div
          key={index}
          data-slot="otp-digit"
          data-index={index}
          data-filled={isFilled ? 'true' : 'false'}
          data-active={isActive ? 'true' : 'false'}
          aria-hidden="true"
          className={cn(
            'relative flex h-12 w-10 sm:w-11 shrink-0 items-center justify-center rounded-lg border-2 text-base font-semibold select-none',
            'transition-[border-color,box-shadow,background-color] duration-150',
            'bg-input-background dark:bg-input/30',
            isErrorState
              ? 'border-destructive text-destructive'
              : isComplete
                ? 'border-emerald-500 text-foreground'
                : isActive
                  ? 'border-primary ring-2 ring-ring/30 text-foreground'
                  : isFilled
                    ? 'border-primary/60 text-foreground'
                    : 'border-input text-muted-foreground/45'
          )}
        >
          {isFilled ? (
            <span key={`${index}-${char}`} className="otp-slot-pop leading-none">
              {char}
            </span>
          ) : isActive ? (
            <span className="otp-caret-blink h-5 w-0.5 rounded-full bg-primary" />
          ) : (
            <span className="leading-none text-muted-foreground/40">{placeholder}</span>
          )}
        </div>
      );
    };

    return (
      <div ref={ref} className="w-full min-w-0 space-y-2">
        {/* Native single-input overlay over 6 visual slots (3 + 3 grouped) */}
        <div
          key={shakeKey > 0 ? `otp-row-${shakeKey}` : 'otp-row'}
          className={cn(
            'relative mx-auto inline-flex w-full max-w-[304px] items-center justify-center gap-2 transition-opacity duration-200',
            isLoading && 'opacity-50 cursor-not-allowed',
            isErrorState && shakeKey > 0 && 'otp-shake'
          )}
          onClick={() => {
            if (!isDisabledState) {
              inputRef.current?.focus();
            }
          }}
        >
          <input
            ref={inputRef}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="one-time-code"
            enterKeyHint="done"
            maxLength={OTP_LENGTH}
            dir="ltr"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="none"
            value={normalizedValue}
            onChange={handleChange}
            onPaste={handlePaste}
            onFocus={handleFocus}
            onBlur={() => setIsFocused(false)}
            disabled={isDisabledState}
            aria-label="6-digit verification code"
            aria-invalid={isErrorState}
            className="absolute inset-0 z-10 h-full w-full cursor-text bg-transparent text-base opacity-0 caret-transparent selection:bg-transparent disabled:cursor-not-allowed"
          />

          {/* First 3 digits */}
          <div className="flex items-center gap-1.5">
            {[0, 1, 2].map(renderSlot)}
          </div>

          <span className="text-muted-foreground/40 text-xs font-semibold select-none" aria-hidden="true">
            –
          </span>

          {/* Last 3 digits */}
          <div className="flex items-center gap-1.5">
            {[3, 4, 5].map(renderSlot)}
          </div>
        </div>

        {/* Status / Helper / Error Message */}
        {error ? (
          <div
            className="flex items-center justify-center gap-1.5 text-xs text-destructive"
            role="alert"
            aria-live="polite"
          >
            <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        ) : isComplete ? (
          <div className="flex items-center justify-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{isLoading ? 'Verifying code...' : '6-digit code entered'}</span>
          </div>
        ) : (
          <p className="text-center text-xs text-muted-foreground">
            Enter or paste the 6-digit code
          </p>
        )}
      </div>
    );
  }
);

OTPInput.displayName = 'OTPInput';
