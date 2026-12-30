import { useState } from 'react';
import { RefreshCw, Shield } from 'lucide-react';
import { Alert } from '../components/atoms/Alert';
import { Button } from '../components/atoms/Button';
import { Card } from '../components/atoms/Card';
import { Loader } from '../components/atoms/Loader';
import { ButtonLink } from '../components/molecules/ButtonLink';
import { ManagerApplicationForm } from '../components/organisms/clubs/ManagerApplicationForm';
import { ManagerApplicationHistoryList } from '../components/organisms/clubs/ManagerApplicationHistoryList';
import { PlatformFooter } from '../components/organisms/layout/PlatformFooter';
import { AuthenticatedPageTemplate } from '../components/templates/AuthenticatedPageTemplate';
import {
  mapClubErrorMessage,
  useMyActiveMembership,
  useMyManagerApplications,
} from '../hooks/useClubs';

export function ManagerApplicationPage() {
  const [renderTimeMs] = useState(() => Date.now());
  const applicationsQuery = useMyManagerApplications();
  const membershipQuery = useMyActiveMembership();

  const data = applicationsQuery.data;
  const activeMembership = membershipQuery.data;

  let disabledReason: string | null = null;
  if (activeMembership) {
    disabledReason = `You already belong to ${activeMembership.club.name} (${activeMembership.membership.role}). Leave or transfer your current club before applying to manage a new club.`;
  } else if (data?.currentStatus === 'PENDING') {
    disabledReason =
      'You currently have a pending manager application under admin review.';
  } else if (data?.currentStatus === 'APPROVED') {
    const unusedApproved = data.applications.find(
      (app) => app.status === 'APPROVED' && !app.clubId,
    );
    if (unusedApproved) {
      disabledReason =
        'Your manager application has been approved! Use the Create Club button below to launch your club.';
    }
  } else if (
    data?.eligibleToReapplyAt &&
    new Date(data.eligibleToReapplyAt).getTime() > renderTimeMs
  ) {
    disabledReason = `A 30-day reapplication cooldown is active until ${new Date(data.eligibleToReapplyAt).toLocaleDateString('en-IN')}.`;
  }

  return (
    <AuthenticatedPageTemplate footer={<PlatformFooter />}>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.14em] uppercase text-accent-bright">
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              <span>TryTrial • Club Governance</span>
            </p>
            <h1 className="font-display text-3xl font-extrabold uppercase tracking-tight text-text-primary sm:text-4xl">
              Club Manager Application
            </h1>
            <p className="text-sm text-text-secondary">
              Apply for club manager verification to register and manage a
              football club in Kerala.
            </p>
          </div>

          <ButtonLink to="/clubs" variant="outline" size="md" fullWidth={false}>
            Back to Clubs
          </ButtonLink>
        </div>

        {applicationsQuery.isLoading ? (
          <Card className="flex min-h-[220px] items-center justify-center">
            <Loader
              size="lg"
              label="Loading your manager applications..."
              className="text-sm [&_svg]:text-accent-bright"
            />
          </Card>
        ) : applicationsQuery.isError ? (
          <Card className="space-y-4">
            <Alert variant="error">
              {mapClubErrorMessage(
                applicationsQuery.error,
                'Could not load manager application status.',
              )}
            </Alert>
            <Button
              type="button"
              variant="primary"
              size="md"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => void applicationsQuery.refetch()}
            >
              Retry
            </Button>
          </Card>
        ) : (
          <div className="space-y-6">
            <ManagerApplicationForm disabledReason={disabledReason} />
            <ManagerApplicationHistoryList
              applications={data?.applications ?? []}
              eligibleToReapplyAt={data?.eligibleToReapplyAt ?? null}
            />
          </div>
        )}
      </div>
    </AuthenticatedPageTemplate>
  );
}
