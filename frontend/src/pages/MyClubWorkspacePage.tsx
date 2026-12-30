import { useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  History,
  LogOut,
  Mail,
  Send,
  Shield,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Alert } from '../components/atoms/Alert';
import { Badge } from '../components/atoms/Badge';
import { Button } from '../components/atoms/Button';
import { Card } from '../components/atoms/Card';
import { Divider } from '../components/atoms/Divider';
import { Loader } from '../components/atoms/Loader';
import { ButtonLink } from '../components/molecules/ButtonLink';
import { ClubTransferSection } from '../components/organisms/clubs/ClubTransferSection';
import { PlatformFooter } from '../components/organisms/layout/PlatformFooter';
import { AuthenticatedPageTemplate } from '../components/templates/AuthenticatedPageTemplate';
import {
  mapClubErrorMessage,
  useAcceptInvitationMutation,
  useCancelJoinRequestMutation,
  useCurrentManagerTransfer,
  useDeclineInvitationMutation,
  useLeaveClubMutation,
  useMyActiveMembership,
  useOwnJoinRequests,
  useOwnMembershipHistory,
  useReceivedInvitations,
} from '../hooks/useClubs';
import { useAuthStore } from '../store/auth.store';

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function MyClubWorkspacePage() {
  const currentUser = useAuthStore((state) => state.currentUser);
  const myMembershipQuery = useMyActiveMembership();
  const receivedInvitationsQuery = useReceivedInvitations();
  const ownJoinRequestsQuery = useOwnJoinRequests();
  const ownHistoryQuery = useOwnMembershipHistory();

  const activeMembership = myMembershipQuery.data;
  const activeClubId = activeMembership?.club.id;

  const currentTransferQuery = useCurrentManagerTransfer(
    activeClubId,
    Boolean(activeClubId),
  );

  const leaveClubMutation = useLeaveClubMutation();
  const acceptInvitationMutation = useAcceptInvitationMutation();
  const declineInvitationMutation = useDeclineInvitationMutation();
  const cancelJoinRequestMutation = useCancelJoinRequestMutation();

  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const handleLeaveClub = async () => {
    if (!activeClubId || leaveClubMutation.isPending) return;
    setActionError(null);
    setActionSuccess(null);
    try {
      await leaveClubMutation.mutateAsync(activeClubId);
      setActionSuccess('You have left the club.');
    } catch (error: unknown) {
      setActionError(mapClubErrorMessage(error, 'Could not leave club.'));
    }
  };

  const handleAcceptInvitation = async (invitationId: string) => {
    setActionError(null);
    setActionSuccess(null);
    try {
      await acceptInvitationMutation.mutateAsync(invitationId);
      setActionSuccess('Invitation accepted! Welcome to your new club.');
    } catch (error: unknown) {
      setActionError(
        mapClubErrorMessage(error, 'Could not accept invitation.'),
      );
    }
  };

  const handleDeclineInvitation = async (invitationId: string) => {
    setActionError(null);
    setActionSuccess(null);
    try {
      await declineInvitationMutation.mutateAsync(invitationId);
      setActionSuccess('Invitation declined.');
    } catch (error: unknown) {
      setActionError(
        mapClubErrorMessage(error, 'Could not decline invitation.'),
      );
    }
  };

  const handleCancelJoinRequest = async (requestId: string) => {
    setActionError(null);
    setActionSuccess(null);
    try {
      await cancelJoinRequestMutation.mutateAsync(requestId);
      setActionSuccess('Join request cancelled.');
    } catch (error: unknown) {
      setActionError(
        mapClubErrorMessage(error, 'Could not cancel join request.'),
      );
    }
  };

  const invitations = receivedInvitationsQuery.data?.items ?? [];
  const joinRequests = ownJoinRequestsQuery.data?.items ?? [];
  const history = ownHistoryQuery.data?.items ?? [];

  return (
    <AuthenticatedPageTemplate footer={<PlatformFooter />}>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.14em] uppercase text-accent-bright">
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              <span>TryTrial • Personal Club Hub</span>
            </p>
            <h1 className="font-display text-3xl font-extrabold uppercase tracking-tight text-text-primary sm:text-4xl">
              My Club &amp; Memberships
            </h1>
            <p className="text-sm text-text-secondary">
              Manage your active club membership, received invitations, join
              requests, and membership history.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <ButtonLink to="/clubs" variant="outline" size="md" fullWidth={false}>
              Discover Clubs
            </ButtonLink>
            <ButtonLink
              to="/clubs/apply"
              variant="primary"
              size="md"
              fullWidth={false}
            >
              Apply as Manager
            </ButtonLink>
          </div>
        </div>

        {actionError ? <Alert variant="error">{actionError}</Alert> : null}
        {actionSuccess ? (
          <Alert variant="success">{actionSuccess}</Alert>
        ) : null}

        {/* Active Membership */}
        <Card>
          <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
            Active Club Membership
          </h2>
          <Divider className="my-4" />
          {myMembershipQuery.isLoading ? (
            <Loader size="md" label="Loading membership..." />
          ) : !activeMembership ? (
            <div className="space-y-3">
              <p className="text-sm text-text-secondary">
                You are not currently an active member of any club.
              </p>
              <ButtonLink
                to="/clubs"
                variant="outline"
                size="sm"
                fullWidth={false}
              >
                Browse Active Clubs
              </ButtonLink>
            </div>
          ) : (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/clubs/${activeMembership.club.id}`}
                    className="font-display text-2xl font-extrabold uppercase tracking-tight text-text-primary hover:text-accent-bright"
                  >
                    {activeMembership.club.name}
                  </Link>
                  <Badge
                    tone={
                      activeMembership.membership.role === 'MANAGER'
                        ? 'crimson'
                        : 'emerald'
                    }
                  >
                    {activeMembership.membership.role}
                  </Badge>
                </div>
                <p className="text-xs text-text-secondary">
                  {activeMembership.club.district} • Joined{' '}
                  {formatDate(activeMembership.membership.joinedAt)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <ButtonLink
                  to={`/clubs/${activeMembership.club.id}`}
                  variant="outline"
                  size="sm"
                  fullWidth={false}
                  rightIcon={
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  }
                >
                  View Club
                </ButtonLink>
                {activeMembership.membership.role === 'MANAGER' ? (
                  <ButtonLink
                    to={`/clubs/${activeMembership.club.id}/manage`}
                    variant="primary"
                    size="sm"
                    fullWidth={false}
                  >
                    Manage Club
                  </ButtonLink>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  isLoading={leaveClubMutation.isPending}
                  leftIcon={<LogOut className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={() => void handleLeaveClub()}
                >
                  Leave Club
                </Button>
              </div>
            </div>
          )}
        </Card>

        {/* Pending Manager Transfer (if user is in an active club with a transfer) */}
        {activeClubId && currentTransferQuery.data && currentUser ? (
          <ClubTransferSection
            clubId={activeClubId}
            currentUserId={currentUser.id}
            isCurrentManager={
              activeMembership?.membership.role === 'MANAGER'
            }
            activePlayers={[]}
            currentTransfer={currentTransferQuery.data}
          />
        ) : null}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Received Invitations */}
          <Card>
            <h2 className="flex items-center gap-2 font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
              <Mail className="h-5 w-5 text-accent-bright" aria-hidden="true" />
              <span>Received Invitations</span>
            </h2>
            <Divider className="my-4" />
            {receivedInvitationsQuery.isLoading ? (
              <Loader size="sm" label="Loading invitations..." />
            ) : invitations.length === 0 ? (
              <p className="text-sm text-text-secondary">
                No club invitations received.
              </p>
            ) : (
              <ul className="space-y-3">
                {invitations.map((inv) => (
                  <li
                    key={inv.id}
                    className="rounded-input border border-border-subtle bg-bg-input p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <Link
                          to={`/clubs/${inv.club.id}`}
                          className="font-semibold text-text-primary hover:text-accent-bright"
                        >
                          {inv.club.name} ({inv.club.district})
                        </Link>
                        <p className="mt-0.5 text-text-secondary">
                          Invited by{' '}
                          {inv.inviter.displayName ??
                            inv.inviter.userName ??
                            'Manager'}{' '}
                          • Expires {formatDate(inv.expiresAt)}
                        </p>
                      </div>
                      <Badge
                        tone={
                          inv.status === 'ACCEPTED'
                            ? 'emerald'
                            : inv.status === 'PENDING'
                              ? 'neutral'
                              : 'crimson'
                        }
                      >
                        {inv.status}
                      </Badge>
                    </div>
                    {inv.status === 'PENDING' ? (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          isLoading={acceptInvitationMutation.isPending}
                          leftIcon={
                            <CheckCircle2
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          }
                          onClick={() => void handleAcceptInvitation(inv.id)}
                        >
                          Accept
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          isLoading={declineInvitationMutation.isPending}
                          leftIcon={
                            <XCircle
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          }
                          onClick={() => void handleDeclineInvitation(inv.id)}
                        >
                          Decline
                        </Button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Own Join Requests */}
          <Card>
            <h2 className="flex items-center gap-2 font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
              <Send className="h-5 w-5 text-accent-bright" aria-hidden="true" />
              <span>My Join Requests</span>
            </h2>
            <Divider className="my-4" />
            {ownJoinRequestsQuery.isLoading ? (
              <Loader size="sm" label="Loading join requests..." />
            ) : joinRequests.length === 0 ? (
              <p className="text-sm text-text-secondary">
                You have not submitted any club join requests.
              </p>
            ) : (
              <ul className="space-y-3">
                {joinRequests.map((req) => (
                  <li
                    key={req.id}
                    className="rounded-input border border-border-subtle bg-bg-input p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <Link
                          to={`/clubs/${req.club.id}`}
                          className="font-semibold text-text-primary hover:text-accent-bright"
                        >
                          {req.club.name} ({req.club.district})
                        </Link>
                        <p className="mt-0.5 text-text-secondary">
                          Submitted {formatDate(req.createdAt)}
                        </p>
                      </div>
                      <Badge
                        tone={
                          req.status === 'APPROVED'
                            ? 'emerald'
                            : req.status === 'PENDING'
                              ? 'neutral'
                              : 'crimson'
                        }
                      >
                        {req.status}
                      </Badge>
                    </div>
                    {req.status === 'PENDING' ? (
                      <div className="mt-3">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          isLoading={cancelJoinRequestMutation.isPending}
                          onClick={() => void handleCancelJoinRequest(req.id)}
                        >
                          Cancel Request
                        </Button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        {/* Own Membership History */}
        <Card>
          <h2 className="flex items-center gap-2 font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
            <History className="h-5 w-5 text-accent-bright" aria-hidden="true" />
            <span>Membership History</span>
          </h2>
          <Divider className="my-4" />
          {ownHistoryQuery.isLoading ? (
            <Loader size="sm" label="Loading membership history..." />
          ) : history.length === 0 ? (
            <p className="text-sm text-text-secondary">
              No club membership history recorded yet.
            </p>
          ) : (
            <ul className="space-y-2.5 text-xs">
              {history.map((item) => (
                <li
                  key={item.membership.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-input border border-border-subtle bg-bg-input px-3.5 py-2.5"
                >
                  <div>
                    <Link
                      to={`/clubs/${item.club.id}`}
                      className="font-semibold text-text-primary hover:text-accent-bright"
                    >
                      {item.club.name}
                    </Link>
                    <span className="ml-2 text-text-secondary">
                      ({item.membership.role}) • Joined{' '}
                      {formatDate(item.membership.joinedAt)}
                      {item.membership.leftAt
                        ? ` • Ended ${formatDate(item.membership.leftAt)}`
                        : ''}
                    </span>
                  </div>
                  <Badge
                    tone={
                      item.membership.status === 'ACTIVE'
                        ? 'emerald'
                        : 'neutral'
                    }
                  >
                    {item.membership.status}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </AuthenticatedPageTemplate>
  );
}
