import { useState } from 'react';
import {
  Building2,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Settings,
  UserPlus,
  Users,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { Alert } from '../components/atoms/Alert';
import { Avatar } from '../components/atoms/Avatar';
import { Badge } from '../components/atoms/Badge';
import { Button } from '../components/atoms/Button';
import { Card } from '../components/atoms/Card';
import { Divider } from '../components/atoms/Divider';
import { Loader } from '../components/atoms/Loader';
import { ButtonLink } from '../components/molecules/ButtonLink';
import { PlatformFooter } from '../components/organisms/layout/PlatformFooter';
import { AuthenticatedPageTemplate } from '../components/templates/AuthenticatedPageTemplate';
import {
  mapClubErrorMessage,
  useActiveClubMembers,
  useClubDetail,
  useMyActiveMembership,
  useOwnJoinRequests,
  useSubmitJoinRequestMutation,
} from '../hooks/useClubs';
import { useAuthStore } from '../store/auth.store';

export function ClubDetailPage() {
  const { clubId } = useParams<{ clubId: string }>();
  const currentUser = useAuthStore((state) => state.currentUser);

  const clubQuery = useClubDetail(clubId);
  const membersQuery = useActiveClubMembers(clubId);
  const myMembershipQuery = useMyActiveMembership();
  const ownJoinRequestsQuery = useOwnJoinRequests({ status: 'PENDING' });
  const submitJoinMutation = useSubmitJoinRequestMutation(clubId ?? '');

  const [joinError, setJoinError] = useState<string | null>(null);
  const [joinSuccess, setJoinSuccess] = useState<string | null>(null);

  const club = clubQuery.data;
  const members = membersQuery.data?.items ?? [];
  const activeMembership = myMembershipQuery.data;
  const isThisClubManager =
    activeMembership?.club.id === clubId &&
    activeMembership?.membership.role === 'MANAGER';
  const hasAnyActiveClub = Boolean(activeMembership);
  const hasPendingJoinRequest = Boolean(
    ownJoinRequestsQuery.data?.items.some((req) => req.clubId === clubId),
  );

  const handleJoinRequest = async () => {
    if (!clubId || submitJoinMutation.isPending) return;
    setJoinError(null);
    setJoinSuccess(null);
    try {
      await submitJoinMutation.mutateAsync();
      setJoinSuccess('Your join request has been sent to the club manager.');
    } catch (error: unknown) {
      setJoinError(
        mapClubErrorMessage(error, 'Could not submit join request.'),
      );
    }
  };

  return (
    <AuthenticatedPageTemplate footer={<PlatformFooter />}>
      {clubQuery.isLoading ? (
        <Card className="flex min-h-[260px] items-center justify-center">
          <Loader size="lg" label="Loading club profile..." />
        </Card>
      ) : clubQuery.isError || !club ? (
        <Card className="space-y-4">
          <Alert variant="error">
            {mapClubErrorMessage(
              clubQuery.error,
              'Could not load this club profile.',
            )}
          </Alert>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="primary"
              size="md"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => void clubQuery.refetch()}
            >
              Retry
            </Button>
            <ButtonLink to="/clubs" variant="outline" size="md" fullWidth={false}>
              Back to Clubs
            </ButtonLink>
          </div>
        </Card>
      ) : (
        <div className="space-y-6">
          <Card>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-4">
                <Avatar
                  src={club.logoUrl}
                  name={club.name}
                  alt={`${club.name} logo`}
                  size="lg"
                />
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={club.status === 'ACTIVE' ? 'emerald' : 'crimson'}>
                      {club.status}
                    </Badge>
                    <Badge tone="neutral">
                      {club.activeMemberCount} active members
                    </Badge>
                  </div>
                  <h1 className="font-display text-3xl font-extrabold uppercase tracking-tight text-text-primary">
                    {club.name}
                  </h1>
                  <p className="flex items-center gap-1.5 text-xs text-text-secondary">
                    <MapPin
                      className="h-3.5 w-3.5 text-accent-bright"
                      aria-hidden="true"
                    />
                    <span>
                      {club.location}, {club.district}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isThisClubManager ? (
                  <ButtonLink
                    to={`/clubs/${club.id}/manage`}
                    variant="primary"
                    size="md"
                    fullWidth={false}
                    leftIcon={
                      <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                    }
                  >
                    Manage Club
                  </ButtonLink>
                ) : null}

                {!hasAnyActiveClub &&
                !hasPendingJoinRequest &&
                club.status === 'ACTIVE' &&
                currentUser?.role !== 'ADMIN' ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    isLoading={submitJoinMutation.isPending}
                    leftIcon={
                      <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    }
                    onClick={() => void handleJoinRequest()}
                  >
                    Request to Join
                  </Button>
                ) : null}

                {hasPendingJoinRequest ? (
                  <Badge tone="neutral">Join Request Pending</Badge>
                ) : null}

                <ButtonLink
                  to={`/players/discover?clubId=${encodeURIComponent(club.id)}`}
                  variant="outline"
                  size="md"
                  fullWidth={false}
                >
                  Discover Club Players
                </ButtonLink>
              </div>
            </div>

            {joinError ? (
              <Alert variant="error" className="mt-4">
                {joinError}
              </Alert>
            ) : null}
            {joinSuccess ? (
              <Alert variant="success" className="mt-4">
                {joinSuccess}
              </Alert>
            ) : null}

            <Divider className="my-5" />

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-3 lg:col-span-8">
                <h2 className="flex items-center gap-2 text-xs font-semibold tracking-[0.1em] uppercase text-text-muted">
                  <Building2
                    className="h-3.5 w-3.5 text-accent-bright"
                    aria-hidden="true"
                  />
                  <span>About Club</span>
                </h2>
                <p className="whitespace-pre-line text-sm leading-relaxed text-text-body">
                  {club.description?.trim() || 'No description provided yet.'}
                </p>
              </div>

              <div className="space-y-2.5 rounded-input border border-border-subtle bg-bg-input p-4 text-xs lg:col-span-4">
                <p className="font-semibold tracking-[0.08em] uppercase text-text-muted">
                  Club Contact &amp; Manager
                </p>
                <p className="text-text-secondary">
                  Manager:{' '}
                  <span className="font-semibold text-text-primary">
                    {club.manager?.displayName ??
                      club.manager?.userName ??
                      'Assigned Manager'}
                  </span>
                </p>
                {club.contactEmail ? (
                  <p className="flex items-center gap-1.5 text-text-secondary">
                    <Mail className="h-3.5 w-3.5 text-accent-bright" aria-hidden="true" />
                    <span>{club.contactEmail}</span>
                  </p>
                ) : null}
                {club.contactPhone ? (
                  <p className="flex items-center gap-1.5 text-text-secondary">
                    <Phone className="h-3.5 w-3.5 text-accent-bright" aria-hidden="true" />
                    <span>{club.contactPhone}</span>
                  </p>
                ) : null}
              </div>
            </div>
          </Card>

          <Card>
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
                <Users className="h-5 w-5 text-accent-bright" aria-hidden="true" />
                <span>Active Roster</span>
              </h2>
              <Badge tone="neutral">{members.length} members</Badge>
            </div>

            <Divider className="my-4" />

            {membersQuery.isLoading ? (
              <Loader size="md" label="Loading roster..." />
            ) : members.length === 0 ? (
              <p className="text-sm text-text-secondary">
                No active members listed.
              </p>
            ) : (
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {members.map((member) => (
                  <li
                    key={member.membershipId}
                    className="flex items-center justify-between gap-3 rounded-input border border-border-subtle bg-bg-input p-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar
                        src={member.profileImageUrl}
                        name={member.displayName ?? member.userName ?? 'Member'}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <Link
                          to={`/players/${member.userId}`}
                          className="block truncate text-sm font-semibold text-text-primary hover:text-accent-bright"
                        >
                          {member.displayName ??
                            member.userName ??
                            'TryTrial Member'}
                        </Link>
                        {member.positions.length > 0 ? (
                          <p className="truncate text-[11px] text-text-secondary">
                            {member.positions
                              .map((p) => p.code)
                              .join(', ')}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    <Badge
                      tone={member.role === 'MANAGER' ? 'crimson' : 'emerald'}
                    >
                      {member.role}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </AuthenticatedPageTemplate>
  );
}
