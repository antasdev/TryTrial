import { RefreshCw, Shield } from 'lucide-react';
import { Alert } from '../../atoms/Alert';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { Loader } from '../../atoms/Loader';
import { ButtonLink } from '../../molecules/ButtonLink';

export interface ProfileLoadFallbackProps {
  isLoading: boolean;
  isFetching: boolean;
  isProfileNotFound: boolean;
  errorMessage?: string | null;
  onRetry: () => void;
}

export function ProfileLoadFallback({
  isLoading,
  isFetching,
  isProfileNotFound,
  errorMessage,
  onRetry,
}: ProfileLoadFallbackProps) {
  if (isLoading) {
    return (
      <Card className="flex min-h-[260px] items-center justify-center">
        <Loader
          size="lg"
          label="Loading your TryTrial profile..."
          className="text-sm [&_svg]:text-accent-bright"
        />
      </Card>
    );
  }

  if (isProfileNotFound) {
    return (
      <Card>
        <div className="space-y-4">
          <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight text-text-primary">
            Profile Not Found
          </h1>
          <Alert variant="warning">
            Your user profile record could not be found for this account. Try
            refreshing, or return to your Passport overview.
          </Alert>
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="secondary"
              size="md"
              isLoading={isFetching}
              loadingText="Retrying..."
              leftIcon={
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              }
              onClick={onRetry}
            >
              Retry
            </Button>
            <ButtonLink
              to="/passport"
              variant="primary"
              size="md"
              fullWidth={false}
              leftIcon={<Shield className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Back to Passport
            </ButtonLink>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <div className="space-y-4">
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight text-text-primary">
          Unable to Load Profile
        </h1>
        <Alert variant="error">
          {errorMessage ??
            'We could not retrieve your profile details right now.'}
        </Alert>
        <div className="flex flex-wrap gap-3">
          <Button
            type="button"
            variant="primary"
            size="md"
            isLoading={isFetching}
            loadingText="Retrying..."
            leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={onRetry}
          >
            Retry
          </Button>
          <ButtonLink
            to="/passport"
            variant="secondary"
            size="md"
            fullWidth={false}
            leftIcon={<Shield className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Back to Passport
          </ButtonLink>
        </div>
      </div>
    </Card>
  );
}
