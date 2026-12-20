import { Check } from 'lucide-react';
import { Badge } from '../atoms/Badge';

export interface TestimonialCardProps {
  initials: string;
  quote: string;
  authorName: string;
  badgeText?: string;
}

export function TestimonialCard({
  initials,
  quote,
  authorName,
  badgeText,
}: TestimonialCardProps) {
  return (
    <div className="flex items-center gap-3 rounded-otp border border-border-subtle bg-bg-secondary/95 p-3 xl:p-3.5 shadow-lg">
      {/* Stylized Avatar + Verified Badge */}
      <div className="relative h-11 w-11 shrink-0">
        <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border border-accent/50 bg-gradient-to-br from-error-surface via-bg-input to-bg-primary text-xs font-bold tracking-wider text-text-primary">
          {initials}
        </div>
        <span
          aria-hidden="true"
          className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-bg-secondary bg-accent text-text-primary"
        >
          <Check className="h-2.5 w-2.5 stroke-[3]" />
        </span>
      </div>

      <div className="min-w-0 flex-1">
        <p className="text-xs italic leading-relaxed text-zinc-300">{quote}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-text-primary">
            {authorName}
          </span>
          {badgeText ? (
            <Badge className="rounded px-2 py-0.5 tracking-wider">
              {badgeText}
            </Badge>
          ) : null}
        </div>
      </div>
    </div>
  );
}
