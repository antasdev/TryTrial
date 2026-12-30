import { Link } from 'react-router-dom';

export function PlatformFooter() {
  const year = new Date().getUTCFullYear();

  return (
    <footer className="mt-10 border-t border-border-subtle bg-bg-card/85">
      <div className="mx-auto w-full max-w-[var(--spacing-container)] px-4 py-8 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-5">
            <Link
              to="/passport"
              className="inline-flex items-center gap-2.5 rounded-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-input border border-white/10 bg-bg-input">
                <svg viewBox="0 0 40 40" className="h-4 w-4" aria-hidden="true">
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
              <span className="font-display text-lg font-black italic tracking-tight leading-none">
                <span className="text-text-primary">Try</span>
                <span className="text-accent-bright">Trial</span>
              </span>
            </Link>
            <p className="max-w-sm text-xs leading-relaxed text-text-secondary">
              Connect football players, club managers, and local football
              communities across India with TryTrial.
            </p>
          </div>

          <div className="space-y-2.5 lg:col-span-3">
            <h2 className="text-[11px] font-semibold tracking-[0.12em] uppercase text-text-muted">
              Platform
            </h2>
            <ul className="space-y-2 text-xs">
              <li>
                <Link
                  to="/passport"
                  className="text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60"
                >
                  Digital Passport
                </Link>
              </li>
              <li>
                <Link
                  to="/profile"
                  className="text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60"
                >
                  User Profile
                </Link>
              </li>
              <li>
                <Link
                  to="/profile/manage"
                  className="text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60"
                >
                  Profile Management
                </Link>
              </li>
              <li>
                <Link
                  to="/players/discover"
                  className="text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60"
                >
                  Discover Players
                </Link>
              </li>
              <li>
                <Link
                  to="/clubs"
                  className="text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60"
                >
                  Discover Clubs
                </Link>
              </li>
              <li>
                <Link
                  to="/clubs/my"
                  className="text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60"
                >
                  My Club
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5 lg:col-span-4">
            <h2 className="text-[11px] font-semibold tracking-[0.12em] uppercase text-text-muted">
              Preferences &amp; Security
            </h2>
            <ul className="space-y-2 text-xs">
              <li>
                <Link
                  to="/profile/manage#profile-information"
                  className="text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60"
                >
                  Edit Personal Information
                </Link>
              </li>
              <li>
                <Link
                  to="/profile/manage#privacy-visibility"
                  className="text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60"
                >
                  Online Visibility Controls
                </Link>
              </li>
              <li>
                <Link
                  to="/profile/manage#security-password"
                  className="text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60"
                >
                  Account &amp; Credential Summary
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-2 border-t border-border-subtle pt-5 text-[11px] text-text-muted sm:flex-row sm:items-center sm:justify-between">
          <p>&copy; {year} TryTrial. All rights reserved.</p>
          <p className="font-semibold tracking-[0.1em] uppercase">
            TryTrial Platform
          </p>
        </div>
      </div>
    </footer>
  );
}
