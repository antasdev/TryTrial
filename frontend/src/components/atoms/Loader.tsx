import { Loader2 } from 'lucide-react';

export type LoaderSize = 'sm' | 'md' | 'lg';

export interface LoaderProps {
  size?: LoaderSize;
  label?: string;
  className?: string;
}

const SIZE_CLASSES: Record<LoaderSize, string> = {
  sm: 'h-3.5 w-3.5',
  md: 'h-4 w-4',
  lg: 'h-6 w-6',
};

export function Loader({
  size = 'md',
  label,
  className = '',
}: LoaderProps) {
  return (
    <span
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-2 text-xs text-text-secondary ${className}`}
    >
      <Loader2
        className={`animate-spin text-current ${SIZE_CLASSES[size]}`}
        aria-hidden="true"
      />
      {label ? <span>{label}</span> : null}
    </span>
  );
}
