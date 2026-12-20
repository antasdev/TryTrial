import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { FormError } from '../atoms/FormError';
import { Input } from '../atoms/Input';
import { Label } from '../atoms/Label';

export interface FormFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  id: string;
  rightLabel?: ReactNode;
  helperText?: string;
  error?: string;
  leftAdornment?: ReactNode;
  rightIcon?: ReactNode;
}

export const FormField = forwardRef<HTMLInputElement, FormFieldProps>(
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
        <Label
          htmlFor={id}
          required={required}
          showErrorStatus={hasError}
          rightLabel={rightLabel}
        >
          {label}
        </Label>

        <Input
          ref={ref}
          id={id}
          required={required}
          disabled={disabled}
          hasError={hasError}
          leftAdornment={leftAdornment}
          rightAdornment={rightIcon}
          aria-describedby={
            error ? `${id}-error` : helperText ? `${id}-helper` : undefined
          }
          className={className}
          {...rest}
        />

        {error ? (
          <FormError id={`${id}-error`} message={error} />
        ) : helperText ? (
          <p
            id={`${id}-helper`}
            className="text-[11px] leading-snug text-text-muted"
          >
            {helperText}
          </p>
        ) : null}
      </div>
    );
  },
);

FormField.displayName = 'FormField';
