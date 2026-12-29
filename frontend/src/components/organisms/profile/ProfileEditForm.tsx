import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AtSign,
  Calendar,
  MapPin,
  Phone,
  Save,
  User,
} from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import type { ProfileUpdateOutcome } from '../../../hooks/useOwnProfile';
import {
  buildUpdateProfileDiff,
  profileFormSchema,
  toProfileFormValues,
} from '../../../schemas/profile.schemas';
import type {
  OwnUserProfile,
  ProfileFormValues,
  UpdateOwnProfileRequest,
} from '../../../types/profile.types';
import { Alert } from '../../atoms/Alert';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';
import { FormError } from '../../atoms/FormError';
import { Label } from '../../atoms/Label';
import { Textarea } from '../../atoms/Textarea';
import { CheckboxField } from '../../molecules/CheckboxField';
import { FormField } from '../../molecules/FormField';

export interface ProfileEditFormProps {
  profile: OwnUserProfile;
  isSaving: boolean;
  includeOnlineStatus?: boolean;
  onSave: (
    payload: UpdateOwnProfileRequest,
  ) => Promise<ProfileUpdateOutcome | null>;
  onCancel: () => void;
}

const BIO_MAX_LENGTH = 500;

export function ProfileEditForm({
  profile,
  isSaving,
  includeOnlineStatus = true,
  onSave,
  onCancel,
}: ProfileEditFormProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [noChangesNotice, setNoChangesNotice] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileFormSchema),
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: toProfileFormValues(profile),
  });

  const watchedBio = useWatch({ control, name: 'bio' }) ?? '';
  const watchedShowOnlineStatus =
    useWatch({ control, name: 'showOnlineStatus' }) ?? false;

  const isBusy = isSaving || isSubmitting;
  const trimmedBioLength = watchedBio.trim().length;

  const onSubmit = async (values: ProfileFormValues): Promise<void> => {
    if (isBusy) return;

    setServerError(null);
    setSuccessNotice(null);
    setNoChangesNotice(null);

    const normalizedValues: ProfileFormValues = includeOnlineStatus
      ? values
      : { ...values, showOnlineStatus: profile.showOnlineStatus };

    const diff = buildUpdateProfileDiff(normalizedValues, profile);
    if (!diff) {
      setNoChangesNotice(
        'No changes detected. Update a field before saving, or cancel to return to your profile.',
      );
      return;
    }

    const outcome = await onSave(diff);
    if (!outcome) {
      return;
    }
    if (outcome.ok) {
      setSuccessNotice('Profile information updated successfully.');
      return;
    }

    if (outcome.bannerError) {
      setServerError(outcome.bannerError);
    }

    const entries = Object.entries(outcome.fieldErrors) as Array<
      [keyof ProfileFormValues, string | undefined]
    >;
    for (const [field, message] of entries) {
      if (message) {
        setError(field, { type: 'server', message });
      }
    }
  };

  const handleCancel = (): void => {
    if (isBusy) return;
    onCancel();
  };

  return (
    <Card>
      <div>
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight text-text-primary">
          Edit Profile
        </h1>
        <p className="mt-1 text-xs text-text-secondary">
          Update your public username, display name, personal details, and bio.
        </p>
      </div>

      <Divider className="my-5" />

      {serverError ? (
        <Alert variant="error" className="mb-5">
          {serverError}
        </Alert>
      ) : null}

      {successNotice ? (
        <Alert variant="success" className="mb-5">
          {successNotice}
        </Alert>
      ) : null}

      {noChangesNotice ? (
        <Alert variant="info" className="mb-5">
          {noChangesNotice}
        </Alert>
      ) : null}

      <form
        onSubmit={handleSubmit(onSubmit)}
        onChange={() => {
          if (noChangesNotice) {
            setNoChangesNotice(null);
          }
          if (successNotice) {
            setSuccessNotice(null);
          }
        }}
        noValidate
        className="space-y-4"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            id="profile-userName"
            label="Username"
            required
            placeholder="rahul_striker9"
            autoComplete="username"
            disabled={isBusy}
            leftAdornment={<span>@</span>}
            rightIcon={<AtSign className="h-3.5 w-3.5" aria-hidden="true" />}
            helperText="3-50 chars: lowercase letters, numbers, underscores"
            error={errors.userName?.message}
            {...register('userName')}
          />

          <FormField
            id="profile-displayName"
            label="Display Name"
            required
            placeholder="Rahul Sharma"
            autoComplete="name"
            disabled={isBusy}
            rightIcon={<User className="h-3.5 w-3.5" aria-hidden="true" />}
            helperText="2-100 characters visible on your profile"
            error={errors.displayName?.message}
            {...register('displayName')}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            id="profile-phoneNo"
            type="tel"
            label="Phone Number"
            rightLabel="Optional"
            placeholder="+91 9876543210"
            autoComplete="tel"
            disabled={isBusy}
            rightIcon={<Phone className="h-3.5 w-3.5" aria-hidden="true" />}
            helperText="Max 20 chars: digits, +, spaces, hyphens, parentheses"
            error={errors.phoneNo?.message}
            {...register('phoneNo')}
          />

          <FormField
            id="profile-dateOfBirth"
            type="date"
            label="Date of Birth"
            rightLabel="Optional"
            disabled={isBusy}
            rightIcon={<Calendar className="h-3.5 w-3.5" aria-hidden="true" />}
            helperText="Must be at least 13 years old"
            error={errors.dateOfBirth?.message}
            {...register('dateOfBirth')}
          />
        </div>

        <FormField
          id="profile-location"
          label="Location"
          rightLabel="Optional"
          placeholder="Bengaluru, India"
          disabled={isBusy}
          rightIcon={<MapPin className="h-3.5 w-3.5" aria-hidden="true" />}
          helperText="City or region (max 150 characters)"
          error={errors.location?.message}
          {...register('location')}
        />

        <div className="space-y-1.5">
          <Label
            htmlFor="profile-bio"
            rightLabel="Optional"
            showErrorStatus={Boolean(errors.bio)}
          >
            Bio
          </Label>

          <Textarea
            id="profile-bio"
            rows={4}
            placeholder="Write a short introduction about yourself, your location, or your football community role..."
            disabled={isBusy}
            hasError={Boolean(errors.bio)}
            aria-describedby={
              errors.bio
                ? 'profile-bio-error profile-bio-counter'
                : 'profile-bio-counter'
            }
            {...register('bio')}
          />

          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              {errors.bio?.message ? (
                <FormError
                  id="profile-bio-error"
                  message={errors.bio.message}
                />
              ) : (
                <p className="text-[11px] leading-snug text-text-muted">
                  Short personal bio (max {BIO_MAX_LENGTH} characters).
                </p>
              )}
            </div>

            <span
              id="profile-bio-counter"
              aria-live="polite"
              className={`shrink-0 text-[11px] font-medium tabular-nums ${
                trimmedBioLength > BIO_MAX_LENGTH
                  ? 'text-error'
                  : 'text-text-muted'
              }`}
            >
              {watchedBio.length}/{BIO_MAX_LENGTH}
            </span>
          </div>
        </div>

        {includeOnlineStatus ? (
          <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
            <CheckboxField
              id="profile-showOnlineStatus"
              checked={watchedShowOnlineStatus}
              disabled={isBusy}
              error={errors.showOnlineStatus?.message}
              label={
                <span>
                  <strong className="font-semibold text-text-primary">
                    Show online status
                  </strong>{' '}
                  — allow other TryTrial users to see when you were last
                  active.
                </span>
              }
              {...register('showOnlineStatus')}
            />
          </div>
        ) : null}

        <Divider className="my-2" />

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            size="md"
            disabled={isBusy}
            onClick={handleCancel}
          >
            Cancel
          </Button>

          <Button
            type="submit"
            variant="primary"
            size="md"
            disabled={isBusy}
            isLoading={isBusy}
            loadingText="Saving Changes..."
            leftIcon={<Save className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Save Changes
          </Button>
        </div>
      </form>
    </Card>
  );
}
