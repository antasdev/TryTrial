import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { FormError } from './FormError';

export interface CheckboxProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  id: string;
  label: ReactNode;
  checked: boolean;
  error?: string;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  ({ id, label, checked, error, disabled, ...rest }, ref) => {
    const hasError = Boolean(error);

    return (
      <div className="space-y-1.5">
        <label
          htmlFor={id}
          className={`flex items-start gap-2.5 text-xs text-text-secondary ${
            disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
          }`}
        >
          <span className="relative mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
            <input
              ref={ref}
              id={id}
              type="checkbox"
              checked={checked}
              disabled={disabled}
              aria-invalid={hasError}
              aria-describedby={error ? `${id}-error` : undefined}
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
          <span className="leading-snug">{label}</span>
        </label>

        <FormError id={`${id}-error`} message={error} />
      </div>
    );
  },
);

Checkbox.displayName = 'Checkbox';
