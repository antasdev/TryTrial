import {
  Building2,
  Clock,
  Compass,
  MapPin,
  Pencil,
  RefreshCw,
  Shield,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import type { OwnPlayerProfile } from '../../../types/player.types';
import { Badge } from '../../atoms/Badge';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';
import { ButtonLink } from '../../molecules/ButtonLink';
import { PositionBadgeList } from '../../molecules/player/PositionBadgeList';
import { SkillChipList } from '../../molecules/player/SkillChipList';

export interface OwnPlayerProfileViewProps {
  profile: OwnPlayerProfile;
  isRefreshing?: boolean;
  onRefresh?: () => void;
}

function formatExperience(years: number | null): string {
  if (years === null) return 'Not specified';
  if (years === 0) return '0 years';
  if (years === 1) return '1 year';
  return `${years} years`;
}

export function OwnPlayerProfileView({
  profile,
  isRefreshing = false,
  onRefresh,
}: OwnPlayerProfileViewProps) {
  return (
    <Card>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="crimson" showDot>
              Football Profile
            </Badge>
            <Badge tone={profile.isDiscoverable ? 'emerald' : 'neutral'} showDot>
              {profile.isDiscoverable ? 'Discoverable' : 'Hidden'}
            </Badge>
          </div>
          <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight text-text-primary sm:text-3xl">
            My Football Profile
          </h1>
          <p className="text-xs text-text-secondary">
            Your dedicated football profile across Kerala districts, playing
            positions, and skills.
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
            to="/players/profile/edit"
            variant="primary"
            size="md"
            fullWidth={false}
            leftIcon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Edit Player Profile
          </ButtonLink>

          <ButtonLink
            to="/players/discover"
            variant="outline"
            size="md"
            fullWidth={false}
            leftIcon={<Compass className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Discover Players
          </ButtonLink>
        </div>
      </div>

      <Divider className="my-5" />

      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
          <dt className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Experience</span>
          </dt>
          <dd className="mt-1.5 text-sm font-semibold text-text-primary">
            {formatExperience(profile.experienceYears)}
          </dd>
        </div>

        <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
          <dt className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            <span>District</span>
          </dt>
          <dd className="mt-1.5 text-sm font-semibold text-text-primary">
            {profile.district ?? 'Not specified'}
          </dd>
        </div>

        <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
          <dt className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
            <Shield className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Discovery Status</span>
          </dt>
          <dd className="mt-1.5 text-sm font-semibold text-text-primary">
            {profile.isDiscoverable
              ? 'Visible in Player Discovery'
              : 'Hidden from Player Discovery'}
          </dd>
        </div>

        <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
          <dt className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
            <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Current Club</span>
          </dt>
          <dd className="mt-1.5 text-sm font-semibold text-text-primary">
            {profile.currentClub ? (
              <Link
                to={`/clubs/${profile.currentClub.clubId}`}
                className="text-accent-bright hover:underline"
              >
                {profile.currentClub.clubName} ({profile.currentClub.role})
              </Link>
            ) : (
              <Link
                to="/clubs"
                className="text-text-secondary hover:text-text-primary"
              >
                Free Agent • Browse Clubs
              </Link>
            )}
          </dd>
        </div>
      </dl>

      <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <h2 className="text-[11px] font-semibold tracking-[0.08em] uppercase text-text-muted">
            Playing Positions
          </h2>
          <PositionBadgeList positions={profile.positions} />
        </div>

        <div className="space-y-2">
          <h2 className="text-[11px] font-semibold tracking-[0.08em] uppercase text-text-muted">
            Football Skills
          </h2>
          <SkillChipList skills={profile.skills} />
        </div>
      </div>
    </Card>
  );
}
