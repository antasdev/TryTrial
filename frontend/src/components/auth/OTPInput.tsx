import {
  forwardRef,
  useImperativeHandle,
  useRef,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { FormError } from '../common/FormError';

export interface OTPInputHandle {
  focusFirst: () => void;
}

interface OTPInputProps {
  length?: number;
  numericOnly?: boolean;
  value: string;
  onChange: (nextValue: string) => void;
  label?: string;
  rightAdornment?: ReactNode;
  error?: string;
  hasError?: boolean;
  errorId?: string;
  disabled?: boolean;
  idPrefix?: string;
}

export const OTPInput = forwardRef<OTPInputHandle, OTPInputProps>(
  (
    {
      length = 6,
      numericOnly = true,
      value,
      onChange,
      label = '6-DIGIT VERIFICATION CODE',
      rightAdornment,
      error,
      hasError = false,
      errorId = 'otp-input-error',
      disabled = false,
      idPrefix = 'otp-digit',
    },
    ref,
  ) => {
    const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
    const isInvalid = hasError || Boolean(error);

    useImperativeHandle(ref, () => ({
      focusFirst: () => {
        inputRefs.current[0]?.focus();
      },
    }));

    const digits = Array.from({ length }, (_, index) => value[index] ?? '');

    const sanitize = (raw: string): string =>
      numericOnly ? raw.replace(/\D/g, '') : raw.replace(/\s+/g, '');

    const commitDigits = (nextDigits: string[]): void => {
      onChange(nextDigits.join('').slice(0, length));
    };

    const handleDigitChange = (index: number, rawValue: string): void => {
      const cleaned = sanitize(rawValue);

      if (cleaned.length > 1) {
        const next = [...digits];
        for (let i = 0; i < length - index && i < cleaned.length; i += 1) {
          next[index + i] = cleaned[i] ?? '';
        }
        commitDigits(next);
        const focusIdx = Math.min(index + cleaned.length, length - 1);
        inputRefs.current[focusIdx]?.focus();
        return;
      }

      const next = [...digits];
      next[index] = cleaned;
      commitDigits(next);

      if (cleaned && index < length - 1) {
        inputRefs.current[index + 1]?.focus();
      }
    };

    const handleKeyDown = (
      index: number,
      event: KeyboardEvent<HTMLInputElement>,
    ): void => {
      if (event.key === 'Backspace' && !digits[index] && index > 0) {
        inputRefs.current[index - 1]?.focus();
      } else if (event.key === 'ArrowLeft' && index > 0) {
        event.preventDefault();
        inputRefs.current[index - 1]?.focus();
      } else if (event.key === 'ArrowRight' && index < length - 1) {
        event.preventDefault();
        inputRefs.current[index + 1]?.focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        inputRefs.current[0]?.focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        inputRefs.current[length - 1]?.focus();
      }
    };

    const handlePaste = (event: ClipboardEvent<HTMLInputElement>): void => {
      event.preventDefault();
      const pasted = sanitize(event.clipboardData.getData('text')).slice(
        0,
        length,
      );
      if (!pasted) return;

      const next = Array.from({ length }, (_, i) => pasted[i] ?? '');
      commitDigits(next);
      const focusIdx = Math.min(pasted.length, length - 1);
      inputRefs.current[focusIdx]?.focus();
    };

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={`${idPrefix}-0`}
            className="text-[11px] font-semibold tracking-[0.08em] uppercase text-zinc-300"
          >
            {label}
          </label>
          {rightAdornment}
        </div>

        <div
          role="group"
          aria-label={`${length}-digit verification code`}
          className="grid gap-2 sm:gap-3"
          style={{
            gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))`,
          }}
        >
          {digits.map((digit, index) => (
            <input
              key={index}
              id={`${idPrefix}-${index}`}
              ref={(el) => {
                inputRefs.current[index] = el;
              }}
              type="text"
              inputMode={numericOnly ? 'numeric' : 'text'}
              pattern={numericOnly ? '[0-9]*' : undefined}
              autoComplete={index === 0 ? 'one-time-code' : 'off'}
              maxLength={length}
              disabled={disabled}
              aria-label={`OTP digit ${index + 1}`}
              aria-invalid={isInvalid}
              aria-describedby={isInvalid ? errorId : undefined}
              value={digit}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => handleDigitChange(index, e.target.value)}
              onKeyDown={(e) => handleKeyDown(index, e)}
              onPaste={handlePaste}
              className={`h-[var(--height-otp-sm)] w-full rounded-otp border bg-bg-input text-center font-display text-2xl font-bold text-text-primary transition-colors duration-[var(--duration-fast)] focus:outline-none focus:ring-1 disabled:cursor-not-allowed disabled:opacity-60 sm:h-[var(--height-otp-md)] ${
                isInvalid
                  ? 'border-error-border/85 focus:border-error-border focus:ring-accent-bright/40'
                  : 'border-white/10 focus:border-accent focus:ring-accent-bright/40'
              }`}
            />
          ))}
        </div>

        <FormError id={errorId} message={error} />
      </div>
    );
  },
);

OTPInput.displayName = 'OTPInput';
