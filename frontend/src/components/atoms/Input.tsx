import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
  leftAdornment?: ReactNode;
  rightAdornment?: ReactNode;
  containerClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    {
      hasError = false,
      disabled,
      leftAdornment,
      rightAdornment,
      containerClassName = '',
      className = '',
      ...rest
    },
    ref,
  ) => {
    return (
      <div
        className={`flex min-h-[var(--height-input)] items-center rounded-input border bg-bg-input transition-colors duration-[var(--duration-fast)] ${
          disabled ? 'opacity-60' : ''
        } ${
          hasError
            ? 'border-error-border/85 ring-1 ring-error-border/25'
            : 'border-border-subtle focus-within:border-white/30 focus-within:ring-1 focus-within:ring-white/10'
        } ${containerClassName}`}
      >
        {leftAdornment ? (
          <div className="flex shrink-0 select-none items-center border-r border-border-subtle pl-3 pr-2 text-xs font-medium text-text-secondary">
            {leftAdornment}
          </div>
        ) : null}

        <input
          ref={ref}
          disabled={disabled}
          aria-invalid={hasError}
          className={`min-w-0 w-full bg-transparent px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none disabled:cursor-not-allowed ${className}`}
          {...rest}
        />

        {rightAdornment ? (
          <div
            className={`flex shrink-0 items-center pl-1 pr-3 ${
              hasError ? 'text-error' : 'text-text-muted'
            }`}
          >
            {rightAdornment}
          </div>
        ) : null}
      </div>
    );
  },
);

Input.displayName = 'Input';
