import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { FormError } from './FormError';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  id: string;
  rightLabel?: ReactNode;
  helperText?: string;
  error?: string;
  leftAdornment?: ReactNode;
  rightIcon?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    {
      label,
      id,
      rightLabel,
      helperText,
      error,
      required,
      disabled,
      leftAdornment,
      rightIcon,
      className = '',
      ...rest
    },
    ref,
  ) => {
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

          {hasError ? (
            <span className="text-[10px] font-semibold tracking-[0.08em] uppercase text-error">
              ACTION REQUIRED
            </span>
          ) : rightLabel ? (
            <span className="text-[11px] text-text-muted">{rightLabel}</span>
          ) : null}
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
          {leftAdornment ? (
            <div className="flex shrink-0 select-none items-center border-r border-border-subtle pl-3 pr-2 text-xs font-medium text-text-secondary">
              {leftAdornment}
            </div>
          ) : null}

          <input
            ref={ref}
            id={id}
            required={required}
            disabled={disabled}
            aria-invalid={hasError}
            aria-describedby={
              error ? `${id}-error` : helperText ? `${id}-helper` : undefined
            }
            className={`min-w-0 w-full bg-transparent px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none disabled:cursor-not-allowed ${className}`}
            {...rest}
          />

          {rightIcon ? (
            <div
              className={`flex shrink-0 items-center pl-1 pr-3 ${
                hasError ? 'text-error' : 'text-text-muted'
              }`}
            >
              {rightIcon}
            </div>
          ) : null}
        </div>

        {error ? (
          <FormError id={`${id}-error`} message={error} />
        ) : helperText ? (
          <p id={`${id}-helper`} className="text-[11px] leading-snug text-text-muted">
            {helperText}
          </p>
        ) : null}
      </div>
    );
  },
);

Input.displayName = 'Input';
