import { LayoutDashboard, LogOut, ShieldCheck, Users } from 'lucide-react';
import { Link, NavLink } from 'react-router-dom';
import type { AuthSessionUser } from '../../../store/auth.store';
import { Avatar } from '../../atoms/Avatar';
import { Badge } from '../../atoms/Badge';
import { Button } from '../../atoms/Button';

export interface AdminHeaderProps {
  currentUser: AuthSessionUser | null;
  isLoggingOut: boolean;
  onLogout: () => Promise<void> | void;
}

export function AdminHeader({
  currentUser,
  isLoggingOut,
  onLogout,
}: AdminHeaderProps) {
  const navLinkClass = ({ isActive }: { isActive: boolean }): string =>
    `inline-flex items-center gap-1.5 rounded-input px-2.5 py-1.5 text-[11px] font-semibold tracking-[0.08em] uppercase transition-colors duration-[var(--duration-fast)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60 ${
      isActive
        ? 'border border-border-accent bg-bg-pill text-accent-bright'
        : 'border border-transparent text-text-secondary hover:bg-white/[0.04] hover:text-text-primary'
    }`;

  const displayIdentity =
    currentUser?.displayName?.trim() ||
    currentUser?.userName?.trim() ||
    currentUser?.email ||
    'Administrator';

  return (
    <header className="border-b border-border-subtle bg-bg-card/95 backdrop-blur-sm">
      <div className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <Link
            to="/admin"
            className="flex items-center gap-2.5 rounded-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-input border border-white/10 bg-bg-input shadow-inner">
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

          <Badge
            tone="crimson"
            icon={<ShieldCheck className="h-3 w-3" aria-hidden="true" />}
            className="rounded-input px-2 py-0.5 text-[10px]"
          >
            ADMIN
          </Badge>
        </div>

        <nav
          aria-label="Admin header navigation"
          className="flex items-center gap-1.5 lg:hidden"
        >
          <NavLink to="/admin" end className={navLinkClass}>
            <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Dashboard</span>
          </NavLink>

          <NavLink to="/admin/users" className={navLinkClass}>
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>User Management</span>
          </NavLink>
        </nav>

        <div className="flex items-center gap-3">
          {currentUser ? (
            <div className="hidden items-center gap-2.5 sm:flex">
              <Avatar
                src={currentUser.profileImageUrl}
                name={displayIdentity}
                size="sm"
              />
              <div className="text-right leading-tight">
                <p className="text-xs font-semibold text-text-primary">
                  {displayIdentity}
                </p>
                <p className="text-[11px] text-text-secondary">
                  {currentUser.email}
                </p>
              </div>
            </div>
          ) : null}

          <Button
            type="button"
            variant="outline"
            size="sm"
            fullWidth={false}
            isLoading={isLoggingOut}
            loadingText="Signing out..."
            leftIcon={<LogOut className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => void onLogout()}
          >
            Log Out
          </Button>
        </div>
      </div>
    </header>
  );
}
