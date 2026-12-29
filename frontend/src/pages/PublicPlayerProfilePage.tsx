import { ArrowLeft, Compass, RefreshCw } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { Alert } from '../components/atoms/Alert';
import { Button } from '../components/atoms/Button';
import { Card } from '../components/atoms/Card';
import { Loader } from '../components/atoms/Loader';
import { ButtonLink } from '../components/molecules/ButtonLink';
import { PlatformFooter } from '../components/organisms/layout/PlatformFooter';
import { PublicPlayerProfileCard } from '../components/organisms/player/PublicPlayerProfileCard';
import { AuthenticatedPageTemplate } from '../components/templates/AuthenticatedPageTemplate';
import { usePublicPlayerProfileQuery } from '../hooks/usePlayerDiscovery';
import { mapPlayerErrorMessage } from '../hooks/usePlayerProfile';
import { ApiServiceError } from '../services/api';

export function PublicPlayerProfilePage() {
  const { userId } = useParams<{ userId: string }>();
  const {
    data: profile,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = usePublicPlayerProfileQuery(userId);

  const isNotFoundOrUnavailable =
    error instanceof ApiServiceError &&
    (error.statusCode === 404 || error.code === 'PLAYER_PROFILE_NOT_FOUND');

  const isValidationError =
    error instanceof ApiServiceError &&
    (error.statusCode === 400 || error.code === 'VALIDATION_ERROR');

  return (
    <AuthenticatedPageTemplate footer={<PlatformFooter />}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ButtonLink
            to="/players/discover"
            variant="outline"
            size="sm"
            fullWidth={false}
            leftIcon={<ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Back to Discover Players
          </ButtonLink>
        </div>

        {isLoading ? (
          <Card className="flex min-h-[260px] items-center justify-center">
            <Loader
              size="lg"
              label="Loading public player profile..."
              className="text-sm [&_svg]:text-accent-bright"
            />
          </Card>
        ) : isError ? (
          <Card className="space-y-4">
            <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight text-text-primary">
              {isNotFoundOrUnavailable
                ? 'Player Profile Not Available'
                : isValidationError
                  ? 'Invalid Player Profile Link'
                  : 'Unable to Load Player Profile'}
            </h1>
            <Alert variant={isNotFoundOrUnavailable ? 'warning' : 'error'}>
              {isNotFoundOrUnavailable
                ? 'This football player profile could not be found or is not currently available.'
                : mapPlayerErrorMessage(
                    error,
                    'We could not load this player profile right now.',
                  )}
            </Alert>
            <div className="flex flex-wrap gap-3">
              {!isNotFoundOrUnavailable && !isValidationError ? (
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
              ) : null}
              <ButtonLink
                to="/players/discover"
                variant="secondary"
                size="md"
                fullWidth={false}
                leftIcon={<Compass className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Browse Discoverable Players
              </ButtonLink>
            </div>
          </Card>
        ) : profile ? (
          <PublicPlayerProfileCard profile={profile} />
        ) : null}
      </div>
    </AuthenticatedPageTemplate>
  );
}
