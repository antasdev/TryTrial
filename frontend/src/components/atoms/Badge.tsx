import type { ReactNode } from 'react';

export type BadgeTone = 'crimson' | 'emerald' | 'neutral';

export interface BadgeProps {
  tone?: BadgeTone;
  showDot?: boolean;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  crimson:
    'border-accent/40 bg-bg-accent-subtle text-accent-bright',
  emerald:
    'border-success/35 bg-success/10 text-emerald-300',
  neutral:
    'border-border-strong bg-bg-pill text-zinc-300',
};

const DOT_CLASSES: Record<BadgeTone, string> = {
  crimson: 'bg-accent-bright',
  emerald: 'bg-emerald-400',
  neutral: 'bg-zinc-400',
};

export function Badge({
  tone = 'crimson',
  showDot = false,
  icon,
  children,
  className = '',
}: BadgeProps) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-[10px] font-bold tracking-[0.14em] uppercase ${TONE_CLASSES[tone]} ${className}`}
    >
      {icon ??
        (showDot ? (
          <span
            className={`h-1.5 w-1.5 rounded-full ${DOT_CLASSES[tone]}`}
            aria-hidden="true"
          />
        ) : null)}
      <span>{children}</span>
    </span>
  );
}
