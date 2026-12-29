import { LockKeyhole, ShieldAlert, UserCheck } from 'lucide-react';
import { Badge } from '../../atoms/Badge';
import { FeatureCard } from '../../molecules/FeatureCard';

const ADMIN_PRINCIPLES = [
  {
    id: 'rbac',
    icon: <ShieldAlert className="h-4 w-4" aria-hidden="true" />,
    title: 'Authoritative Backend RBAC',
    description:
      'Every administrative route and API call verifies an active ADMIN session directly against PostgreSQL and Redis.',
  },
  {
    id: 'session',
    icon: <LockKeyhole className="h-4 w-4" aria-hidden="true" />,
    title: 'In-Memory Token Security',
    description:
      'Short-lived access JWTs stay strictly in memory with HttpOnly rotating refresh cookies and CSRF protection.',
  },
  {
    id: 'governance',
    icon: <UserCheck className="h-4 w-4" aria-hidden="true" />,
    title: 'Controlled Governance Access',
    description:
      'Standard USER accounts cannot enter administration views and no public administrator sign-up exists.',
  },
] as const;

export function AdminBrandingSection() {
  return (
    <section
      aria-label="TryTrial Administration Portal"
      className="flex flex-col justify-between space-y-5 lg:pr-2 xl:pr-4"
    >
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
            PLATFORM GOVERNANCE
          </p>
        </div>
      </div>

      <div>
        <Badge
          showDot
          className="gap-2 border-border-accent bg-bg-pill text-zinc-200 tracking-[0.16em]"
        >
          ADMINISTRATION PORTAL
        </Badge>
      </div>

      <div className="space-y-2">
        <h1 className="font-display text-3xl font-extrabold uppercase leading-[var(--leading-hero)] tracking-tight text-text-primary sm:text-4xl xl:text-[42px]">
          TRYTRIAL{' '}
          <span className="block text-accent-bright">ADMIN CONSOLE</span>
        </h1>
        <p className="max-w-md text-xs leading-relaxed text-text-secondary sm:text-[13px]">
          Sign in with your provisioned administrator credentials to manage
          platform safety and governance workflows.
        </p>
      </div>

      <div className="space-y-2.5">
        {ADMIN_PRINCIPLES.map((item) => (
          <FeatureCard
            key={item.id}
            icon={item.icon}
            title={item.title}
            description={item.description}
          />
        ))}
      </div>
    </section>
  );
}
