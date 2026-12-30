import { Building2, Compass, LogOut, Shield, Trophy, User, Users } from 'lucide-react';
import { Link, NavLink } from 'react-router-dom';
import { useLoginFlow } from '../../../hooks/useLoginFlow';
import { Button } from '../../atoms/Button';

export function AppNavHeader() {
  const { logout, isLoggingOut } = useLoginFlow();

  const navLinkClass = ({ isActive }: { isActive: boolean }): string =>
    `inline-flex items-center gap-1.5 rounded-input px-3 py-2 text-xs font-semibold tracking-[0.08em] uppercase transition-colors duration-[var(--duration-fast)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60 ${
      isActive
        ? 'border border-border-accent bg-bg-pill text-accent-bright'
        : 'border border-transparent text-text-secondary hover:bg-white/[0.04] hover:text-text-primary'
    }`;

  return (
    <header className="border-b border-border-subtle bg-bg-card/80 backdrop-blur-sm">
      <div className="mx-auto flex w-full max-w-[var(--spacing-container)] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <Link
          to="/passport"
          className="flex items-center gap-2.5 rounded-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-input border border-white/10 bg-bg-card shadow-inner">
            <svg viewBox="0 0 40 40" className="h-5 w-5" aria-hidden="true">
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
          <span className="font-display text-xl font-black italic tracking-tight leading-none">
            <span className="text-text-primary">Try</span>
            <span className="text-accent-bright">Trial</span>
          </span>
        </Link>

        <nav
          aria-label="Authenticated navigation"
          className="flex flex-wrap items-center gap-1.5 sm:gap-2"
        >
          <NavLink to="/passport" className={navLinkClass}>
            <Shield className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Passport</span>
          </NavLink>
          <NavLink to="/profile" className={navLinkClass}>
            <User className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Profile</span>
          </NavLink>
          <NavLink to="/players/profile" className={navLinkClass}>
            <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Player Profile</span>
          </NavLink>
          <NavLink to="/players/discover" className={navLinkClass}>
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Discover Players</span>
          </NavLink>
          <NavLink to="/clubs" className={navLinkClass}>
            <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clubs</span>
          </NavLink>
          <NavLink to="/clubs/my" className={navLinkClass}>
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>My Club</span>
          </NavLink>
        </nav>

        <Button
          type="button"
          variant="outline"
          size="sm"
          isLoading={isLoggingOut}
          loadingText="Signing out..."
          leftIcon={<LogOut className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={logout}
        >
          Log Out
        </Button>
      </div>
    </header>
  );
}
