import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertTriangle,
  CheckCircle2,
  History,
  MailPlus,
  Shield,
  UserMinus,
  Users,
  XCircle,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert } from '../components/atoms/Alert';
import { Badge } from '../components/atoms/Badge';
import { Button } from '../components/atoms/Button';
import { Card } from '../components/atoms/Card';
import { Divider } from '../components/atoms/Divider';
import { FormError } from '../components/atoms/FormError';
import { Input } from '../components/atoms/Input';
import { Label } from '../components/atoms/Label';
import { Loader } from '../components/atoms/Loader';
import { ButtonLink } from '../components/molecules/ButtonLink';
import { ClubDeactivateDialog } from '../components/organisms/clubs/ClubDeactivateDialog';
import { ClubEditForm } from '../components/organisms/clubs/ClubEditForm';
import { ClubTransferSection } from '../components/organisms/clubs/ClubTransferSection';
import { PlatformFooter } from '../components/organisms/layout/PlatformFooter';
import { AuthenticatedPageTemplate } from '../components/templates/AuthenticatedPageTemplate';
import {
  mapClubErrorMessage,
  useActiveClubMembers,
  useApproveJoinRequestMutation,
  useCancelInvitationMutation,
  useClubDetail,
  useClubJoinRequests,
  useClubMembershipHistory,
  useCurrentManagerTransfer,
  useDeactivateClubMutation,
  useInviteUserMutation,
  useMyActiveMembership,
  useRejectJoinRequestMutation,
  useRemoveClubMemberMutation,
  useSentInvitations,
} from '../hooks/useClubs';
import {
  inviteUserFormSchema,
  type InviteUserFormValues,
} from '../schemas/club.schemas';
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

export function ManageClubPage() {
  const { clubId } = useParams<{ clubId: string }>();
  const navigate = useNavigate();
  const currentUser = useAuthStore((state) => state.currentUser);

  const clubQuery = useClubDetail(clubId);
  const myMembershipQuery = useMyActiveMembership();

  const isActiveManager =
    myMembershipQuery.data?.club.id === clubId &&
    myMembershipQuery.data?.membership.role === 'MANAGER';

  const membersQuery = useActiveClubMembers(clubId);
  const sentInvitationsQuery = useSentInvitations(
    clubId,
    { page: 1, limit: 20 },
    isActiveManager,
  );
  const joinRequestsQuery = useClubJoinRequests(
    clubId,
    { page: 1, limit: 20 },
    isActiveManager,
  );
  const historyQuery = useClubMembershipHistory(
    clubId,
    { page: 1, limit: 20 },
    isActiveManager,
  );
  const currentTransferQuery = useCurrentManagerTransfer(
    clubId,
    isActiveManager,
  );

  const inviteMutation = useInviteUserMutation(clubId ?? '');
  const cancelInvitationMutation = useCancelInvitationMutation(clubId ?? '');
  const approveJoinMutation = useApproveJoinRequestMutation(clubId ?? '');
  const rejectJoinMutation = useRejectJoinRequestMutation(clubId ?? '');
  const removeMemberMutation = useRemoveClubMemberMutation(clubId ?? '');
  const deactivateMutation = useDeactivateClubMutation(clubId ?? '');

  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [removalReasons, setRemovalReasons] = useState<Record<string, string>>(
    {},
  );
  const [isDeactivateOpen, setIsDeactivateOpen] = useState(false);
  const [deactivateError, setDeactivateError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset: resetInviteForm,
    formState: { errors: inviteErrors },
  } = useForm<InviteUserFormValues>({
    resolver: zodResolver(inviteUserFormSchema),
    defaultValues: { username: '' },
  });

  const club = clubQuery.data;
  const members = membersQuery.data?.items ?? [];
  const activePlayers = members.filter((m) => m.role === 'PLAYER');
  const sentInvitations = sentInvitationsQuery.data?.items ?? [];
  const joinRequests = joinRequestsQuery.data?.items ?? [];
  const history = historyQuery.data?.items ?? [];

  const onInviteSubmit = async (values: InviteUserFormValues) => {
    if (inviteMutation.isPending) return;
    setActionError(null);
    setActionSuccess(null);
    try {
      await inviteMutation.mutateAsync(values.username.trim().toLowerCase());
      resetInviteForm();
      setActionSuccess('Club invitation sent.');
    } catch (error: unknown) {
      setActionError(mapClubErrorMessage(error, 'Could not send invitation.'));
    }
  };

  const handleCancelInvitation = async (invitationId: string) => {
    setActionError(null);
    setActionSuccess(null);
    try {
      await cancelInvitationMutation.mutateAsync(invitationId);
      setActionSuccess('Invitation cancelled.');
    } catch (error: unknown) {
      setActionError(
        mapClubErrorMessage(error, 'Could not cancel invitation.'),
      );
    }
  };

  const handleApproveJoin = async (requestId: string) => {
    setActionError(null);
    setActionSuccess(null);
    try {
      await approveJoinMutation.mutateAsync(requestId);
      setActionSuccess('Join request approved.');
    } catch (error: unknown) {
      setActionError(
        mapClubErrorMessage(error, 'Could not approve join request.'),
      );
    }
  };

  const handleRejectJoin = async (requestId: string) => {
    setActionError(null);
    setActionSuccess(null);
    try {
      await rejectJoinMutation.mutateAsync(requestId);
      setActionSuccess('Join request rejected.');
    } catch (error: unknown) {
      setActionError(
        mapClubErrorMessage(error, 'Could not reject join request.'),
      );
    }
  };

  const handleRemovePlayer = async (userId: string) => {
    setActionError(null);
    setActionSuccess(null);
    try {
      await removeMemberMutation.mutateAsync({
        userId,
        removalReason: removalReasons[userId],
      });
      setActionSuccess('Player removed from club.');
    } catch (error: unknown) {
      setActionError(mapClubErrorMessage(error, 'Could not remove player.'));
    }
  };

  const handleConfirmDeactivate = async () => {
    setDeactivateError(null);
    try {
      await deactivateMutation.mutateAsync();
      setIsDeactivateOpen(false);
      void navigate('/clubs/my');
    } catch (error: unknown) {
      setDeactivateError(
        mapClubErrorMessage(error, 'Could not deactivate club.'),
      );
    }
  };

  return (
    <AuthenticatedPageTemplate footer={<PlatformFooter />}>
      {clubQuery.isLoading || myMembershipQuery.isLoading ? (
        <Card className="flex min-h-[260px] items-center justify-center">
          <Loader size="lg" label="Loading club workspace..." />
        </Card>
      ) : clubQuery.isError || !club ? (
        <Alert variant="error">
          {mapClubErrorMessage(clubQuery.error, 'Could not load club.')}
        </Alert>
      ) : !isActiveManager ? (
        <Card className="space-y-4">
          <Alert variant="error">
            Only the active club manager can access this management workspace.
          </Alert>
          <ButtonLink
            to={`/clubs/${club.id}`}
            variant="outline"
            size="md"
            fullWidth={false}
          >
            Back to Club Detail
          </ButtonLink>
        </Card>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.14em] uppercase text-accent-bright">
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Manager Workspace</span>
              </p>
              <h1 className="font-display text-3xl font-extrabold uppercase tracking-tight text-text-primary">
                Manage {club.name}
              </h1>
              <p className="text-xs text-text-secondary">
                {club.location}, {club.district}
              </p>
            </div>
            <ButtonLink
              to={`/clubs/${club.id}`}
              variant="outline"
              size="md"
              fullWidth={false}
            >
              View Public Club
            </ButtonLink>
          </div>

          {actionError ? <Alert variant="error">{actionError}</Alert> : null}
          {actionSuccess ? (
            <Alert variant="success">{actionSuccess}</Alert>
          ) : null}

          <ClubEditForm club={club} />

          {/* Invite User + Sent Invitations */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card>
              <h2 className="flex items-center gap-2 font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
                <MailPlus
                  className="h-5 w-5 text-accent-bright"
                  aria-hidden="true"
                />
                <span>Invite Player</span>
              </h2>
              <Divider className="my-4" />
              <form
                onSubmit={(event) =>
                  void handleSubmit(onInviteSubmit)(event)
                }
                className="space-y-3"
                noValidate
              >
                <div className="space-y-1.5">
                  <Label
                    htmlFor="invite-player-username"
                    showErrorStatus={Boolean(inviteErrors.username)}
                  >
                    Player Username
                  </Label>
                  <Input
                    id="invite-player-username"
                    {...register('username')}
                    hasError={Boolean(inviteErrors.username)}
                    disabled={inviteMutation.isPending}
                    placeholder="Enter player's username"
                  />
                  {inviteErrors.username?.message ? (
                    <FormError message={inviteErrors.username.message} />
                  ) : null}
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={inviteMutation.isPending}
                  isLoading={inviteMutation.isPending}
                  loadingText="Sending..."
                >
                  Send Invitation
                </Button>
              </form>

              <Divider className="my-4" />
              <h3 className="mb-2 text-xs font-semibold tracking-[0.08em] uppercase text-text-muted">
                Sent Invitations
              </h3>
              {sentInvitations.length === 0 ? (
                <p className="text-xs text-text-secondary">
                  No invitations sent yet.
                </p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {sentInvitations.map((inv) => (
                    <li
                      key={inv.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-input border border-border-subtle bg-bg-input p-2.5"
                    >
                      <div>
                        <span className="font-semibold text-text-primary">
                          {inv.invitedUser.displayName ??
                            inv.invitedUser.userName ??
                            inv.invitedUserId}
                        </span>
                        <span className="ml-2 text-text-muted">
                          Expires {formatDate(inv.expiresAt)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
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
                        {inv.status === 'PENDING' ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void handleCancelInvitation(inv.id)}
                          >
                            Cancel
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* Incoming Join Requests */}
            <Card>
              <h2 className="flex items-center gap-2 font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
                <Users
                  className="h-5 w-5 text-accent-bright"
                  aria-hidden="true"
                />
                <span>Incoming Join Requests</span>
              </h2>
              <Divider className="my-4" />
              {joinRequests.length === 0 ? (
                <p className="text-xs text-text-secondary">
                  No join requests in queue.
                </p>
              ) : (
                <ul className="space-y-2.5 text-xs">
                  {joinRequests.map((req) => (
                    <li
                      key={req.id}
                      className="rounded-input border border-border-subtle bg-bg-input p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold text-text-primary">
                            {req.applicant.displayName ??
                              req.applicant.userName ??
                              req.userId}
                          </p>
                          <p className="text-text-muted">
                            Requested {formatDate(req.createdAt)}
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
                        <div className="mt-2.5 flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            leftIcon={
                              <CheckCircle2
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            }
                            onClick={() => void handleApproveJoin(req.id)}
                          >
                            Approve
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            leftIcon={
                              <XCircle
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            }
                            onClick={() => void handleRejectJoin(req.id)}
                          >
                            Reject
                          </Button>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          {/* Active Roster Management */}
          <Card>
            <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
              Active Players ({activePlayers.length})
            </h2>
            <Divider className="my-4" />
            {activePlayers.length === 0 ? (
              <p className="text-xs text-text-secondary">
                No active players on the roster.
              </p>
            ) : (
              <ul className="space-y-3 text-xs">
                {activePlayers.map((player) => (
                  <li
                    key={player.membershipId}
                    className="flex flex-col gap-3 rounded-input border border-border-subtle bg-bg-input p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="font-semibold text-text-primary">
                        {player.displayName ??
                          player.userName ??
                          player.userId}
                      </p>
                      <p className="text-text-muted">
                        Joined {formatDate(player.joinedAt)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        value={removalReasons[player.userId] ?? ''}
                        onChange={(event) =>
                          setRemovalReasons((prev) => ({
                            ...prev,
                            [player.userId]: event.target.value,
                          }))
                        }
                        placeholder="Optional removal reason..."
                        className="h-8 w-52 text-xs"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        isLoading={removeMemberMutation.isPending}
                        leftIcon={
                          <UserMinus
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        }
                        onClick={() => void handleRemovePlayer(player.userId)}
                      >
                        Remove
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {currentUser ? (
            <ClubTransferSection
              clubId={club.id}
              currentUserId={currentUser.id}
              isCurrentManager={isActiveManager}
              activePlayers={activePlayers}
              currentTransfer={currentTransferQuery.data ?? null}
              onTransferAccepted={() => void navigate(`/clubs/${club.id}`)}
            />
          ) : null}

          {/* Club Membership History */}
          <Card>
            <h2 className="flex items-center gap-2 font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
              <History
                className="h-5 w-5 text-accent-bright"
                aria-hidden="true"
              />
              <span>Club Membership History</span>
            </h2>
            <Divider className="my-4" />
            {history.length === 0 ? (
              <p className="text-xs text-text-secondary">
                No membership history entries yet.
              </p>
            ) : (
              <ul className="space-y-2 text-xs">
                {history.map((item) => (
                  <li
                    key={item.membership.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-input border border-border-subtle bg-bg-input px-3 py-2"
                  >
                    <span>
                      <strong className="text-text-primary">
                        {item.member.displayName ??
                          item.member.userName ??
                          item.member.userId}
                      </strong>{' '}
                      <span className="text-text-secondary">
                        ({item.membership.role}) • Joined{' '}
                        {formatDate(item.membership.joinedAt)}
                      </span>
                    </span>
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

          {/* Danger Zone: Deactivate Club */}
          <Card className="border-border-accent/50">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <h2 className="flex items-center gap-2 font-display text-xl font-extrabold uppercase tracking-wide text-accent-bright">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                  <span>Deactivate Club</span>
                </h2>
                <p className="text-xs text-text-secondary">
                  Deactivate this club once all active players have been removed
                  or left.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={() => {
                  setDeactivateError(null);
                  setIsDeactivateOpen(true);
                }}
              >
                Deactivate Club
              </Button>
            </div>
          </Card>

          <ClubDeactivateDialog
            isOpen={isDeactivateOpen}
            clubName={club.name}
            isSubmitting={deactivateMutation.isPending}
            errorMessage={deactivateError}
            onClose={() => setIsDeactivateOpen(false)}
            onConfirm={() => void handleConfirmDeactivate()}
          />
        </div>
      )}
    </AuthenticatedPageTemplate>
  );
}
