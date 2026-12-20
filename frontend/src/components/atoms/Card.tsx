import type { ReactNode } from 'react';

export type CardTone = 'default' | 'success';

export interface CardProps {
  tone?: CardTone;
  children: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<CardTone, string> = {
  default: 'border-border-subtle',
  success: 'border-success/25',
};

export function Card({
  tone = 'default',
  children,
  className = '',
}: CardProps) {
  return (
    <div
      className={`rounded-card border bg-bg-card/95 p-5 shadow-card sm:p-7 lg:p-6 xl:p-7 ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </div>
  );
}
