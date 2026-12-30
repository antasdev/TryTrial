import { useNavigate, useSearchParams } from 'react-router-dom';
import { Shield } from 'lucide-react';
import { Alert } from '../components/atoms/Alert';
import { Card } from '../components/atoms/Card';
import { Loader } from '../components/atoms/Loader';
import { ButtonLink } from '../components/molecules/ButtonLink';
import { ClubCreateForm } from '../components/organisms/clubs/ClubCreateForm';
import { PlatformFooter } from '../components/organisms/layout/PlatformFooter';
import { AuthenticatedPageTemplate } from '../components/templates/AuthenticatedPageTemplate';
import {
  mapClubErrorMessage,
  useMyManagerApplications,
} from '../hooks/useClubs';

export function CreateClubPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedAppId = searchParams.get('applicationId');

  const applicationsQuery = useMyManagerApplications();
  const applications = applicationsQuery.data?.applications ?? [];

  const eligibleApplication =
    applications.find(
      (app) =>
        app.status === 'APPROVED' &&
        !app.clubId &&
        (!requestedAppId || app.id === requestedAppId),
    ) ?? null;

  return (
    <AuthenticatedPageTemplate footer={<PlatformFooter />}>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.14em] uppercase text-accent-bright">
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              <span>TryTrial • Club Registration</span>
            </p>
            <h1 className="font-display text-3xl font-extrabold uppercase tracking-tight text-text-primary sm:text-4xl">
              Launch Club
            </h1>
          </div>

          <ButtonLink
            to="/clubs/apply"
            variant="outline"
            size="md"
            fullWidth={false}
          >
            Manager Applications
          </ButtonLink>
        </div>

        {applicationsQuery.isLoading ? (
          <Card className="flex min-h-[220px] items-center justify-center">
            <Loader size="lg" label="Checking application eligibility..." />
          </Card>
        ) : applicationsQuery.isError ? (
          <Alert variant="error">
            {mapClubErrorMessage(
              applicationsQuery.error,
              'Could not verify manager application eligibility.',
            )}
          </Alert>
        ) : !eligibleApplication ? (
          <Card className="space-y-4">
            <Alert variant="info">
              You need an approved manager application that has not yet been used
              to create a club.
            </Alert>
            <ButtonLink
              to="/clubs/apply"
              variant="primary"
              size="md"
              fullWidth={false}
            >
              Go to Manager Applications
            </ButtonLink>
          </Card>
        ) : (
          <ClubCreateForm
            application={eligibleApplication}
            onCreated={(clubId) => void navigate(`/clubs/${clubId}`)}
          />
        )}
      </div>
    </AuthenticatedPageTemplate>
  );
}
