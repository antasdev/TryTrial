import {
  Calendar,
  Eye,
  EyeOff,
  Mail,
  MapPin,
  Pencil,
  Phone,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { AuthSessionUser } from '../../../store/auth.store';
import {
  ACCOUNT_STATUS,
  USER_ROLE,
  type AccountStatus,
  type UserRole,
} from '../../../types/auth.types';
import type { OwnUserProfile } from '../../../types/profile.types';
import { Avatar } from '../../atoms/Avatar';
import { Badge, type BadgeTone } from '../../atoms/Badge';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';
import { ButtonLink } from '../../molecules/ButtonLink';
import { ProfileImageEditor } from './ProfileImageEditor';

export interface ProfileOverviewCardProps {
  profile: OwnUserProfile;
  account?: AuthSessionUser | null;
  enablePhotoUpload?: boolean;
  editTo?: string;
  onEditClick?: () => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
}

function formatDateOnlyUtc(dateValue: string | null): string {
  if (!dateValue) return 'Not provided';

  const parts = dateValue.split('-');
  if (parts.length !== 3) return dateValue;

  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);

  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day)
  ) {
    return dateValue;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(utcDate.getTime())) {
    return dateValue;
  }

  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(utcDate);
}

function formatLastSeenTimestamp(isoValue: string | null): string {
  if (!isoValue) return 'Not recorded yet';

  const parsed = new Date(isoValue);
  if (Number.isNaN(parsed.getTime())) {
    return 'Not recorded yet';
  }

  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(parsed);
}

function resolveRoleLabel(role?: UserRole): string {
  if (role === USER_ROLE.ADMIN) return 'Administrator';
  return 'Player Account';
}

function resolveStatusDisplay(status?: AccountStatus): {
  label: string;
  tone: BadgeTone;
} {
  switch (status) {
    case ACCOUNT_STATUS.PENDING_VERIFICATION:
      return { label: 'Pending Verification', tone: 'neutral' };
    case ACCOUNT_STATUS.INACTIVE:
      return { label: 'Inactive', tone: 'neutral' };
    case ACCOUNT_STATUS.BLOCKED:
      return { label: 'Suspended', tone: 'crimson' };
    case ACCOUNT_STATUS.ACTIVE:
    default:
      return { label: 'Active', tone: 'emerald' };
  }
}

export function ProfileOverviewCard({
  profile,
  account,
  enablePhotoUpload = false,
  editTo = '/profile/manage',
  onEditClick,
  onRefresh,
  isRefreshing = false,
}: ProfileOverviewCardProps) {
  const statusDisplay = resolveStatusDisplay(account?.status);
  const roleLabel = resolveRoleLabel(account?.role);

  const identitySummary = (
    <div className="min-w-0 flex-1 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="max-w-full break-words font-display text-2xl font-extrabold uppercase tracking-tight text-text-primary sm:text-3xl">
          {profile.displayName}
        </h1>
        <Badge tone={statusDisplay.tone} showDot>
          {statusDisplay.label}
        </Badge>
      </div>
      <p className="break-all text-sm font-medium text-text-secondary">
        @{profile.userName}
      </p>
      <p className="flex min-w-0 items-center gap-1.5 text-xs text-text-muted">
        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">
          {profile.location?.trim() || 'Location not specified'}
        </span>
      </p>
    </div>
  );

  const actionButtons = (
    <div className="flex flex-wrap items-center gap-2.5 sm:shrink-0">
      {onRefresh ? (
        <Button
          type="button"
          variant="secondary"
          size="md"
          isLoading={isRefreshing}
          loadingText="Refreshing..."
          leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={onRefresh}
        >
          Refresh
        </Button>
      ) : null}

      {onEditClick ? (
        <Button
          type="button"
          variant="primary"
          size="md"
          leftIcon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={onEditClick}
        >
          Edit Profile
        </Button>
      ) : (
        <ButtonLink
          to={editTo}
          variant="primary"
          size="md"
          fullWidth={false}
          leftIcon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          Edit Profile
        </ButtonLink>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Identity Hero Card */}
      <Card>
        {enablePhotoUpload ? (
          <div className="space-y-4">
            <ProfileImageEditor
              variant="inline"
              currentImageUrl={profile.profileImage}
              displayName={profile.displayName}
              headerContent={
                <div className="flex min-w-0 flex-1 flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  {identitySummary}
                  {actionButtons}
                </div>
              }
            />
          </div>
        ) : (
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-4 sm:gap-5">
              <Avatar
                src={profile.profileImage}
                name={profile.displayName}
                alt={`${profile.displayName} profile photo`}
                size="xl"
              />
              {identitySummary}
            </div>
            {actionButtons}
          </div>
        )}

        <Divider className="my-5" />

        <div>
          <h2 className="text-[11px] font-semibold tracking-[0.08em] uppercase text-text-muted">
            Player Bio
          </h2>
          <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-text-body">
            {profile.bio?.trim() || 'No bio added yet.'}
          </p>
        </div>
      </Card>

      {/* Profile Details & Read-Only Account Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <h2 className="font-display text-lg font-extrabold uppercase tracking-wide text-text-primary">
            Personal Details
          </h2>
          <p className="mt-0.5 text-xs text-text-secondary">
            Information visible in your TryTrial player profile settings.
          </p>

          <dl className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="min-w-0 rounded-input border border-border-subtle bg-bg-input p-3.5">
              <dt className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
                <Phone className="h-3 w-3" aria-hidden="true" />
                <span>Phone Number</span>
              </dt>
              <dd className="mt-1 break-words text-sm text-text-primary">
                {profile.phoneNo?.trim() || 'Not provided'}
              </dd>
            </div>

            <div className="min-w-0 rounded-input border border-border-subtle bg-bg-input p-3.5">
              <dt className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
                <Calendar className="h-3 w-3" aria-hidden="true" />
                <span>Date of Birth</span>
              </dt>
              <dd className="mt-1 text-sm text-text-primary">
                {formatDateOnlyUtc(profile.dateOfBirth)}
              </dd>
            </div>

            <div className="min-w-0 rounded-input border border-border-subtle bg-bg-input p-3.5">
              <dt className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
                {profile.showOnlineStatus ? (
                  <Eye className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <EyeOff className="h-3 w-3" aria-hidden="true" />
                )}
                <span>Online Status</span>
              </dt>
              <dd className="mt-1 text-sm text-text-primary">
                {profile.showOnlineStatus
                  ? 'Visible to players & scouts'
                  : 'Hidden'}
              </dd>
            </div>

            <div className="min-w-0 rounded-input border border-border-subtle bg-bg-input p-3.5">
              <dt className="text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
                Last Seen (UTC)
              </dt>
              <dd className="mt-1 text-sm text-text-primary">
                {formatLastSeenTimestamp(profile.lastSeenAt)}
              </dd>
            </div>
          </dl>
        </Card>

        <Card className="lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-extrabold uppercase tracking-wide text-text-primary">
                Account Summary
              </h2>
              <p className="mt-0.5 text-xs text-text-secondary">
                Read-only verified account details.
              </p>
            </div>
            <ShieldCheck
              className="h-5 w-5 shrink-0 text-accent-bright"
              aria-hidden="true"
            />
          </div>

          <dl className="mt-5 space-y-3">
            <div className="min-w-0 rounded-input border border-border-subtle bg-bg-input p-3.5">
              <dt className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
                <Mail className="h-3 w-3" aria-hidden="true" />
                <span>Email Address</span>
              </dt>
              <dd className="mt-1 truncate text-sm text-text-primary">
                {account?.email ?? 'Unavailable'}
              </dd>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
                <dt className="text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
                  Account Role
                </dt>
                <dd className="mt-1 text-sm text-text-primary">{roleLabel}</dd>
              </div>

              <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
                <dt className="text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
                  Account Status
                </dt>
                <dd className="mt-1 text-sm text-text-primary">
                  {statusDisplay.label}
                </dd>
              </div>
            </div>
          </dl>
        </Card>
      </div>
    </div>
  );
}
