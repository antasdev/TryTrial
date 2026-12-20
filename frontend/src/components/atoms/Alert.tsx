import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

export type AlertVariant = 'error' | 'success' | 'warning' | 'info';

export interface AlertProps {
  id?: string;
  variant?: AlertVariant;
  children: ReactNode;
  className?: string;
}

const VARIANT_STYLES: Record<
  AlertVariant,
  { container: string; iconClass: string; role: 'alert' | 'status' }
> = {
  error: {
    container: 'border-error-border/45 bg-error-surface/90 text-red-200',
    iconClass: 'text-error',
    role: 'alert',
  },
  success: {
    container: 'border-success/35 bg-success/10 text-emerald-200',
    iconClass: 'text-emerald-400',
    role: 'status',
  },
  warning: {
    container: 'border-warning/35 bg-warning/10 text-amber-200',
    iconClass: 'text-amber-400',
    role: 'status',
  },
  info: {
    container: 'border-border-strong bg-white/[0.04] text-zinc-200',
    iconClass: 'text-accent-bright',
    role: 'status',
  },
};

export function Alert({
  id,
  variant = 'info',
  children,
  className = '',
}: AlertProps) {
  const styles = VARIANT_STYLES[variant];
  const Icon =
    variant === 'success'
      ? CheckCircle2
      : variant === 'info'
        ? Info
        : AlertCircle;

  return (
    <div
      id={id}
      role={styles.role}
      className={`flex items-start gap-2.5 rounded-input border px-3.5 py-3 text-xs ${styles.container} ${className}`}
    >
      <Icon
        className={`mt-0.5 h-4 w-4 shrink-0 ${styles.iconClass}`}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1 leading-relaxed">{children}</div>
    </div>
  );
}
