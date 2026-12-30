import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, ExternalLink, FileText, XCircle } from 'lucide-react';
import { useForm } from 'react-hook-form';
import {
  useAdminManagerApplicationDetail,
  useApproveManagerApplicationMutation,
  useRejectManagerApplicationMutation,
} from '../../../hooks/useAdminManagerApplications';
import { mapClubErrorMessage } from '../../../hooks/useClubs';
import {
  rejectManagerApplicationFormSchema,
  type RejectManagerApplicationFormValues,
} from '../../../schemas/club.schemas';
import { adminManagerApplicationsService } from '../../../services/adminManagerApplications.service';
import { Alert } from '../../atoms/Alert';
import { Badge } from '../../atoms/Badge';
import { Button } from '../../atoms/Button';
import { FormError } from '../../atoms/FormError';
import { Label } from '../../atoms/Label';
import { Loader } from '../../atoms/Loader';
import { Modal } from '../../molecules/Modal';

const TEXTAREA_CLASSES =
  'w-full rounded-input border border-border-subtle bg-bg-input px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted transition-colors focus:border-white/35 focus:outline-none focus:ring-2 focus:ring-[var(--ring-default)]';

export interface AdminManagerApplicationDetailModalProps {
  applicationId: string | null;
  onClose: () => void;
}

export function AdminManagerApplicationDetailModal({
  applicationId,
  onClose,
}: AdminManagerApplicationDetailModalProps) {
  const detailQuery = useAdminManagerApplicationDetail(
    applicationId,
    Boolean(applicationId),
  );
  const approveMutation = useApproveManagerApplicationMutation();
  const rejectMutation = useRejectManagerApplicationMutation();

  const [isLoadingProof, setIsLoadingProof] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<RejectManagerApplicationFormValues>({
    resolver: zodResolver(rejectManagerApplicationFormSchema),
    defaultValues: { rejectionReason: '' },
  });

  const isMutating = approveMutation.isPending || rejectMutation.isPending;
  const app = detailQuery.data;

  const handleOpenProof = async () => {
    if (!app) return;
    setActionError(null);
    setIsLoadingProof(true);
    try {
      const result = await adminManagerApplicationsService.getProofUrl(app.id);
      window.open(result.downloadUrl, '_blank', 'noopener,noreferrer');
    } catch (error: unknown) {
      setActionError(
        mapClubErrorMessage(error, 'Could not open proof document.'),
      );
    } finally {
      setIsLoadingProof(false);
    }
  };

  const handleApprove = async () => {
    if (!app || isMutating) return;
    setActionError(null);
    setActionSuccess(null);
    try {
      await approveMutation.mutateAsync(app.id);
      setActionSuccess('Application approved.');
    } catch (error: unknown) {
      setActionError(
        mapClubErrorMessage(error, 'Could not approve application.'),
      );
    }
  };

  const handleReject = async (values: RejectManagerApplicationFormValues) => {
    if (!app || isMutating) return;
    setActionError(null);
    setActionSuccess(null);
    try {
      await rejectMutation.mutateAsync({
        applicationId: app.id,
        rejectionReason: values.rejectionReason.trim(),
      });
      reset();
      setActionSuccess('Application rejected with documented reason.');
    } catch (error: unknown) {
      setActionError(
        mapClubErrorMessage(error, 'Could not reject application.'),
      );
    }
  };

  return (
    <Modal
      isOpen={Boolean(applicationId)}
      title="Manager Application Review"
      onClose={() => {
        setActionError(null);
        setActionSuccess(null);
        reset();
        onClose();
      }}
      footer={
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isMutating}
          onClick={onClose}
        >
          Close
        </Button>
      }
    >
      {detailQuery.isLoading ? (
        <div className="flex justify-center py-8">
          <Loader size="md" label="Loading application details..." />
        </div>
      ) : detailQuery.isError || !app ? (
        <Alert variant="error">
          {mapClubErrorMessage(
            detailQuery.error,
            'Could not load application details.',
          )}
        </Alert>
      ) : (
        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-extrabold uppercase tracking-tight text-text-primary">
                {app.proposedClubName}
              </h3>
              <p className="text-text-secondary">
                {app.proposedLocation}, {app.proposedDistrict}
              </p>
            </div>
            <Badge
              tone={
                app.status === 'APPROVED'
                  ? 'emerald'
                  : app.status === 'REJECTED'
                    ? 'crimson'
                    : 'neutral'
              }
            >
              {app.status}
            </Badge>
          </div>

          <div className="space-y-1.5 rounded-input border border-border-subtle bg-bg-input p-3">
            <p className="font-semibold text-text-primary">
              Applicant:{' '}
              {app.applicant.displayName ??
                app.applicant.userName ??
                app.applicant.email}
            </p>
            <p className="text-text-secondary">Email: {app.applicant.email}</p>
            {app.reason ? (
              <p className="pt-1 text-text-secondary">
                <span className="font-semibold text-text-primary">Reason:</span>{' '}
                {app.reason}
              </p>
            ) : null}
            {app.proposedDescription ? (
              <p className="text-text-secondary">
                <span className="font-semibold text-text-primary">
                  Description:
                </span>{' '}
                {app.proposedDescription}
              </p>
            ) : null}
          </div>

          {app.hasProofDocument ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              isLoading={isLoadingProof}
              leftIcon={<FileText className="h-3.5 w-3.5" aria-hidden="true" />}
              rightIcon={<ExternalLink className="h-3 w-3" aria-hidden="true" />}
              onClick={() => void handleOpenProof()}
            >
              Open Proof Document
            </Button>
          ) : null}

          {actionError ? <Alert variant="error">{actionError}</Alert> : null}
          {actionSuccess ? (
            <Alert variant="success">{actionSuccess}</Alert>
          ) : null}

          {app.rejectionReason ? (
            <Alert variant="error">
              <span className="font-semibold">Recorded Rejection Reason:</span>{' '}
              {app.rejectionReason}
            </Alert>
          ) : null}

          {app.status === 'PENDING' ? (
            <div className="space-y-4 border-t border-border-subtle pt-4">
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={isMutating}
                  isLoading={approveMutation.isPending}
                  leftIcon={
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  }
                  onClick={() => void handleApprove()}
                >
                  Approve Application
                </Button>
              </div>

              <form
                onSubmit={(event) => void handleSubmit(handleReject)(event)}
                className="space-y-2"
                noValidate
              >
                <Label
                  htmlFor="admin-rejection-reason"
                  showErrorStatus={Boolean(errors.rejectionReason)}
                >
                  Reject with Mandatory Reason
                </Label>
                <textarea
                  id="admin-rejection-reason"
                  rows={2}
                  {...register('rejectionReason')}
                  disabled={isMutating}
                  className={TEXTAREA_CLASSES}
                  placeholder="Provide a clear reason for rejecting this application..."
                />
                {errors.rejectionReason?.message ? (
                  <FormError message={errors.rejectionReason.message} />
                ) : null}
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  disabled={isMutating}
                  isLoading={rejectMutation.isPending}
                  leftIcon={
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  }
                >
                  Reject Application
                </Button>
              </form>
            </div>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
