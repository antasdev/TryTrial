import { FileCheck2, LayoutDashboard, ShieldCheck, Users } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import type { AuthSessionUser } from '../../../store/auth.store';
import { Badge } from '../../atoms/Badge';

export interface AdminSidebarProps {
  currentUser: AuthSessionUser | null;
}

export function AdminSidebar({ currentUser }: AdminSidebarProps) {
  const sidebarLinkClass = ({ isActive }: { isActive: boolean }): string =>
    `flex items-center justify-between gap-2 rounded-input px-3 py-2 text-xs font-semibold transition-colors duration-[var(--duration-fast)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60 ${
      isActive
        ? 'border-l-2 border-accent-bright bg-bg-pill/80 text-text-primary'
        : 'border-l-2 border-transparent text-text-secondary hover:bg-white/[0.04] hover:text-text-primary'
    }`;

  return (
    <div className="flex h-full flex-col justify-between gap-6 p-4 lg:py-5">
      <div>
        <p className="px-3 pb-2.5 text-[10px] font-semibold tracking-[0.16em] uppercase text-text-muted">
          CONTROL PANEL
        </p>

        <nav aria-label="Admin sidebar navigation" className="space-y-1">
          <NavLink to="/admin" end className={sidebarLinkClass}>
            <span className="flex items-center gap-2.5">
              <LayoutDashboard
                className="h-4 w-4 text-text-secondary"
                aria-hidden="true"
              />
              <span>Dashboard</span>
            </span>
          </NavLink>

          <NavLink to="/admin/users" className={sidebarLinkClass}>
            <span className="flex items-center gap-2.5">
              <Users
                className="h-4 w-4 text-accent-bright"
                aria-hidden="true"
              />
              <span>User Management</span>
            </span>
          </NavLink>

          <NavLink to="/admin/manager-applications" className={sidebarLinkClass}>
            <span className="flex items-center gap-2.5">
              <FileCheck2
                className="h-4 w-4 text-accent-bright"
                aria-hidden="true"
              />
              <span>Manager Applications</span>
            </span>
          </NavLink>
        </nav>
      </div>

      {currentUser ? (
        <div className="rounded-card border border-border-subtle bg-bg-card/90 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-text-primary">
              Verified Session
            </span>
            <span className="flex h-5 w-5 items-center justify-center rounded-full border border-border-accent bg-bg-accent-subtle text-accent-bright">
              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            </span>
          </div>

          <p className="mt-1.5 text-[11px] leading-relaxed text-text-muted">
            Authenticated administrator session with active RBAC verification.
          </p>

          <dl className="mt-3 space-y-1.5 border-t border-border-subtle pt-2.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-text-secondary">Role</dt>
              <dd>
                <Badge tone="crimson">{currentUser.role}</Badge>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-text-secondary">Status</dt>
              <dd>
                <Badge tone="emerald">{currentUser.status}</Badge>
              </dd>
            </div>
            {currentUser.userName ? (
              <div className="flex items-center justify-between gap-2">
                <dt className="text-text-secondary">Handle</dt>
                <dd className="truncate font-mono text-text-primary">
                  @{currentUser.userName}
                </dd>
              </div>
            ) : null}
          </dl>
        </div>
      ) : null}
    </div>
  );
}
