import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Save, UploadCloud } from 'lucide-react';
import { useForm } from 'react-hook-form';
import {
  mapClubErrorMessage,
  useUpdateClubMutation,
} from '../../../hooks/useClubs';
import {
  updateClubFormSchema,
  validateClubImageFile,
  type UpdateClubFormValues,
} from '../../../schemas/club.schemas';
import { clubService } from '../../../services/club.service';
import type { ClubDetail, UpdateClubRequest } from '../../../types/club.types';
import { Alert } from '../../atoms/Alert';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';
import { FormError } from '../../atoms/FormError';
import { Input } from '../../atoms/Input';
import { Label } from '../../atoms/Label';

const TEXTAREA_CLASSES =
  'w-full rounded-input border border-border-subtle bg-bg-input px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted transition-colors focus:border-white/35 focus:outline-none focus:ring-2 focus:ring-[var(--ring-default)]';

export interface ClubEditFormProps {
  club: ClubDetail;
}

export function ClubEditForm({ club }: ClubEditFormProps) {
  const updateMutation = useUpdateClubMutation(club.id);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [uploadStage, setUploadStage] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<UpdateClubFormValues>({
    resolver: zodResolver(updateClubFormSchema),
    defaultValues: {
      location: club.location,
      description: club.description ?? '',
      contactEmail: club.contactEmail ?? '',
      contactPhone: club.contactPhone ?? '',
    },
  });

  const isBusy = Boolean(uploadStage) || updateMutation.isPending;

  const uploadClubImage = async (
    purpose: 'CLUB_LOGO' | 'CLUB_COVER_IMAGE',
    file: File,
  ) => {
    return clubService.uploadFileToStagedS3({
      purpose,
      file,
      clubId: club.id,
    });
  };

  const onSubmit = async (values: UpdateClubFormValues) => {
    if (isBusy) return;
    setFileError(null);
    setSubmitError(null);
    setSuccessMessage(null);

    if (logoFile) {
      const check = validateClubImageFile(logoFile);
      if (!check.valid) {
        setFileError(check.error ?? 'Invalid logo file.');
        return;
      }
    }

    if (coverFile) {
      const check = validateClubImageFile(coverFile);
      if (!check.valid) {
        setFileError(check.error ?? 'Invalid cover image file.');
        return;
      }
    }

    try {
      const payload: UpdateClubRequest = {
        location: values.location.trim(),
        description: values.description?.trim() || null,
        contactEmail: values.contactEmail?.trim() || null,
        contactPhone: values.contactPhone?.trim() || null,
      };

      if (logoFile) {
        setUploadStage('Uploading new club logo...');
        const ref = await uploadClubImage('CLUB_LOGO', logoFile);
        payload.logoKey = ref.objectKey;
        payload.logoUploadToken = ref.uploadToken;
      }

      if (coverFile) {
        setUploadStage('Uploading new cover image...');
        const ref = await uploadClubImage('CLUB_COVER_IMAGE', coverFile);
        payload.coverImageKey = ref.objectKey;
        payload.coverImageUploadToken = ref.uploadToken;
      }

      setUploadStage('Saving club updates...');
      await updateMutation.mutateAsync(payload);
      setLogoFile(null);
      setCoverFile(null);
      setSuccessMessage('Club details updated successfully.');
    } catch (error: unknown) {
      setSubmitError(
        mapClubErrorMessage(error, 'Could not update club details.'),
      );
    } finally {
      setUploadStage(null);
    }
  };

  return (
    <Card>
      <div className="space-y-1">
        <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
          Club Operational Details
        </h2>
        <p className="text-xs text-text-secondary">
          Club name ({club.name}) and district ({club.district}) are immutable.
          You can update location, description, contact details, logo, and
          cover image.
        </p>
      </div>

      <Divider className="my-4" />

      {fileError ? (
        <Alert variant="error" className="mb-4">
          {fileError}
        </Alert>
      ) : null}

      {submitError ? (
        <Alert variant="error" className="mb-4">
          {submitError}
        </Alert>
      ) : null}

      {successMessage ? (
        <Alert variant="success" className="mb-4">
          {successMessage}
        </Alert>
      ) : null}

      <form
        onSubmit={(event) => void handleSubmit(onSubmit)(event)}
        className="space-y-4"
        noValidate
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label
              htmlFor="club-edit-location"
              showErrorStatus={Boolean(errors.location)}
            >
              Location *
            </Label>
            <Input
              id="club-edit-location"
              {...register('location')}
              hasError={Boolean(errors.location)}
              disabled={isBusy}
            />
            {errors.location?.message ? (
              <FormError message={errors.location.message} />
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor="club-edit-email"
              showErrorStatus={Boolean(errors.contactEmail)}
            >
              Contact Email
            </Label>
            <Input
              id="club-edit-email"
              type="email"
              {...register('contactEmail')}
              hasError={Boolean(errors.contactEmail)}
              disabled={isBusy}
            />
            {errors.contactEmail?.message ? (
              <FormError message={errors.contactEmail.message} />
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor="club-edit-phone"
              showErrorStatus={Boolean(errors.contactPhone)}
            >
              Contact Phone
            </Label>
            <Input
              id="club-edit-phone"
              {...register('contactPhone')}
              hasError={Boolean(errors.contactPhone)}
              disabled={isBusy}
            />
            {errors.contactPhone?.message ? (
              <FormError message={errors.contactPhone.message} />
            ) : null}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="club-edit-description">Description</Label>
          <textarea
            id="club-edit-description"
            rows={3}
            {...register('description')}
            disabled={isBusy}
            className={TEXTAREA_CLASSES}
          />
          {errors.description?.message ? (
            <FormError message={errors.description.message} />
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-4 rounded-input border border-border-subtle bg-bg-input p-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="club-edit-logo">Replace Logo (max 5 MB)</Label>
            <input
              id="club-edit-logo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={isBusy}
              onChange={(event) => {
                setFileError(null);
                setLogoFile(event.target.files?.[0] ?? null);
              }}
              className="block w-full text-xs text-text-secondary file:mr-3 file:cursor-pointer file:rounded-input file:border file:border-border-subtle file:bg-bg-card file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-text-primary hover:file:border-white/30"
            />
            {logoFile ? (
              <p className="flex items-center gap-1 text-[11px] text-emerald-400">
                <UploadCloud className="h-3 w-3" aria-hidden="true" />
                <span className="truncate">{logoFile.name}</span>
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="club-edit-cover">
              Replace Cover Image (max 5 MB)
            </Label>
            <input
              id="club-edit-cover"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={isBusy}
              onChange={(event) => {
                setFileError(null);
                setCoverFile(event.target.files?.[0] ?? null);
              }}
              className="block w-full text-xs text-text-secondary file:mr-3 file:cursor-pointer file:rounded-input file:border file:border-border-subtle file:bg-bg-card file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-text-primary hover:file:border-white/30"
            />
            {coverFile ? (
              <p className="flex items-center gap-1 text-[11px] text-emerald-400">
                <UploadCloud className="h-3 w-3" aria-hidden="true" />
                <span className="truncate">{coverFile.name}</span>
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex justify-end">
          <Button
            type="submit"
            variant="primary"
            size="md"
            isLoading={isBusy}
            loadingText={uploadStage ?? 'Saving...'}
            leftIcon={<Save className="h-4 w-4" aria-hidden="true" />}
          >
            Save Changes
          </Button>
        </div>
      </form>
    </Card>
  );
}
