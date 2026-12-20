import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { Checkbox } from '../atoms/Checkbox';
import { FormError } from '../atoms/FormError';

export interface CheckboxFieldProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  id: string;
  label: ReactNode;
  checked: boolean;
  error?: string;
}

export const CheckboxField = forwardRef<HTMLInputElement, CheckboxFieldProps>(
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
          <Checkbox
            ref={ref}
            id={id}
            checked={checked}
            disabled={disabled}
            hasError={hasError}
            aria-describedby={error ? `${id}-error` : undefined}
            {...rest}
          />
          <span className="leading-snug">{label}</span>
        </label>

        <FormError id={`${id}-error`} message={error} />
      </div>
    );
  },
);

CheckboxField.displayName = 'CheckboxField';
