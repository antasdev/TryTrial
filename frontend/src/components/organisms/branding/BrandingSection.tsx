import { Activity, BadgeCheck, ShieldCheck } from 'lucide-react';
import { Badge } from '../../atoms/Badge';
import { FeatureCard } from '../../molecules/FeatureCard';
import { TestimonialCard } from '../../molecules/TestimonialCard';

const FEATURES = [
  {
    id: 'invites',
    icon: <BadgeCheck className="h-4 w-4" aria-hidden="true" />,
    title: 'Direct SL & L-League Invites',
    description:
      'Exclusive direct scout callouts to certified state and national youth selection trials.',
  },
  {
    id: 'radar',
    icon: <Activity className="h-4 w-4" aria-hidden="true" />,
    title: 'Performance Video & Radar Stats',
    description:
      'Automated video tagging and spatial radar analytics benchmarked to national pros.',
  },
  {
    id: 'messaging',
    icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />,
    title: 'AI-Verified Scout Messaging',
    description:
      'End-to-end encrypted direct channel with official tier-1 academy technical directors.',
  },
] as const;

const FEATURED_TESTIMONIAL = {
  initials: 'GM',
  quote:
    '"Scouted through TryTrial directly into the Bengaluru FC Reserve trial within 3 weeks."',
  authorName: 'Gurpreet S. Minhas',
  badgeText: 'U-21 WINGER',
} as const;

export function BrandingSection() {
  return (
    <section
      aria-label="TryTrial Platform Overview"
      className="flex flex-col justify-between space-y-4 xl:space-y-5 lg:pr-2 xl:pr-4"
    >
      {/* TryTrial Header Brand */}
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-input border border-white/10 bg-bg-card shadow-inner">
          <svg viewBox="0 0 40 40" className="h-6 w-6" aria-hidden="true">
            <circle cx="20" cy="20" r="17" fill="#f4f4f5" />
            <polygon
              points="20,10 28,16 25,25 15,25 12,16"
              fill="#e11d2e"
            />
            <path
              d="M20 10 L20 3 M28 16 L36 13 M25 25 L31 33 M15 25 L9 33 M12 16 L4 13"
              stroke="#991b1b"
              strokeWidth="1.4"
              fill="none"
            />
          </svg>
        </div>

        <div>
          <div className="flex items-baseline font-display text-2xl font-black italic tracking-tight leading-none">
            <span className="text-text-primary">Try</span>
            <span className="text-accent-bright">Trial</span>
          </div>
          <p className="mt-0.5 text-[10px] font-semibold tracking-[0.22em] uppercase text-text-secondary">
            NEXT-GEN SCOUTING GRID
          </p>
        </div>
      </div>

      {/* Football Trials Live Badge */}
      <div>
        <Badge
          showDot
          className="gap-2 border-border-accent bg-bg-pill text-zinc-200 tracking-[0.16em]"
        >
          FOOTBALL TRIALS LIVE
        </Badge>
      </div>

      {/* Hero Headline & Description */}
      <div className="space-y-2 xl:space-y-2.5">
        <h1 className="font-display text-3xl font-extrabold uppercase leading-[var(--leading-hero)] tracking-tight text-text-primary sm:text-4xl xl:text-[44px]">
          BUILD YOUR{' '}
          <span className="block text-accent-bright">DIGITAL FOOTBALL</span>{' '}
          <span className="block">PASSPORT</span>
        </h1>
        <p className="max-w-md text-xs leading-relaxed text-text-secondary sm:text-[13px]">
          Step directly into the crosshairs of elite national recruiters with
          verified physical metrics, verified match tape, and instant club
          trials.
        </p>
      </div>

      {/* Three Feature Cards */}
      <div className="space-y-2 xl:space-y-2.5">
        {FEATURES.map((feature) => (
          <FeatureCard
            key={feature.id}
            icon={feature.icon}
            title={feature.title}
            description={feature.description}
          />
        ))}
      </div>

      {/* Footballer Testimonial Card */}
      <TestimonialCard
        initials={FEATURED_TESTIMONIAL.initials}
        quote={FEATURED_TESTIMONIAL.quote}
        authorName={FEATURED_TESTIMONIAL.authorName}
        badgeText={FEATURED_TESTIMONIAL.badgeText}
      />
    </section>
  );
}
