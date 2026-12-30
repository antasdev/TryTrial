import { ArrowUpRight, MapPin, Shield, Users } from 'lucide-react';
import type { ClubSummary } from '../../../types/club.types';
import { Avatar } from '../../atoms/Avatar';
import { Badge } from '../../atoms/Badge';
import { Card } from '../../atoms/Card';
import { ButtonLink } from '../../molecules/ButtonLink';

export interface ClubCardProps {
  club: ClubSummary;
}

export function ClubCard({ club }: ClubCardProps) {
  return (
    <Card className="flex h-full flex-col justify-between transition-colors hover:border-white/20">
      <div className="space-y-4">
        <div className="flex items-start gap-3.5">
          <Avatar
            src={club.logoUrl}
            name={club.name}
            alt={`${club.name} logo`}
            size="md"
          />

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="truncate font-display text-xl font-extrabold uppercase tracking-tight text-text-primary">
                {club.name}
              </h2>
              <Badge tone="emerald" showDot>
                {club.status}
              </Badge>
            </div>
            <p className="flex items-center gap-1.5 text-xs text-text-secondary">
              <MapPin
                className="h-3.5 w-3.5 shrink-0 text-accent-bright"
                aria-hidden="true"
              />
              <span className="truncate">
                {club.location}, {club.district}
              </span>
            </p>
          </div>
        </div>

        <p className="line-clamp-3 text-xs leading-relaxed text-text-secondary">
          {club.description?.trim() || 'No club description provided.'}
        </p>

        <div className="flex items-center justify-between rounded-input border border-border-subtle bg-bg-input px-3 py-2 text-xs text-text-secondary">
          <span className="inline-flex items-center gap-1.5">
            <Users
              className="h-3.5 w-3.5 text-accent-bright"
              aria-hidden="true"
            />
            <span>{club.activeMemberCount} active members</span>
          </span>
          <Shield className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
        </div>
      </div>

      <div className="mt-5 pt-2">
        <ButtonLink
          to={`/clubs/${club.id}`}
          variant="outline"
          size="sm"
          rightIcon={<ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          View Club
        </ButtonLink>
      </div>
    </Card>
  );
}
