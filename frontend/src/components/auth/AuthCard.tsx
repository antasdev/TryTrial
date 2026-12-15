import type { ReactNode } from 'react';

export type AuthCardTone = 'default' | 'success';

interface AuthCardProps {
  tone?: AuthCardTone;
  children: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<AuthCardTone, string> = {
  default: 'border-border-subtle',
  success: 'border-success/25',
};

export function AuthCard({
  tone = 'default',
  children,
  className = '',
}: AuthCardProps) {
  return (
    <div
      className={`rounded-card border bg-bg-card/95 p-5 shadow-card sm:p-8 ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </div>
  );
}
