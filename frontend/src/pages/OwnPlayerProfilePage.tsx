import { Compass, Plus, RefreshCw, Shield } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { Alert } from '../components/atoms/Alert';
import { Button } from '../components/atoms/Button';
import { Card } from '../components/atoms/Card';
import { Divider } from '../components/atoms/Divider';
import { Loader } from '../components/atoms/Loader';
import { ButtonLink } from '../components/molecules/ButtonLink';
import { PlatformFooter } from '../components/organisms/layout/PlatformFooter';
import { OwnPlayerProfileView } from '../components/organisms/player/OwnPlayerProfileView';
import { PlayerPositionsManager } from '../components/organisms/player/PlayerPositionsManager';
import { PlayerSkillsManager } from '../components/organisms/player/PlayerSkillsManager';
import { PlayerVisibilityCard } from '../components/organisms/player/PlayerVisibilityCard';
import { AuthenticatedPageTemplate } from '../components/templates/AuthenticatedPageTemplate';
import {
  mapPlayerErrorMessage,
  useOwnPlayerProfile,
  usePlayerPositionMutations,
  usePlayerSkillMutations,
  usePositionsCatalogQuery,
  useSkillsCatalogQuery,
  useUpdatePlayerVisibilityMutation,
} from '../hooks/usePlayerProfile';

interface OwnPlayerLocationState {
  created?: boolean;
}

export function OwnPlayerProfilePage() {
  const location = useLocation();
  const routeState = (location.state as OwnPlayerLocationState | null) ?? null;

  const {
    playerProfile,
    isPlayerProfileNotFound,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useOwnPlayerProfile();

  const shouldLoadCatalogs = Boolean(playerProfile);
  const positionsQuery = usePositionsCatalogQuery(shouldLoadCatalogs);
  const skillsQuery = useSkillsCatalogQuery(shouldLoadCatalogs);

  const { updateVisibility, isPending: isUpdatingVisibility } =
    useUpdatePlayerVisibilityMutation();
  const {
    addPosition,
    removePosition,
    isAdding: isAddingPosition,
    isRemoving: isRemovingPosition,
  } = usePlayerPositionMutations();
  const {
    addSkill,
    removeSkill,
    isAdding: isAddingSkill,
    isRemoving: isRemovingSkill,
  } = usePlayerSkillMutations();

  return (
    <AuthenticatedPageTemplate footer={<PlatformFooter />}>
      {isLoading ? (
        <Card className="flex min-h-[260px] items-center justify-center">
          <Loader
            size="lg"
            label="Loading your football player profile..."
            className="text-sm [&_svg]:text-accent-bright"
          />
        </Card>
      ) : isError ? (
        <Card>
          <div className="space-y-4">
            <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight text-text-primary">
              Unable to Load Football Profile
            </h1>
            <Alert variant="error">
              {mapPlayerErrorMessage(
                error,
                'We could not retrieve your football player profile right now.',
              )}
            </Alert>
            <div className="flex flex-wrap gap-3">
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
              <ButtonLink
                to="/profile"
                variant="secondary"
                size="md"
                fullWidth={false}
              >
                Back to User Profile
              </ButtonLink>
            </div>
          </div>
        </Card>
      ) : isPlayerProfileNotFound || !playerProfile ? (
        <Card>
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-accent-bright">
                  Optional Player Identity
                </p>
                <h1 className="mt-1 font-display text-2xl font-extrabold uppercase tracking-tight text-text-primary sm:text-3xl">
                  No Football Player Profile Yet
                </h1>
              </div>
              <Shield
                className="h-6 w-6 shrink-0 text-accent-bright"
                aria-hidden="true"
              />
            </div>

            <Divider />

            <p className="text-sm leading-relaxed text-text-secondary">
              You have not created a Football Player Profile yet. Creating one
              lets you list your Kerala district, football experience, playing
              positions, and skills so others can discover your profile. Your
              general account role and user profile stay unchanged.
            </p>

            <div className="flex flex-wrap gap-3 pt-2">
              <ButtonLink
                to="/players/profile/create"
                variant="primary"
                size="md"
                fullWidth={false}
                leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
              >
                Create Football Profile
              </ButtonLink>

              <ButtonLink
                to="/players/discover"
                variant="outline"
                size="md"
                fullWidth={false}
                leftIcon={<Compass className="h-4 w-4" aria-hidden="true" />}
              >
                Discover Players
              </ButtonLink>
            </div>
          </div>
        </Card>
      ) : (
        <div className="space-y-6">
          {routeState?.created ? (
            <Alert variant="success">
              Your football player profile has been created. You can refine your
              positions, skills, and discovery settings anytime below.
            </Alert>
          ) : null}

          <OwnPlayerProfileView
            profile={playerProfile}
            isRefreshing={isFetching}
            onRefresh={() => void refetch()}
          />

          <PlayerVisibilityCard
            isDiscoverable={playerProfile.isDiscoverable}
            isUpdating={isUpdatingVisibility}
            onUpdateVisibility={updateVisibility}
          />

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
            <PlayerPositionsManager
              positions={playerProfile.positions}
              catalog={positionsQuery.data ?? []}
              isLoadingCatalog={positionsQuery.isLoading}
              catalogError={
                positionsQuery.isError
                  ? mapPlayerErrorMessage(
                      positionsQuery.error,
                      'Unable to load positions catalog.',
                    )
                  : null
              }
              onRetryCatalog={() => void positionsQuery.refetch()}
              isAdding={isAddingPosition}
              isRemoving={isRemovingPosition}
              onAddPosition={addPosition}
              onRemovePosition={removePosition}
            />

            <PlayerSkillsManager
              skills={playerProfile.skills}
              catalog={skillsQuery.data ?? []}
              isLoadingCatalog={skillsQuery.isLoading}
              catalogError={
                skillsQuery.isError
                  ? mapPlayerErrorMessage(
                      skillsQuery.error,
                      'Unable to load skills catalog.',
                    )
                  : null
              }
              onRetryCatalog={() => void skillsQuery.refetch()}
              isAdding={isAddingSkill}
              isRemoving={isRemovingSkill}
              onAddSkill={addSkill}
              onRemoveSkill={removeSkill}
            />
          </div>
        </div>
      )}
    </AuthenticatedPageTemplate>
  );
}
