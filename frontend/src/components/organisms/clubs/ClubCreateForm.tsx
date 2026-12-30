import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { PlusCircle, UploadCloud } from 'lucide-react';
import { useForm } from 'react-hook-form';
import {
  mapClubErrorMessage,
  useCreateClubMutation,
} from '../../../hooks/useClubs';
import {
  createClubFormSchema,
  validateClubImageFile,
  type CreateClubFormValues,
} from '../../../schemas/club.schemas';
import { clubService } from '../../../services/club.service';
import type { CreateClubRequest, ManagerApplication } from '../../../types/club.types';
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

export interface ClubCreateFormProps {
  application: ManagerApplication;
  onCreated: (clubId: string) => void;
}

export function ClubCreateForm({
  application,
  onCreated,
}: ClubCreateFormProps) {
  const createClubMutation = useCreateClubMutation();
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [uploadStage, setUploadStage] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CreateClubFormValues>({
    resolver: zodResolver(createClubFormSchema),
    defaultValues: {
      name: application.proposedClubName,
      location: application.proposedLocation,
      district: application.proposedDistrict,
      description: application.proposedDescription ?? '',
      contactEmail: application.proposedContactEmail ?? '',
      contactPhone: application.proposedContactPhone ?? '',
    },
  });

  const isBusy = Boolean(uploadStage) || createClubMutation.isPending;

  const uploadStagedImage = async (
    purpose: 'CLUB_LOGO' | 'CLUB_COVER_IMAGE',
    file: File,
  ) => {
    return clubService.uploadFileToStagedS3({ purpose, file });
  };

  const onSubmit = async (values: CreateClubFormValues) => {
    if (isBusy) return;
    setFileError(null);
    setSubmitError(null);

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
      const payload: CreateClubRequest = {
        applicationId: application.id,
        name: values.name.trim(),
        location: values.location.trim(),
        district: values.district,
        description: values.description?.trim() || null,
        contactEmail: values.contactEmail?.trim() || null,
        contactPhone: values.contactPhone?.trim() || null,
      };

      if (logoFile) {
        setUploadStage('Uploading club logo...');
        const ref = await uploadStagedImage('CLUB_LOGO', logoFile);
        payload.logoKey = ref.objectKey;
        payload.logoUploadToken = ref.uploadToken;
      }

      if (coverFile) {
        setUploadStage('Uploading club cover image...');
        const ref = await uploadStagedImage('CLUB_COVER_IMAGE', coverFile);
        payload.coverImageKey = ref.objectKey;
        payload.coverImageUploadToken = ref.uploadToken;
      }

      setUploadStage('Creating club...');
      const result = await createClubMutation.mutateAsync(payload);
      onCreated(result.club.id);
    } catch (error: unknown) {
      setSubmitError(
        mapClubErrorMessage(
          error,
          'Could not create the club right now. Please try again.',
        ),
      );
    } finally {
      setUploadStage(null);
    }
  };

  return (
    <Card>
      <div className="space-y-1">
        <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-accent-bright">
          Approved Manager Application
        </p>
        <h2 className="font-display text-2xl font-extrabold uppercase tracking-tight text-text-primary">
          Create Your Club
        </h2>
        <p className="text-xs text-text-secondary">
          Club name and district become immutable once created. Verify them
          carefully before submitting.
        </p>
      </div>

      <Divider className="my-5" />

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

      <form
        onSubmit={(event) => void handleSubmit(onSubmit)(event)}
        className="space-y-4"
        noValidate
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="club-create-name" showErrorStatus={Boolean(errors.name)}>
              Club Name *
            </Label>
            <Input
              id="club-create-name"
              {...register('name')}
              hasError={Boolean(errors.name)}
              disabled={isBusy}
            />
            {errors.name?.message ? (
              <FormError message={errors.name.message} />
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor="club-create-district"
              showErrorStatus={Boolean(errors.district)}
            >
              Kerala District *
            </Label>
            <select
              id="club-create-district"
              {...register('district')}
              disabled={isBusy}
              className={SELECT_CLASSES}
            >
              {KERALA_DISTRICTS.map((district) => (
                <option key={district} value={district}>
                  {district}
                </option>
              ))}
            </select>
            {errors.district?.message ? (
              <FormError message={errors.district.message} />
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label
              htmlFor="club-create-location"
              showErrorStatus={Boolean(errors.location)}
            >
              Location *
            </Label>
            <Input
              id="club-create-location"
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
              htmlFor="club-create-email"
              showErrorStatus={Boolean(errors.contactEmail)}
            >
              Contact Email
            </Label>
            <Input
              id="club-create-email"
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
              htmlFor="club-create-phone"
              showErrorStatus={Boolean(errors.contactPhone)}
            >
              Contact Phone
            </Label>
            <Input
              id="club-create-phone"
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
          <Label htmlFor="club-create-description">Description</Label>
          <textarea
            id="club-create-description"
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
            <Label htmlFor="club-create-logo">
              Club Logo (JPG/PNG/WebP, max 5 MB)
            </Label>
            <input
              id="club-create-logo"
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
            <Label htmlFor="club-create-cover">
              Cover Image (JPG/PNG/WebP, max 5 MB)
            </Label>
            <input
              id="club-create-cover"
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

        <div className="flex justify-end pt-2">
          <Button
            type="submit"
            variant="primary"
            size="md"
            isLoading={isBusy}
            loadingText={uploadStage ?? 'Creating club...'}
            leftIcon={<PlusCircle className="h-4 w-4" aria-hidden="true" />}
          >
            Create Club
          </Button>
        </div>
      </form>
    </Card>
  );
}
