import { Building2, Clock, MapPin, Shield, Sparkles, User } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { PublicPlayerProfile } from '../../../types/player.types';
import { Avatar } from '../../atoms/Avatar';
import { Badge } from '../../atoms/Badge';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';
import { PositionBadgeList } from '../../molecules/player/PositionBadgeList';
import { SkillChipList } from '../../molecules/player/SkillChipList';

export interface PublicPlayerProfileCardProps {
  profile: PublicPlayerProfile;
}

function formatExperience(years: number | null): string {
  if (years === null) return 'Not specified';
  if (years === 0) return '0 years';
  if (years === 1) return '1 year';
  return `${years} years`;
}

export function PublicPlayerProfileCard({
  profile,
}: PublicPlayerProfileCardProps) {
  const displayName =
    profile.displayName?.trim() ||
    profile.userName?.trim() ||
    'TryTrial Player';

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <Avatar
            src={profile.profileImage}
            name={displayName}
            alt={`${displayName} profile photo`}
            size="xl"
          />

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="crimson" showDot>
                Player Profile
              </Badge>
              {profile.district ? (
                <Badge tone="neutral">{profile.district}</Badge>
              ) : null}
            </div>

            <h1 className="break-words font-display text-3xl font-extrabold uppercase tracking-tight text-text-primary sm:text-4xl">
              {displayName}
            </h1>

            {profile.userName ? (
              <p className="break-all text-sm font-medium text-text-secondary">
                @{profile.userName}
              </p>
            ) : null}

            <div className="flex flex-wrap gap-x-5 gap-y-1.5 pt-1 text-xs text-text-secondary">
              <span className="inline-flex items-center gap-1.5">
                <Clock
                  className="h-3.5 w-3.5 text-accent-bright"
                  aria-hidden="true"
                />
                <span>{formatExperience(profile.experienceYears)}</span>
              </span>
              {profile.location?.trim() ? (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin
                    className="h-3.5 w-3.5 text-accent-bright"
                    aria-hidden="true"
                  />
                  <span>{profile.location}</span>
                </span>
              ) : null}
              {profile.currentClub ? (
                <Link
                  to={`/clubs/${profile.currentClub.clubId}`}
                  className="inline-flex items-center gap-1.5 font-semibold text-text-primary transition-colors hover:text-accent-bright"
                >
                  <Building2
                    className="h-3.5 w-3.5 text-accent-bright"
                    aria-hidden="true"
                  />
                  <span>
                    {profile.currentClub.clubName} ({profile.currentClub.role})
                  </span>
                </Link>
              ) : null}
            </div>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <div className="space-y-6 lg:col-span-7">
          <Card>
            <h2 className="flex items-center gap-2 font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
              <Shield
                className="h-5 w-5 text-accent-bright"
                aria-hidden="true"
              />
              <span>Positions</span>
            </h2>
            <Divider className="my-4" />
            <PositionBadgeList positions={profile.positions} />
          </Card>

          <Card>
            <h2 className="flex items-center gap-2 font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
              <Sparkles
                className="h-5 w-5 text-accent-bright"
                aria-hidden="true"
              />
              <span>Football Skills</span>
            </h2>
            <Divider className="my-4" />
            <SkillChipList skills={profile.skills} />
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-5">
          <Card>
            <h2 className="flex items-center gap-2 font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
              <User
                className="h-5 w-5 text-accent-bright"
                aria-hidden="true"
              />
              <span>Player Bio</span>
            </h2>
            <Divider className="my-4" />
            <p className="whitespace-pre-line break-words text-sm leading-relaxed text-text-body">
              {profile.bio?.trim() || 'No public bio provided.'}
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
