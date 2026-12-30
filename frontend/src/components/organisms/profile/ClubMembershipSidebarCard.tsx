import { ArrowUpRight, Shield } from 'lucide-react';
import type { ActiveClubMembershipSummary } from '../../../types/auth.types';
import { Badge } from '../../atoms/Badge';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';
import { ButtonLink } from '../../molecules/ButtonLink';

export interface ClubMembershipSidebarCardProps {
  activeClubMembership?: ActiveClubMembershipSummary | null;
}

function formatJoinedDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function ClubMembershipSidebarCard({
  activeClubMembership = null,
}: ClubMembershipSidebarCardProps) {
  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
            Club Information
          </h2>
          <p className="mt-1 text-xs text-text-secondary">
            Current club affiliation status.
          </p>
        </div>
        <Shield
          className="h-5 w-5 shrink-0 text-accent-bright"
          aria-hidden="true"
        />
      </div>

      <Divider className="my-4" />

      {activeClubMembership === null ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 rounded-input border border-border-subtle bg-bg-input p-3.5">
            <span className="text-xs font-medium text-text-secondary">
              Membership Status
            </span>
            <Badge tone="neutral">No Active Club</Badge>
          </div>

          <p className="text-xs leading-relaxed text-text-secondary">
            You do not currently have an active TryTrial club membership. Browse
            active Kerala clubs, manage invitations in your club hub, or apply
            to become a club manager.
          </p>

          <div className="flex flex-col gap-2 pt-1">
            <ButtonLink to="/clubs/my" variant="primary" size="sm">
              My Club Hub
            </ButtonLink>
            <ButtonLink to="/clubs" variant="outline" size="sm">
              Discover Clubs
            </ButtonLink>
            <ButtonLink to="/clubs/apply" variant="secondary" size="sm">
              Apply as Club Manager
            </ButtonLink>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-display text-base font-extrabold uppercase tracking-tight text-text-primary">
                  {activeClubMembership.clubName}
                </p>
                <p className="mt-0.5 text-xs text-text-secondary">
                  Joined {formatJoinedDate(activeClubMembership.joinedAt)}
                </p>
              </div>
              <Badge
                tone={
                  activeClubMembership.role === 'MANAGER'
                    ? 'crimson'
                    : 'emerald'
                }
              >
                {activeClubMembership.role}
              </Badge>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <ButtonLink
              to={`/clubs/${activeClubMembership.clubId}`}
              variant="primary"
              size="sm"
              rightIcon={
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              }
            >
              View Club
            </ButtonLink>
            <ButtonLink to="/clubs/my" variant="outline" size="sm">
              My Club Hub
            </ButtonLink>
            {activeClubMembership.role === 'MANAGER' ? (
              <ButtonLink
                to={`/clubs/${activeClubMembership.clubId}/manage`}
                variant="secondary"
                size="sm"
              >
                Manage Club
              </ButtonLink>
            ) : null}
          </div>
        </div>
      )}
    </Card>
  );
}
