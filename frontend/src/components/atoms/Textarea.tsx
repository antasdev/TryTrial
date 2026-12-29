import { forwardRef, type TextareaHTMLAttributes } from 'react';

export interface TextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
  containerClassName?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    {
      hasError = false,
      disabled,
      containerClassName = '',
      className = '',
      rows = 4,
      ...rest
    },
    ref,
  ) => {
    return (
      <div
        className={`rounded-input border bg-bg-input transition-colors duration-[var(--duration-fast)] ${
          disabled ? 'opacity-60' : ''
        } ${
          hasError
            ? 'border-error-border/85 ring-1 ring-error-border/25'
            : 'border-border-subtle focus-within:border-white/30 focus-within:ring-1 focus-within:ring-white/10'
        } ${containerClassName}`}
      >
        <textarea
          ref={ref}
          rows={rows}
          disabled={disabled}
          aria-invalid={hasError}
          className={`min-h-[96px] w-full resize-y bg-transparent px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none disabled:cursor-not-allowed ${className}`}
          {...rest}
        />
      </div>
    );
  },
);

Textarea.displayName = 'Textarea';
