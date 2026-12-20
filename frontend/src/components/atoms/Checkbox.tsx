import { forwardRef, type InputHTMLAttributes } from 'react';
import { Check } from 'lucide-react';

export interface CheckboxProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  checked: boolean;
  hasError?: boolean;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  ({ checked, hasError = false, className = '', ...rest }, ref) => {
    return (
      <span
        className={`relative mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center ${className}`}
      >
        <input
          ref={ref}
          type="checkbox"
          checked={checked}
          aria-invalid={hasError}
          className="peer sr-only"
          {...rest}
        />
        <span
          className={`flex h-4 w-4 items-center justify-center rounded border transition-colors duration-[var(--duration-fast)] ${
            checked
              ? 'border-accent bg-accent text-text-primary'
              : hasError
                ? 'border-error-border/80 bg-bg-input'
                : 'border-white/20 bg-bg-input'
          }`}
        >
          {checked ? (
            <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" />
          ) : null}
        </span>
      </span>
    );
  },
);

Checkbox.displayName = 'Checkbox';
