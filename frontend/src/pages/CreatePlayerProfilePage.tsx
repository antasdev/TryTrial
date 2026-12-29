import { ArrowLeft, Shield } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Alert } from '../components/atoms/Alert';
import { Card } from '../components/atoms/Card';
import { Loader } from '../components/atoms/Loader';
import { ButtonLink } from '../components/molecules/ButtonLink';
import { PlatformFooter } from '../components/organisms/layout/PlatformFooter';
import { PlayerProfileCreateForm } from '../components/organisms/player/PlayerProfileCreateForm';
import { AuthenticatedPageTemplate } from '../components/templates/AuthenticatedPageTemplate';
import {
  mapPlayerErrorMessage,
  useCreatePlayerProfileMutation,
  useOwnPlayerProfile,
  usePositionsCatalogQuery,
  useSkillsCatalogQuery,
} from '../hooks/usePlayerProfile';

export function CreatePlayerProfilePage() {
  const navigate = useNavigate();
  const { playerProfile, isLoading, isError, error, refetch } =
    useOwnPlayerProfile();
  const shouldLoadCatalogs = !isLoading && !isError && !playerProfile;
  const positionsQuery = usePositionsCatalogQuery(shouldLoadCatalogs);
  const skillsQuery = useSkillsCatalogQuery(shouldLoadCatalogs);
  const { createProfile, isPending } = useCreatePlayerProfileMutation();

  const isLoadingCatalogs =
    positionsQuery.isLoading || skillsQuery.isLoading;
  const catalogError = positionsQuery.isError
    ? mapPlayerErrorMessage(
        positionsQuery.error,
        'Unable to load positions catalog.',
      )
    : skillsQuery.isError
      ? mapPlayerErrorMessage(
          skillsQuery.error,
          'Unable to load skills catalog.',
        )
      : null;

  return (
    <AuthenticatedPageTemplate footer={<PlatformFooter />}>
      <div className="mx-auto max-w-3xl space-y-5">
        <div className="flex items-center justify-between gap-3">
          <ButtonLink
            to="/players/profile"
            variant="outline"
            size="sm"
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
              label="Checking your player profile status..."
              className="text-sm [&_svg]:text-accent-bright"
            />
          </Card>
        ) : isError ? (
          <Card className="space-y-4">
            <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight text-text-primary">
              Unable to Check Player Profile
            </h1>
            <Alert variant="error">
              {mapPlayerErrorMessage(
                error,
                'Could not verify whether a football profile already exists.',
              )}
            </Alert>
            <ButtonLink
              to="/players/profile"
              variant="secondary"
              size="md"
              fullWidth={false}
              onClick={() => void refetch()}
            >
              Return to Football Profile
            </ButtonLink>
          </Card>
        ) : playerProfile ? (
          <Card className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight text-text-primary">
                  Football Profile Already Exists
                </h1>
                <p className="text-sm text-text-secondary">
                  Each TryTrial account can have one football player profile. You
                  can view or update your existing profile below.
                </p>
              </div>
              <Shield
                className="h-6 w-6 shrink-0 text-accent-bright"
                aria-hidden="true"
              />
            </div>
            <div className="flex flex-wrap gap-3">
              <ButtonLink
                to="/players/profile"
                variant="primary"
                size="md"
                fullWidth={false}
              >
                View My Football Profile
              </ButtonLink>
              <ButtonLink
                to="/players/profile/edit"
                variant="outline"
                size="md"
                fullWidth={false}
              >
                Edit Profile Details
              </ButtonLink>
            </div>
          </Card>
        ) : (
          <PlayerProfileCreateForm
            positionsCatalog={positionsQuery.data ?? []}
            skillsCatalog={skillsQuery.data ?? []}
            isLoadingCatalogs={isLoadingCatalogs}
            catalogError={catalogError}
            onRetryCatalogs={() => {
              void positionsQuery.refetch();
              void skillsQuery.refetch();
            }}
            isSubmittingRequest={isPending}
            onCreate={createProfile}
            onSuccess={() =>
              navigate('/players/profile', { state: { created: true } })
            }
            onCancel={() => navigate('/players/profile')}
          />
        )}
      </div>
    </AuthenticatedPageTemplate>
  );
}
