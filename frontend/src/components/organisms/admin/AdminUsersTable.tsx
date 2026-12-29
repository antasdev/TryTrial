import { Ban, ShieldAlert, ShieldCheck } from 'lucide-react';
import {
  canReactivateAdminTarget,
  canSuspendAdminTarget,
  formatAdminUserDisplayName,
} from '../../../hooks/useAdminUsers';
import type { AdminUserSummaryItem } from '../../../types/adminUsers.types';
import {
  ACCOUNT_STATUS,
  USER_ROLE,
  type AccountStatus,
  type UserRole,
} from '../../../types/auth.types';
import { Avatar } from '../../atoms/Avatar';
import { Badge, type BadgeTone } from '../../atoms/Badge';
import { Button } from '../../atoms/Button';

export interface AdminUsersTableProps {
  users: AdminUserSummaryItem[];
  currentAdminId?: string | null;
  onRequestSuspend: (user: AdminUserSummaryItem) => void;
  onRequestReactivate: (user: AdminUserSummaryItem) => void;
}

function getStatusBadgeProps(status: AccountStatus): {
  tone: BadgeTone;
  className: string;
} {
  switch (status) {
    case ACCOUNT_STATUS.ACTIVE:
      return {
        tone: 'neutral',
        className: 'border-border-strong bg-transparent text-text-primary',
      };
    case ACCOUNT_STATUS.BLOCKED:
      return {
        tone: 'crimson',
        className: 'border-accent bg-accent text-white',
      };
    case ACCOUNT_STATUS.PENDING_VERIFICATION:
      return {
        tone: 'neutral',
        className: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
      };
    case ACCOUNT_STATUS.INACTIVE:
    default:
      return {
        tone: 'neutral',
        className: 'border-border-subtle bg-transparent text-text-muted',
      };
  }
}

function getRoleBadgeProps(role: UserRole): {
  tone: BadgeTone;
  className: string;
} {
  if (role === USER_ROLE.ADMIN) {
    return {
      tone: 'crimson',
      className: 'border-accent bg-accent text-white font-bold',
    };
  }

  return {
    tone: 'neutral',
    className: 'border-border-accent/60 bg-bg-accent-subtle/40 text-zinc-200',
  };
}

function getAvatarToneClass(user: AdminUserSummaryItem): string {
  if (
    user.status === ACCOUNT_STATUS.BLOCKED ||
    user.role === USER_ROLE.ADMIN
  ) {
    return 'border-accent bg-accent text-white';
  }
  if (user.status === ACCOUNT_STATUS.INACTIVE) {
    return 'border-border-subtle bg-bg-input text-text-secondary';
  }
  return 'border-border-accent bg-bg-accent-subtle text-text-primary';
}

function formatJoinedDate(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return '—';
  }
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    timeZone: 'UTC',
  }).format(parsed);
}

export function AdminUsersTable({
  users,
  currentAdminId,
  onRequestSuspend,
  onRequestReactivate,
}: AdminUsersTableProps) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[780px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-border-subtle text-[10px] font-semibold tracking-[0.12em] uppercase text-text-muted">
            <th scope="col" className="px-5 py-3.5">
              User / Handle
            </th>
            <th scope="col" className="px-4 py-3.5">
              Email
            </th>
            <th scope="col" className="px-4 py-3.5">
              Role
            </th>
            <th scope="col" className="px-4 py-3.5">
              Status
            </th>
            <th scope="col" className="px-4 py-3.5">
              Email Verification
            </th>
            <th scope="col" className="px-4 py-3.5">
              Joined
            </th>
            <th scope="col" className="px-5 py-3.5 text-right">
              Actions
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border-subtle">
          {users.map((user) => {
            const displayName = formatAdminUserDisplayName(user);
            const isCurrentAdmin = user.id === currentAdminId;
            const showSuspend = canSuspendAdminTarget(user, currentAdminId);
            const showReactivate = canReactivateAdminTarget(
              user,
              currentAdminId,
            );
            const statusProps = getStatusBadgeProps(user.status);
            const roleProps = getRoleBadgeProps(user.role);

            return (
              <tr
                key={user.id}
                className="transition-colors hover:bg-white/[0.02]"
              >
                <td className="px-5 py-4 align-middle">
                  <div className="flex min-w-[180px] items-center gap-3">
                    <Avatar
                      name={displayName}
                      size="sm"
                      className={getAvatarToneClass(user)}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-semibold text-text-primary">
                          {displayName}
                        </span>
                        {user.status === ACCOUNT_STATUS.BLOCKED ? (
                          <Ban
                            className="h-3.5 w-3.5 shrink-0 text-accent-bright"
                            aria-label="Account blocked"
                          />
                        ) : null}
                        {isCurrentAdmin ? (
                          <Badge tone="neutral" className="px-2 py-0.5 text-[9px]">
                            You
                          </Badge>
                        ) : null}
                      </div>
                      <p className="mt-0.5 truncate font-mono text-xs text-text-muted">
                        {user.profile?.userName
                          ? `@${user.profile.userName}`
                          : 'No profile handle'}
                      </p>
                    </div>
                  </div>
                </td>

                <td className="px-4 py-4 align-middle font-mono text-xs text-text-secondary">
                  {user.email}
                </td>

                <td className="px-4 py-4 align-middle whitespace-nowrap">
                  <Badge
                    tone={roleProps.tone}
                    className={`px-2.5 py-0.5 text-[10px] ${roleProps.className}`}
                  >
                    {user.role}
                  </Badge>
                </td>

                <td className="px-4 py-4 align-middle whitespace-nowrap">
                  <Badge
                    tone={statusProps.tone}
                    className={`px-2.5 py-0.5 text-[10px] ${statusProps.className}`}
                  >
                    {user.status}
                  </Badge>
                </td>

                <td className="px-4 py-4 align-middle whitespace-nowrap">
                  {user.emailVerifiedAt ? (
                    <Badge tone="emerald" className="px-2.5 py-0.5 text-[10px]">
                      Verified
                    </Badge>
                  ) : (
                    <Badge
                      tone="neutral"
                      className="border-amber-500/35 bg-amber-500/10 px-2.5 py-0.5 text-[10px] text-amber-300"
                    >
                      Pending
                    </Badge>
                  )}
                </td>

                <td className="px-4 py-4 align-middle whitespace-nowrap text-xs text-text-secondary tabular-nums">
                  {formatJoinedDate(user.createdAt)}
                </td>

                <td className="px-5 py-4 align-middle whitespace-nowrap text-right">
                  {showSuspend || showReactivate ? (
                    <div className="inline-flex items-center justify-end gap-2">
                      {showSuspend ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          fullWidth={false}
                          leftIcon={
                            <ShieldAlert
                              className="h-3.5 w-3.5 text-error"
                              aria-hidden="true"
                            />
                          }
                          onClick={() => onRequestSuspend(user)}
                          className="rounded-full border-error-border/50 px-3 text-[11px] text-red-200 hover:bg-error-surface/60"
                        >
                          Suspend
                        </Button>
                      ) : null}

                      {showReactivate ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          fullWidth={false}
                          leftIcon={
                            <ShieldCheck
                              className="h-3.5 w-3.5 text-emerald-400"
                              aria-hidden="true"
                            />
                          }
                          onClick={() => onRequestReactivate(user)}
                          className="rounded-full border-success/40 px-3 text-[11px] text-emerald-200 hover:bg-success/10"
                        >
                          Reactivate
                        </Button>
                      ) : null}
                    </div>
                  ) : (
                    <span className="text-xs text-text-muted">No actions</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
