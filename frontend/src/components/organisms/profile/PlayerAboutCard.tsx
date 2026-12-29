import { Clock, Eye, EyeOff, MapPin, User } from 'lucide-react';
import type { OwnUserProfile } from '../../../types/profile.types';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';

export interface PlayerAboutCardProps {
  profile: OwnUserProfile;
}

function formatLastSeenTimestamp(isoValue: string | null): string | null {
  if (!isoValue) return null;

  const parsed = new Date(isoValue);
  if (Number.isNaN(parsed.getTime())) {
    return null;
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

export function PlayerAboutCard({ profile }: PlayerAboutCardProps) {
  const formattedLastSeen = profile.showOnlineStatus
    ? formatLastSeenTimestamp(profile.lastSeenAt)
    : null;

  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
            About
          </h2>
          <p className="mt-1 text-xs text-text-secondary">
            Public-facing TryTrial user identity and availability details.
          </p>
        </div>
        <User
          className="h-5 w-5 shrink-0 text-accent-bright"
          aria-hidden="true"
        />
      </div>

      <Divider className="my-5" />

      <div className="space-y-5">
        <div>
          <h3 className="text-[11px] font-semibold tracking-[0.08em] uppercase text-text-muted">
            Bio
          </h3>
          <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-text-body">
            {profile.bio?.trim() || 'No bio added yet.'}
          </p>
        </div>

        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="min-w-0 rounded-input border border-border-subtle bg-bg-input p-3.5">
            <dt className="text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
              Display Name
            </dt>
            <dd className="mt-1 break-words text-sm text-text-primary">
              {profile.displayName}
            </dd>
          </div>

          <div className="min-w-0 rounded-input border border-border-subtle bg-bg-input p-3.5">
            <dt className="text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
              Username
            </dt>
            <dd className="mt-1 break-all text-sm text-text-primary">
              @{profile.userName}
            </dd>
          </div>

          <div className="min-w-0 rounded-input border border-border-subtle bg-bg-input p-3.5">
            <dt className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
              <MapPin className="h-3 w-3" aria-hidden="true" />
              <span>Location</span>
            </dt>
            <dd className="mt-1 break-words text-sm text-text-primary">
              {profile.location?.trim() || 'Location not specified'}
            </dd>
          </div>

          <div className="min-w-0 rounded-input border border-border-subtle bg-bg-input p-3.5">
            <dt className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
              {profile.showOnlineStatus ? (
                <Eye className="h-3 w-3 text-success-light" aria-hidden="true" />
              ) : (
                <EyeOff className="h-3 w-3" aria-hidden="true" />
              )}
              <span>Presence Visibility</span>
            </dt>
            <dd className="mt-1 text-sm text-text-primary">
              {profile.showOnlineStatus ? (
                formattedLastSeen ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
                    <span>Last seen {formattedLastSeen} UTC</span>
                  </span>
                ) : (
                  'Online visibility enabled'
                )
              ) : (
                'Online status hidden'
              )}
            </dd>
          </div>
        </dl>
      </div>
    </Card>
  );
}
