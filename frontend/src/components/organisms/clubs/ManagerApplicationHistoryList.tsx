import { useState } from 'react';
import { ExternalLink, FileText, PlusCircle } from 'lucide-react';
import { mapClubErrorMessage } from '../../../hooks/useClubs';
import { clubService } from '../../../services/club.service';
import type { ManagerApplication } from '../../../types/club.types';
import { Alert } from '../../atoms/Alert';
import { Badge } from '../../atoms/Badge';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';
import { ButtonLink } from '../../molecules/ButtonLink';

export interface ManagerApplicationHistoryListProps {
  applications: ManagerApplication[];
  eligibleToReapplyAt: string | null;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function statusTone(
  status: ManagerApplication['status'],
): 'emerald' | 'crimson' | 'neutral' {
  if (status === 'APPROVED') return 'emerald';
  if (status === 'REJECTED') return 'crimson';
  return 'neutral';
}

export function ManagerApplicationHistoryList({
  applications,
  eligibleToReapplyAt,
}: ManagerApplicationHistoryListProps) {
  const [renderTimeMs] = useState(() => Date.now());
  const [loadingProofId, setLoadingProofId] = useState<string | null>(null);
  const [proofError, setProofError] = useState<string | null>(null);
  const isCooldownActive = Boolean(
    eligibleToReapplyAt &&
      new Date(eligibleToReapplyAt).getTime() > renderTimeMs,
  );

  const handleOpenProof = async (applicationId: string) => {
    setProofError(null);
    setLoadingProofId(applicationId);
    try {
      const result = await clubService.getManagerApplicationProofUrl(applicationId);
      window.open(result.downloadUrl, '_blank', 'noopener,noreferrer');
    } catch (error: unknown) {
      setProofError(
        mapClubErrorMessage(error, 'Could not open proof document right now.'),
      );
    } finally {
      setLoadingProofId(null);
    }
  };

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
            Application History
          </h2>
          <p className="mt-1 text-xs text-text-secondary">
            Track review status, rejection feedback, and create your club once
            approved.
          </p>
        </div>
        {isCooldownActive && eligibleToReapplyAt ? (
          <Badge tone="neutral">
            Reapply after {formatDateTime(eligibleToReapplyAt)}
          </Badge>
        ) : null}
      </div>

      <Divider className="my-4" />

      {proofError ? (
        <Alert variant="error" className="mb-4">
          {proofError}
        </Alert>
      ) : null}

      {applications.length === 0 ? (
        <p className="text-sm text-text-secondary">
          You have not submitted any club manager applications yet.
        </p>
      ) : (
        <ul className="space-y-4">
          {applications.map((app) => (
            <li
              key={app.id}
              className="rounded-input border border-border-subtle bg-bg-input p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-lg font-extrabold uppercase tracking-tight text-text-primary">
                      {app.proposedClubName}
                    </h3>
                    <Badge tone={statusTone(app.status)}>{app.status}</Badge>
                  </div>
                  <p className="text-xs text-text-secondary">
                    {app.proposedLocation}, {app.proposedDistrict} • Submitted{' '}
                    {formatDateTime(app.createdAt)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {app.hasProofDocument ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      isLoading={loadingProofId === app.id}
                      loadingText="Opening..."
                      leftIcon={
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      }
                      rightIcon={
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      }
                      onClick={() => void handleOpenProof(app.id)}
                    >
                      View Proof
                    </Button>
                  ) : null}

                  {app.status === 'APPROVED' && !app.clubId ? (
                    <ButtonLink
                      to={`/clubs/create?applicationId=${encodeURIComponent(app.id)}`}
                      variant="primary"
                      size="sm"
                      fullWidth={false}
                      leftIcon={
                        <PlusCircle
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                      }
                    >
                      Create Club
                    </ButtonLink>
                  ) : null}

                  {app.clubId ? (
                    <ButtonLink
                      to={`/clubs/${app.clubId}`}
                      variant="secondary"
                      size="sm"
                      fullWidth={false}
                    >
                      View Created Club
                    </ButtonLink>
                  ) : null}
                </div>
              </div>

              {app.rejectionReason ? (
                <Alert variant="error" className="mt-3">
                  <span className="font-semibold">Rejection Reason:</span>{' '}
                  {app.rejectionReason}
                </Alert>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
