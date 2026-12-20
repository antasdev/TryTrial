import { forwardRef, useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { FormError } from '../atoms/FormError';
import { Input } from '../atoms/Input';
import { Label } from '../atoms/Label';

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

    const visibilityToggle = (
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
    );

    return (
      <div className="space-y-1.5">
        <Label htmlFor={id} required={required} rightLabel={visibilityToggle}>
          {label}
        </Label>

        <Input
          ref={ref}
          id={id}
          type={isVisible ? 'text' : 'password'}
          required={required}
          disabled={disabled}
          hasError={hasError}
          aria-describedby={error ? `${id}-error` : undefined}
          rightAdornment={<Lock className="h-3.5 w-3.5" aria-hidden="true" />}
          className={className}
          {...rest}
        />

        <FormError id={`${id}-error`} message={error} />
      </div>
    );
  },
);

PasswordInput.displayName = 'PasswordInput';
