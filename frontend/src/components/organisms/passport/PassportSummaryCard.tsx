import { useState } from 'react';
import { LogOut, RefreshCw, ShieldCheck, User, UserCheck } from 'lucide-react';
import { useLoginFlow } from '../../../hooks/useLoginFlow';
import { useOwnPlayerProfile } from '../../../hooks/usePlayerProfile';
import { Alert } from '../../atoms/Alert';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { AuthHeader } from '../../molecules/AuthHeader';
import { ButtonLink } from '../../molecules/ButtonLink';

export function PassportSummaryCard() {
  const {
    currentUser,
    isLoggingOut,
    isRefreshingProfile,
    refreshProfile,
    logout,
  } = useLoginFlow();

  const {
    playerProfile,
    isPlayerProfileNotFound,
    isLoading: isLoadingPlayerProfile,
    isError: isPlayerProfileError,
  } = useOwnPlayerProfile();

  const playerProfileStatusLabel = isLoadingPlayerProfile
    ? 'Checking player profile...'
    : isPlayerProfileError
      ? 'Player profile unavailable'
      : playerProfile
        ? 'Player Profile Active'
        : isPlayerProfileNotFound
          ? 'No Player Profile'
          : 'No Player Profile';

  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSynced, setProfileSynced] = useState(false);

  const handleSyncProfile = async (): Promise<void> => {
    setProfileError(null);
    setProfileSynced(false);
    const errorMessage = await refreshProfile();
    if (errorMessage) {
      setProfileError(errorMessage);
    } else {
      setProfileSynced(true);
    }
  };

  return (
    <Card tone="success">
      <AuthHeader
        title="ACCOUNT OVERVIEW"
        subtitle="Authenticated TryTrial user account session."
        badgeText={currentUser?.status ?? 'ACTIVE'}
        badgeTone="emerald"
      />

      {profileError ? (
        <Alert variant="error" className="mt-5">
          {profileError}
        </Alert>
      ) : null}

      {profileSynced ? (
        <Alert variant="success" className="mt-5">
          Session profile synced with backend.
        </Alert>
      ) : null}

      <div className="mt-6 space-y-4">
        <div className="space-y-3 rounded-otp border border-border-subtle bg-bg-input p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-accent/40 bg-bg-accent-subtle text-accent-bright">
              <UserCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="truncate font-display text-xl font-bold uppercase tracking-wide text-text-primary">
                {currentUser?.displayName || 'TryTrial User'}
              </p>
              {currentUser?.userName ? (
                <p className="text-xs text-text-secondary">
                  @{currentUser.userName}
                </p>
              ) : null}
            </div>
          </div>

          <dl className="grid grid-cols-1 gap-3 border-t border-border-subtle pt-3 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
                EMAIL
              </dt>
              <dd className="mt-0.5 truncate text-text-primary">
                {currentUser?.email ?? '—'}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
                ROLE &amp; PLAYER PROFILE
              </dt>
              <dd className="mt-0.5 text-text-primary">
                {currentUser?.role ?? 'USER'} • {playerProfileStatusLabel}
              </dd>
            </div>
          </dl>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row">
          <ButtonLink
            to="/profile"
            variant="outline"
            size="lg"
            className="flex-1"
            leftIcon={<User className="h-4 w-4" aria-hidden="true" />}
          >
            VIEW PROFILE
          </ButtonLink>

          <Button
            variant="secondary"
            size="lg"
            className="flex-1"
            isLoading={isRefreshingProfile}
            loadingText="SYNCING..."
            leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
            onClick={handleSyncProfile}
          >
            SYNC PROFILE
          </Button>

          <Button
            variant="primary"
            size="lg"
            className="flex-1"
            isLoading={isLoggingOut}
            loadingText="SIGNING OUT..."
            leftIcon={<LogOut className="h-4 w-4" aria-hidden="true" />}
            onClick={logout}
          >
            LOG OUT
          </Button>
        </div>

        <p className="flex items-center justify-center gap-1.5 pt-1 text-[10px] font-semibold tracking-[0.16em] uppercase text-text-muted">
          <ShieldCheck
            className="h-3.5 w-3.5 text-accent-bright/80"
            aria-hidden="true"
          />
          <span>PROTECTED BY HTTPONLY REFRESH &amp; CSRF SESSION</span>
        </p>
      </div>
    </Card>
  );
}
