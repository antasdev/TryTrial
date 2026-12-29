import { MapPin, Pencil, RefreshCw } from 'lucide-react';
import type { AuthSessionUser } from '../../../store/auth.store';
import {
  ACCOUNT_STATUS,
  type AccountStatus,
} from '../../../types/auth.types';
import type { OwnUserProfile } from '../../../types/profile.types';
import { Avatar } from '../../atoms/Avatar';
import { Badge, type BadgeTone } from '../../atoms/Badge';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { ButtonLink } from '../../molecules/ButtonLink';
import { ProfileImageEditor } from './ProfileImageEditor';

export interface ProfileCoverHeaderProps {
  profile: OwnUserProfile;
  account?: AuthSessionUser | null;
  enablePhotoUpload?: boolean;
  editTo?: string;
  onRefresh?: () => void;
  isRefreshing?: boolean;
}

function resolveStatusBadge(status?: AccountStatus): {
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

export function ProfileCoverHeader({
  profile,
  account,
  enablePhotoUpload = true,
  editTo = '/profile/manage',
  onRefresh,
  isRefreshing = false,
}: ProfileCoverHeaderProps) {
  const statusBadge = resolveStatusBadge(account?.status);

  const headerDetails = (
    <div className="min-w-0 flex-1 space-y-2 pt-1">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="max-w-full break-words font-display text-2xl font-extrabold uppercase tracking-tight text-text-primary sm:text-3xl">
              {profile.displayName}
            </h1>
            <Badge tone={statusBadge.tone} showDot>
              {statusBadge.label}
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

        <div className="flex flex-wrap items-center gap-2.5 sm:shrink-0">
          {onRefresh ? (
            <Button
              type="button"
              variant="secondary"
              size="md"
              isLoading={isRefreshing}
              loadingText="Refreshing..."
              leftIcon={
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              }
              onClick={onRefresh}
            >
              Refresh
            </Button>
          ) : null}

          <ButtonLink
            to={editTo}
            variant="primary"
            size="md"
            fullWidth={false}
            leftIcon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Edit Profile
          </ButtonLink>
        </div>
      </div>

      <p className="max-w-3xl whitespace-pre-line break-words text-sm leading-relaxed text-text-body">
        {profile.bio?.trim() || 'No bio added yet.'}
      </p>
    </div>
  );

  return (
    <Card className="overflow-hidden !p-0">
      {/* Default Stadium Cover Backdrop (static artwork; cover uploads require backend support) */}
      <div
        aria-hidden="true"
        className="relative h-32 w-full overflow-hidden border-b border-border-subtle bg-bg-secondary sm:h-40"
      >
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_22%_15%,rgba(225,29,46,0.28),transparent_55%),radial-gradient(ellipse_at_78%_10%,rgba(255,255,255,0.12),transparent_48%),linear-gradient(180deg,#121218_0%,#09090c_100%)]" />
        <svg
          viewBox="0 0 1200 220"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full opacity-20"
        >
          <path
            d="M0 190 Q600 130 1200 190"
            stroke="#ffffff"
            strokeWidth="1.5"
            fill="none"
          />
          <circle
            cx="600"
            cy="210"
            r="85"
            stroke="#e11d2e"
            strokeWidth="1.5"
            fill="none"
          />
          <line
            x1="600"
            y1="120"
            x2="600"
            y2="220"
            stroke="#ffffff"
            strokeWidth="1"
          />
        </svg>

        <div className="relative z-10 flex items-center justify-end p-4">
          <span className="rounded-input border border-border-subtle bg-bg-card/85 px-2.5 py-1 text-[10px] font-semibold tracking-[0.14em] uppercase text-text-secondary backdrop-blur-sm">
            User Profile
          </span>
        </div>
      </div>

      {/* Overlapping Identity Row */}
      <div className="px-5 pb-6 pt-4 sm:px-7 sm:pb-7">
        {enablePhotoUpload ? (
          <div className="-mt-12 sm:-mt-14">
            <ProfileImageEditor
              variant="inline"
              currentImageUrl={profile.profileImage}
              displayName={profile.displayName}
              headerContent={
                <div className="min-w-0 flex-1 sm:pt-8">{headerDetails}</div>
              }
            />
          </div>
        ) : (
          <div className="-mt-12 flex flex-col gap-4 sm:-mt-14 sm:flex-row sm:items-start sm:gap-5">
            <Avatar
              src={profile.profileImage}
              name={profile.displayName}
              alt={`${profile.displayName} profile photo`}
              size="xl"
              className="ring-4 ring-bg-card"
            />
            <div className="min-w-0 flex-1 sm:pt-8">{headerDetails}</div>
          </div>
        )}
      </div>
    </Card>
  );
}
