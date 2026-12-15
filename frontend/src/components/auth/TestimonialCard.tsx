import { Check } from 'lucide-react';

interface TestimonialCardProps {
  quote?: string;
  authorName?: string;
  badgeText?: string;
}

export function TestimonialCard({
  quote = '"Scouted through TryTrial directly into the Bengaluru FC Reserve trial within 3 weeks."',
  authorName = 'Gurpreet S. Minhas',
  badgeText = 'U-21 WINGER',
}: TestimonialCardProps) {
  return (
    <div className="flex items-center gap-3.5 rounded-otp border border-border-subtle bg-bg-secondary/95 p-4 shadow-lg">
      {/* Stylized Footballer Avatar + Verified Badge */}
      <div className="relative h-11 w-11 shrink-0">
        <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border border-accent/50 bg-gradient-to-br from-error-surface via-bg-input to-bg-primary text-xs font-bold tracking-wider text-text-primary">
          GM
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
          <span className="rounded border border-border-accent bg-error-surface px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase text-accent-bright">
            {badgeText}
          </span>
        </div>
      </div>
    </div>
  );
}
