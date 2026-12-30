import { ArrowUpRight, Building2, Clock, MapPin, Star } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { PlayerDiscoveryItem } from '../../../types/player.types';
import { Avatar } from '../../atoms/Avatar';
import { Badge } from '../../atoms/Badge';
import { Card } from '../../atoms/Card';
import { SkillChipList } from './SkillChipList';

export interface PlayerDiscoveryCardProps {
  player: PlayerDiscoveryItem;
}

function formatExperienceLabel(years: number | null): string {
  if (years === null) return 'Experience not specified';
  if (years === 0) return 'New / 0 yrs experience';
  if (years === 1) return '1 yr experience';
  return `${years} yrs experience`;
}

export function PlayerDiscoveryCard({ player }: PlayerDiscoveryCardProps) {
  const displayName =
    player.displayName?.trim() || player.userName?.trim() || 'TryTrial Player';
  const primaryPosition =
    player.positions.find((pos) => pos.isPrimary) ?? null;
  const secondaryPositions = player.positions.filter((pos) => !pos.isPrimary);

  return (
    <Card className="flex h-full flex-col justify-between transition-colors hover:border-white/20">
      <div className="space-y-4">
        <div className="flex items-start gap-3.5">
          <Avatar
            src={player.profileImage}
            name={displayName}
            alt={`${displayName} avatar`}
            size="md"
          />

          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="truncate font-display text-xl font-extrabold uppercase tracking-tight text-text-primary">
              {displayName}
            </h2>
            {player.userName ? (
              <p className="truncate text-xs font-medium text-text-secondary">
                @{player.userName}
              </p>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 rounded-input border border-border-subtle bg-bg-input p-3 text-xs sm:grid-cols-2">
          <div className="flex min-w-0 items-center gap-1.5 text-text-secondary">
            <MapPin
              className="h-3.5 w-3.5 shrink-0 text-accent-bright"
              aria-hidden="true"
            />
            <span className="truncate">
              {player.district ?? 'District not set'}
            </span>
          </div>
          <div className="flex min-w-0 items-center gap-1.5 text-text-secondary">
            <Clock
              className="h-3.5 w-3.5 shrink-0 text-accent-bright"
              aria-hidden="true"
            />
            <span className="truncate">
              {formatExperienceLabel(player.experienceYears)}
            </span>
          </div>
          {player.currentClub ? (
            <div className="flex min-w-0 items-center gap-1.5 text-text-secondary sm:col-span-2">
              <Building2
                className="h-3.5 w-3.5 shrink-0 text-accent-bright"
                aria-hidden="true"
              />
              <Link
                to={`/clubs/${player.currentClub.clubId}`}
                className="truncate font-semibold text-text-primary transition-colors hover:text-accent-bright"
              >
                {player.currentClub.clubName} ({player.currentClub.role})
              </Link>
            </div>
          ) : null}
        </div>

        <div className="space-y-2">
          <p className="text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
            Positions
          </p>
          {player.positions.length === 0 ? (
            <p className="text-xs text-text-muted">No positions listed</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {primaryPosition ? (
                <Badge
                  tone="crimson"
                  icon={<Star className="h-3 w-3 fill-current" aria-hidden="true" />}
                >
                  {primaryPosition.name} ({primaryPosition.code}) • Primary
                </Badge>
              ) : null}
              {secondaryPositions.map((pos) => (
                <Badge key={pos.id} tone="neutral">
                  {pos.name} ({pos.code})
                </Badge>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <p className="text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
            Skills
          </p>
          <SkillChipList
            skills={player.skills}
            emptyText="No skills listed"
            maxVisible={4}
          />
        </div>
      </div>

      <div className="mt-5 border-t border-border-subtle pt-4">
        <Link
          to={`/players/${encodeURIComponent(player.userId)}`}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-button border border-border-subtle bg-bg-input px-4 py-2.5 text-xs font-bold tracking-[0.06em] uppercase text-text-primary transition-colors hover:border-border-accent hover:bg-bg-accent-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60"
        >
          <span>View Player Profile</span>
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    </Card>
  );
}
