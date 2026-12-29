import { ArrowLeft, Plus, RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Alert } from '../components/atoms/Alert';
import { Button } from '../components/atoms/Button';
import { Card } from '../components/atoms/Card';
import { Loader } from '../components/atoms/Loader';
import { ButtonLink } from '../components/molecules/ButtonLink';
import { PlatformFooter } from '../components/organisms/layout/PlatformFooter';
import { PlayerProfileEditForm } from '../components/organisms/player/PlayerProfileEditForm';
import { PlayerVisibilityCard } from '../components/organisms/player/PlayerVisibilityCard';
import { AuthenticatedPageTemplate } from '../components/templates/AuthenticatedPageTemplate';
import {
  mapPlayerErrorMessage,
  useOwnPlayerProfile,
  useUpdateOwnPlayerProfileMutation,
  useUpdatePlayerVisibilityMutation,
} from '../hooks/usePlayerProfile';

export function EditPlayerProfilePage() {
  const navigate = useNavigate();
  const {
    playerProfile,
    isPlayerProfileNotFound,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useOwnPlayerProfile();

  const { updateProfile, isPending: isSavingProfile } =
    useUpdateOwnPlayerProfileMutation();
  const { updateVisibility, isPending: isUpdatingVisibility } =
    useUpdatePlayerVisibilityMutation();

  return (
    <AuthenticatedPageTemplate footer={<PlatformFooter />}>
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-accent-bright">
              TryTrial • Football Player Profile
            </p>
            <h1 className="font-display text-3xl font-extrabold uppercase tracking-tight text-text-primary">
              Edit Football Profile
            </h1>
          </div>

          <ButtonLink
            to="/players/profile"
            variant="outline"
            size="md"
            fullWidth={false}
            leftIcon={<ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Back to Football Profile
          </ButtonLink>
        </div>

        {isLoading ? (
          <Card className="flex min-h-[240px] items-center justify-center">
            <Loader
              size="lg"
              label="Loading your football profile..."
              className="text-sm [&_svg]:text-accent-bright"
            />
          </Card>
        ) : isError ? (
          <Card className="space-y-4">
            <Alert variant="error">
              {mapPlayerErrorMessage(
                error,
                'Unable to load your football profile for editing.',
              )}
            </Alert>
            <Button
              type="button"
              variant="primary"
              size="md"
              isLoading={isFetching}
              loadingText="Retrying..."
              leftIcon={
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              }
              onClick={() => void refetch()}
            >
              Retry
            </Button>
          </Card>
        ) : isPlayerProfileNotFound || !playerProfile ? (
          <Card className="space-y-4">
            <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
              No Football Profile Found
            </h2>
            <p className="text-sm text-text-secondary">
              Create your football profile first before editing your experience,
              district, or discovery settings.
            </p>
            <ButtonLink
              to="/players/profile/create"
              variant="primary"
              size="md"
              fullWidth={false}
              leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
            >
              Create Football Profile
            </ButtonLink>
          </Card>
        ) : (
          <div className="space-y-6">
            <PlayerProfileEditForm
              profile={playerProfile}
              isSaving={isSavingProfile}
              onSave={updateProfile}
              onCancel={() => navigate('/players/profile')}
            />

            <PlayerVisibilityCard
              isDiscoverable={playerProfile.isDiscoverable}
              isUpdating={isUpdatingVisibility}
              onUpdateVisibility={updateVisibility}
            />

            <Card className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <h2 className="font-display text-lg font-extrabold uppercase tracking-wide text-text-primary">
                  Positions &amp; Skills
                </h2>
                <p className="text-xs text-text-secondary">
                  Add or remove playing positions, primary position, and skills
                  from your Football Profile overview.
                </p>
              </div>
              <ButtonLink
                to="/players/profile"
                variant="outline"
                size="sm"
                fullWidth={false}
              >
                Manage Positions &amp; Skills
              </ButtonLink>
            </Card>
          </div>
        )}
      </div>
    </AuthenticatedPageTemplate>
  );
}
