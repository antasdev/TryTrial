import type { ReactNode } from 'react';

export type AuthBadgeTone = 'crimson' | 'emerald' | 'neutral';

interface AuthHeaderProps {
  title: string;
  subtitle?: ReactNode;
  badgeText?: string;
  badgeTone?: AuthBadgeTone;
  badgeIcon?: ReactNode;
}

const BADGE_CLASSES: Record<AuthBadgeTone, string> = {
  crimson: 'border-border-accent bg-bg-pill text-accent-bright',
  emerald: 'border-success/35 bg-success/10 text-emerald-300',
  neutral: 'border-border-strong bg-white/[0.04] text-zinc-300',
};

export function AuthHeader({
  title,
  subtitle,
  badgeText,
  badgeTone = 'crimson',
  badgeIcon,
}: AuthHeaderProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="font-display text-2xl font-extrabold uppercase tracking-tight text-text-primary sm:text-[26px]">
          {title}
        </h2>
        {subtitle ? (
          <p className="mt-1 text-xs text-text-secondary sm:text-sm">
            {subtitle}
          </p>
        ) : null}
      </div>

      {badgeText ? (
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold tracking-[0.14em] uppercase ${BADGE_CLASSES[badgeTone]}`}
        >
          {badgeIcon ?? (
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                badgeTone === 'emerald'
                  ? 'bg-emerald-400'
                  : badgeTone === 'crimson'
                    ? 'bg-accent-bright'
                    : 'bg-zinc-400'
              }`}
              aria-hidden="true"
            />
          )}
          <span>{badgeText}</span>
        </span>
      ) : null}
    </div>
  );
}
