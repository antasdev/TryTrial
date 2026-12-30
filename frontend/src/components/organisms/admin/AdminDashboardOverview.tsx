import { LockKeyhole, ShieldCheck, Users } from 'lucide-react';
import type { AuthSessionUser } from '../../../store/auth.store';
import { Badge } from '../../atoms/Badge';
import { Card } from '../../atoms/Card';
import { ButtonLink } from '../../molecules/ButtonLink';

export interface AdminDashboardOverviewProps {
  currentUser: AuthSessionUser | null;
}

export function AdminDashboardOverview({
  currentUser,
}: AdminDashboardOverviewProps) {
  const displayName =
    currentUser?.displayName?.trim() ||
    currentUser?.userName?.trim() ||
    currentUser?.email ||
    'Administrator';

  return (
    <div className="space-y-6">
      <Card className="p-6 sm:p-8">
        <Badge
          tone="crimson"
          showDot
          icon={<ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          TRYTRIAL ADMIN CONSOLE
        </Badge>

        <h1 className="mt-4 font-display text-3xl font-extrabold tracking-tight text-text-primary sm:text-4xl">
          Welcome, {displayName}
        </h1>

        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-text-secondary">
          You are signed in to the protected TryTrial administrator workspace.
          This foundation verifies administrator session state, RBAC route
          guards, and token lifecycle management.
        </p>
      </Card>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card className="p-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-input border border-border-accent bg-bg-pill text-accent-bright">
                <LockKeyhole className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-bold text-text-primary">
                  Administrator Identity
                </h2>
                <p className="text-xs text-text-secondary">
                  Verified from your active backend session
                </p>
              </div>
            </div>
            <Badge tone="emerald">Authenticated</Badge>
          </div>

          {currentUser ? (
            <dl className="mt-5 space-y-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-2.5">
                <dt className="text-xs font-semibold tracking-[0.08em] uppercase text-text-secondary">
                  Display Name
                </dt>
                <dd className="font-medium text-text-primary">
                  {currentUser.displayName}
                </dd>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-2.5">
                <dt className="text-xs font-semibold tracking-[0.08em] uppercase text-text-secondary">
                  Email
                </dt>
                <dd className="font-mono text-xs text-text-primary">
                  {currentUser.email}
                </dd>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-2.5">
                <dt className="text-xs font-semibold tracking-[0.08em] uppercase text-text-secondary">
                  Username
                </dt>
                <dd className="font-mono text-xs text-text-primary">
                  @{currentUser.userName}
                </dd>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-xs font-semibold tracking-[0.08em] uppercase text-text-secondary">
                  Role & Status
                </dt>
                <dd className="flex items-center gap-2">
                  <Badge tone="crimson">{currentUser.role}</Badge>
                  <Badge tone="emerald">{currentUser.status}</Badge>
                </dd>
              </div>
            </dl>
          ) : null}
        </Card>

        <Card className="p-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-input border border-border-subtle bg-white/[0.04] text-text-secondary">
                <Users className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-bold text-text-primary">
                  Governance Modules
                </h2>
                <p className="text-xs text-text-secondary">
                  Current stage capabilities
                </p>
              </div>
            </div>
            <Badge tone="emerald">Stage 4 Active</Badge>
          </div>

          <ul className="mt-5 space-y-3 text-sm">
            <li className="rounded-input border border-border-accent/40 bg-white/[0.03] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-text-primary">
                  Admin Authentication & Route Guard
                </span>
                <Badge tone="emerald">Available</Badge>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-text-secondary">
                Dedicated `/admin/login` authentication, `ADMIN` role
                verification, and automatic silent session restoration.
              </p>
            </li>

            <li className="rounded-input border border-border-accent/40 bg-white/[0.03] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-text-primary">
                  User Management Workspace
                </span>
                <Badge tone="emerald">Available</Badge>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-text-secondary">
                Inspect registered users with server-side search, filters,
                sorting, pagination, suspension, and reactivation controls.
              </p>
              <div className="mt-3">
                <ButtonLink
                  to="/admin/users"
                  variant="outline"
                  size="sm"
                  fullWidth={false}
                >
                  Open User Management
                </ButtonLink>
              </div>
            </li>

            <li className="rounded-input border border-border-accent/40 bg-white/[0.03] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-text-primary">
                  Manager Application Review
                </span>
                <Badge tone="emerald">Available</Badge>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-text-secondary">
                Review club manager applications, inspect uploaded proof
                documents, and approve or reject with documented reasons.
              </p>
              <div className="mt-3">
                <ButtonLink
                  to="/admin/manager-applications"
                  variant="outline"
                  size="sm"
                  fullWidth={false}
                >
                  Open Manager Applications
                </ButtonLink>
              </div>
            </li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
