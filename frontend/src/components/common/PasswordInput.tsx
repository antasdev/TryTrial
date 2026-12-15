import { forwardRef, useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { FormError } from './FormError';

export interface PasswordInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string;
  id: string;
  error?: string;
}

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  (
    {
      label = 'PASSWORD',
      id,
      error,
      required,
      disabled,
      className = '',
      ...rest
    },
    ref,
  ) => {
    const [isVisible, setIsVisible] = useState(false);
    const hasError = Boolean(error);

    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={id}
            className="text-[11px] font-semibold tracking-[0.08em] uppercase text-zinc-300"
          >
            {label}
            {required ? (
              <span className="ml-1 text-accent-bright" aria-hidden="true">
                *
              </span>
            ) : null}
          </label>

          <button
            type="button"
            disabled={disabled}
            onClick={() => setIsVisible((prev) => !prev)}
            aria-label={
              isVisible
                ? `Hide ${label.toLowerCase()}`
                : `Show ${label.toLowerCase()}`
            }
            className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-semibold tracking-[0.1em] uppercase text-text-secondary transition-colors duration-[var(--duration-fast)] hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isVisible ? (
              <>
                <EyeOff className="h-3 w-3" aria-hidden="true" />
                <span>HIDE</span>
              </>
            ) : (
              <>
                <Eye className="h-3 w-3" aria-hidden="true" />
                <span>SHOW</span>
              </>
            )}
          </button>
        </div>

        <div
          className={`flex min-h-[var(--height-input)] items-center rounded-input border bg-bg-input transition-colors duration-[var(--duration-fast)] ${
            disabled ? 'opacity-60' : ''
          } ${
            hasError
              ? 'border-error-border/85 ring-1 ring-error-border/25'
              : 'border-border-subtle focus-within:border-white/30 focus-within:ring-1 focus-within:ring-white/10'
          }`}
        >
          <input
            ref={ref}
            id={id}
            type={isVisible ? 'text' : 'password'}
            required={required}
            disabled={disabled}
            aria-invalid={hasError}
            aria-describedby={error ? `${id}-error` : undefined}
            className={`min-w-0 w-full bg-transparent px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none disabled:cursor-not-allowed ${className}`}
            {...rest}
          />
          <div className="flex shrink-0 items-center pl-1 pr-3 text-text-muted">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
        </div>

        <FormError id={`${id}-error`} message={error} />
      </div>
    );
  },
);

PasswordInput.displayName = 'PasswordInput';
