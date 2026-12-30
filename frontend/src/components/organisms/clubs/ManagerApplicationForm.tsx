import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { FileUp, Send } from 'lucide-react';
import { useForm } from 'react-hook-form';
import {
  mapClubErrorMessage,
  useSubmitManagerApplicationMutation,
} from '../../../hooks/useClubs';
import {
  managerApplicationFormSchema,
  validateProofDocumentFile,
  type ManagerApplicationFormValues,
} from '../../../schemas/club.schemas';
import { clubService } from '../../../services/club.service';
import type { SubmitManagerApplicationRequest } from '../../../types/club.types';
import { KERALA_DISTRICTS } from '../../../types/player.types';
import { Alert } from '../../atoms/Alert';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';
import { FormError } from '../../atoms/FormError';
import { Input } from '../../atoms/Input';
import { Label } from '../../atoms/Label';

const SELECT_CLASSES =
  'h-[var(--height-input)] w-full rounded-input border border-border-subtle bg-bg-input px-3.5 text-sm text-text-primary transition-colors focus:border-white/35 focus:outline-none focus:ring-2 focus:ring-[var(--ring-default)]';

const TEXTAREA_CLASSES =
  'w-full rounded-input border border-border-subtle bg-bg-input px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted transition-colors focus:border-white/35 focus:outline-none focus:ring-2 focus:ring-[var(--ring-default)]';

export interface ManagerApplicationFormProps {
  disabledReason?: string | null;
  onSubmitted?: () => void;
}

export function ManagerApplicationForm({
  disabledReason = null,
  onSubmitted,
}: ManagerApplicationFormProps) {
  const submitMutation = useSubmitManagerApplicationMutation();

  const [proofFile, setProofFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [uploadStageLabel, setUploadStageLabel] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ManagerApplicationFormValues>({
    resolver: zodResolver(managerApplicationFormSchema),
    defaultValues: {
      proposedClubName: '',
      proposedLocation: '',
      proposedDistrict: 'Ernakulam',
      reason: '',
      proposedDescription: '',
      proposedContactEmail: '',
      proposedContactPhone: '',
    },
  });

  const isBusy = Boolean(uploadStageLabel) || submitMutation.isPending;

  const uploadStagedFile = async (
    purpose: 'MANAGER_PROOF_DOCUMENT',
    file: File,
  ) => {
    return clubService.uploadFileToStagedS3({ purpose, file });
  };

  const onSubmit = async (values: ManagerApplicationFormValues) => {
    if (disabledReason || isBusy) return;
    setFileError(null);
    setSubmitError(null);
    setSuccessMessage(null);

    const proofCheck = validateProofDocumentFile(proofFile);
    if (!proofCheck.valid || !proofFile) {
      setFileError(proofCheck.error ?? 'Proof document is required.');
      return;
    }

    try {
      setUploadStageLabel('Uploading proof document...');
      const proofRef = await uploadStagedFile(
        'MANAGER_PROOF_DOCUMENT',
        proofFile,
      );

      const payload: SubmitManagerApplicationRequest = {
        proposedClubName: values.proposedClubName.trim(),
        proposedLocation: values.proposedLocation.trim(),
        proposedDistrict: values.proposedDistrict,
        proofDocumentKey: proofRef.objectKey,
        proofUploadToken: proofRef.uploadToken,
        reason: values.reason?.trim() || null,
        proposedDescription: values.proposedDescription?.trim() || null,
        proposedContactEmail: values.proposedContactEmail?.trim() || null,
        proposedContactPhone: values.proposedContactPhone?.trim() || null,
      };

      setUploadStageLabel('Submitting application...');
      await submitMutation.mutateAsync(payload);

      setSuccessMessage(
        'Your club manager application has been submitted for admin review.',
      );
      setProofFile(null);
      reset();
      onSubmitted?.();
    } catch (error: unknown) {
      setSubmitError(
        mapClubErrorMessage(
          error,
          'Could not submit manager application. Please try again.',
        ),
      );
    } finally {
      setUploadStageLabel(null);
    }
  };

  return (
    <Card>
      <div className="space-y-1">
        <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-accent-bright">
          Club Manager Verification
        </p>
        <h2 className="font-display text-2xl font-extrabold uppercase tracking-tight text-text-primary">
          Apply to Manage a Club
        </h2>
        <p className="text-xs text-text-secondary">
          Submit your proposed club details and official proof document (PDF,
          JPG, or PNG up to 10 MB) for admin review.
        </p>
      </div>

      <Divider className="my-5" />

      {disabledReason ? (
        <Alert variant="info" className="mb-4">
          {disabledReason}
        </Alert>
      ) : null}

      {successMessage ? (
        <Alert variant="success" className="mb-4">
          {successMessage}
        </Alert>
      ) : null}

      {submitError ? (
        <Alert variant="error" className="mb-4">
          {submitError}
        </Alert>
      ) : null}

      {fileError ? (
        <Alert variant="error" className="mb-4">
          {fileError}
        </Alert>
      ) : null}

      <form
        onSubmit={(event) => void handleSubmit(onSubmit)(event)}
        className="space-y-4"
        noValidate
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label
              htmlFor="proposedClubName"
              showErrorStatus={Boolean(errors.proposedClubName)}
            >
              Proposed Club Name *
            </Label>
            <Input
              id="proposedClubName"
              {...register('proposedClubName')}
              hasError={Boolean(errors.proposedClubName)}
              disabled={Boolean(disabledReason) || isBusy}
              placeholder="e.g. Kochi United FC"
            />
            {errors.proposedClubName?.message ? (
              <FormError message={errors.proposedClubName.message} />
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor="proposedDistrict"
              showErrorStatus={Boolean(errors.proposedDistrict)}
            >
              Kerala District *
            </Label>
            <select
              id="proposedDistrict"
              {...register('proposedDistrict')}
              disabled={Boolean(disabledReason) || isBusy}
              className={SELECT_CLASSES}
            >
              {KERALA_DISTRICTS.map((district) => (
                <option key={district} value={district}>
                  {district}
                </option>
              ))}
            </select>
            {errors.proposedDistrict?.message ? (
              <FormError message={errors.proposedDistrict.message} />
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="space-y-1.5 sm:col-span-1">
            <Label
              htmlFor="proposedLocation"
              showErrorStatus={Boolean(errors.proposedLocation)}
            >
              Club Location *
            </Label>
            <Input
              id="proposedLocation"
              {...register('proposedLocation')}
              hasError={Boolean(errors.proposedLocation)}
              disabled={Boolean(disabledReason) || isBusy}
              placeholder="e.g. Kaloor, Kochi"
            />
            {errors.proposedLocation?.message ? (
              <FormError message={errors.proposedLocation.message} />
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor="proposedContactEmail"
              showErrorStatus={Boolean(errors.proposedContactEmail)}
            >
              Contact Email
            </Label>
            <Input
              id="proposedContactEmail"
              type="email"
              {...register('proposedContactEmail')}
              hasError={Boolean(errors.proposedContactEmail)}
              disabled={Boolean(disabledReason) || isBusy}
              placeholder="club@example.com"
            />
            {errors.proposedContactEmail?.message ? (
              <FormError message={errors.proposedContactEmail.message} />
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor="proposedContactPhone"
              showErrorStatus={Boolean(errors.proposedContactPhone)}
            >
              Contact Phone
            </Label>
            <Input
              id="proposedContactPhone"
              {...register('proposedContactPhone')}
              hasError={Boolean(errors.proposedContactPhone)}
              disabled={Boolean(disabledReason) || isBusy}
              placeholder="+91 9876543210"
            />
            {errors.proposedContactPhone?.message ? (
              <FormError message={errors.proposedContactPhone.message} />
            ) : null}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="proposedDescription">Proposed Club Description</Label>
          <textarea
            id="proposedDescription"
            rows={3}
            {...register('proposedDescription')}
            disabled={Boolean(disabledReason) || isBusy}
            className={TEXTAREA_CLASSES}
            placeholder="Describe your club's vision, training ground, and age groups..."
          />
          {errors.proposedDescription?.message ? (
            <FormError message={errors.proposedDescription.message} />
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="reason">Application Reason / Credentials</Label>
          <textarea
            id="reason"
            rows={2}
            {...register('reason')}
            disabled={Boolean(disabledReason) || isBusy}
            className={TEXTAREA_CLASSES}
            placeholder="Explain your role with the club and why you are applying..."
          />
          {errors.reason?.message ? (
            <FormError message={errors.reason.message} />
          ) : null}
        </div>

        <div className="space-y-2 rounded-input border border-border-subtle bg-bg-input p-4">
          <div className="space-y-1.5">
            <Label htmlFor="proofDocumentFile">
              Proof Document (PDF/JPG/PNG, max 10 MB) *
            </Label>
            <input
              id="proofDocumentFile"
              type="file"
              accept=".pdf,application/pdf,image/jpeg,image/png"
              disabled={Boolean(disabledReason) || isBusy}
              onChange={(event) => {
                setFileError(null);
                setProofFile(event.target.files?.[0] ?? null);
              }}
              className="block w-full text-xs text-text-secondary file:mr-3 file:cursor-pointer file:rounded-input file:border file:border-border-subtle file:bg-bg-card file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-text-primary hover:file:border-white/30"
            />
            {proofFile ? (
              <p className="flex items-center gap-1 text-[11px] text-emerald-400">
                <FileUp className="h-3 w-3" aria-hidden="true" />
                <span className="truncate">{proofFile.name}</span>
              </p>
            ) : null}
          </div>
          <p className="text-[11px] text-text-muted">
            Club logo and cover image can be uploaded after your application is
            approved, during club creation.
          </p>
        </div>

        <div className="flex justify-end pt-2">
          <Button
            type="submit"
            variant="primary"
            size="md"
            disabled={Boolean(disabledReason) || isBusy}
            isLoading={isBusy}
            loadingText={uploadStageLabel ?? 'Submitting...'}
            leftIcon={<Send className="h-4 w-4" aria-hidden="true" />}
          >
            Submit Application
          </Button>
        </div>
      </form>
    </Card>
  );
}
