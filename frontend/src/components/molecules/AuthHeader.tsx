import type { ReactNode } from 'react';
import { Badge, type BadgeTone } from '../atoms/Badge';

export type AuthBadgeTone = BadgeTone;

export interface AuthHeaderProps {
  title: string;
  subtitle?: ReactNode;
  badgeText?: string;
  badgeTone?: AuthBadgeTone;
  badgeIcon?: ReactNode;
}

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
        <Badge tone={badgeTone} showDot={!badgeIcon} icon={badgeIcon}>
          {badgeText}
        </Badge>
      ) : null}
    </div>
  );
}
