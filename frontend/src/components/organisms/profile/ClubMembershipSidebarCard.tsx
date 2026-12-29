import { Shield } from 'lucide-react';
import { Badge } from '../../atoms/Badge';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';

export interface ClubMembershipSidebarCardProps {
  activeClubMembership?: null;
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
            You do not currently have an active TryTrial club membership. Club
            invitations, join requests, and manager applications will appear here
            once club features are implemented.
          </p>
        </div>
      ) : null}
    </Card>
  );
}
