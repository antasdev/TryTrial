import type { ReactNode } from 'react';

export interface LabelProps {
  htmlFor?: string;
  children: ReactNode;
  required?: boolean;
  showErrorStatus?: boolean;
  errorStatusText?: string;
  rightLabel?: ReactNode;
  className?: string;
}

export function Label({
  htmlFor,
  children,
  required = false,
  showErrorStatus = false,
  errorStatusText = 'ACTION REQUIRED',
  rightLabel,
  className = '',
}: LabelProps) {
  return (
    <div className={`flex items-center justify-between gap-2 ${className}`}>
      <label
        htmlFor={htmlFor}
        className="text-[11px] font-semibold tracking-[0.08em] uppercase text-zinc-300"
      >
        {children}
        {required ? (
          <span className="ml-1 text-accent-bright" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>

      {showErrorStatus ? (
        <span className="text-[10px] font-semibold tracking-[0.08em] uppercase text-error">
          {errorStatusText}
        </span>
      ) : rightLabel ? (
        typeof rightLabel === 'string' ? (
          <span className="text-[11px] text-text-muted">{rightLabel}</span>
        ) : (
          rightLabel
        )
      ) : null}
    </div>
  );
}
