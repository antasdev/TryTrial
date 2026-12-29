import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Save } from 'lucide-react';
import { useForm } from 'react-hook-form';
import {
  mapPlayerErrorMessage,
  mapPlayerFieldErrors,
} from '../../../hooks/usePlayerProfile';
import {
  buildUpdatePlayerProfileDiff,
  editPlayerProfileFormSchema,
  toEditPlayerProfileFormValues,
} from '../../../schemas/player.schemas';
import {
  KERALA_DISTRICTS,
  type EditPlayerProfileFormValues,
  type OwnPlayerProfile,
  type UpdateOwnPlayerProfileRequest,
} from '../../../types/player.types';
import { Alert } from '../../atoms/Alert';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';
import { FormError } from '../../atoms/FormError';
import { Label } from '../../atoms/Label';
import { FormField } from '../../molecules/FormField';

export interface PlayerProfileEditFormProps {
  profile: OwnPlayerProfile;
  isSaving: boolean;
  onSave: (
    payload: UpdateOwnPlayerProfileRequest,
  ) => Promise<OwnPlayerProfile | null>;
  onCancel?: () => void;
}

const SELECT_CLASSES =
  'h-[var(--height-input)] w-full rounded-input border border-border-subtle bg-bg-input px-3.5 text-sm text-text-primary transition-colors focus:border-white/35 focus:outline-none focus:ring-2 focus:ring-[var(--ring-default)] disabled:cursor-not-allowed disabled:opacity-60';

export function PlayerProfileEditForm({
  profile,
  isSaving,
  onSave,
  onCancel,
}: PlayerProfileEditFormProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [noChangesNotice, setNoChangesNotice] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<EditPlayerProfileFormValues>({
    resolver: zodResolver(editPlayerProfileFormSchema),
    mode: 'onBlur',
    reValidateMode: 'onChange',
    values: toEditPlayerProfileFormValues(profile),
  });

  const isBusy = isSaving || isSubmitting;

  const onSubmit = async (
    values: EditPlayerProfileFormValues,
  ): Promise<void> => {
    if (isBusy) return;
    setServerError(null);
    setSuccessNotice(null);
    setNoChangesNotice(null);

    const diff = buildUpdatePlayerProfileDiff(values, profile);
    if (!diff) {
      setNoChangesNotice(
        'No changes detected. Update experience years or district before saving.',
      );
      return;
    }

    try {
      const updated = await onSave(diff);
      if (updated) {
        reset(toEditPlayerProfileFormValues(updated));
        setSuccessNotice('Football player profile updated successfully.');
      }
    } catch (error: unknown) {
      const fieldErrors = mapPlayerFieldErrors(error);
      if (fieldErrors.experienceYears) {
        setError('experienceYears', {
          type: 'server',
          message: fieldErrors.experienceYears,
        });
      }
      if (fieldErrors.district) {
        setError('district', {
          type: 'server',
          message: fieldErrors.district,
        });
      }
      setServerError(
        mapPlayerErrorMessage(
          error,
          'Unable to update your football profile right now.',
        ),
      );
    }
  };

  return (
    <Card>
      <div>
        <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
          Football Profile Details
        </h2>
        <p className="mt-1 text-xs text-text-secondary">
          Update your football experience and home Kerala district. Clear a
          field to set it to unspecified.
        </p>
      </div>

      <Divider className="my-5" />

      {serverError ? (
        <Alert variant="error" className="mb-4">
          {serverError}
        </Alert>
      ) : null}

      {successNotice ? (
        <Alert variant="success" className="mb-4">
          {successNotice}
        </Alert>
      ) : null}

      {noChangesNotice ? (
        <Alert variant="info" className="mb-4">
          {noChangesNotice}
        </Alert>
      ) : null}

      <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            id="player-edit-experience"
            label="Experience (Years)"
            type="text"
            inputMode="numeric"
            placeholder="e.g., 5"
            helperText="Leave blank to clear your experience years."
            error={errors.experienceYears?.message}
            disabled={isBusy}
            {...register('experienceYears')}
          />

          <div className="space-y-1.5">
            <Label
              htmlFor="player-edit-district"
              showErrorStatus={Boolean(errors.district)}
            >
              Kerala District
            </Label>
            <select
              id="player-edit-district"
              disabled={isBusy}
              aria-invalid={errors.district ? true : undefined}
              aria-describedby={
                errors.district ? 'player-edit-district-error' : undefined
              }
              className={SELECT_CLASSES}
              {...register('district')}
            >
              <option value="">Not specified</option>
              {KERALA_DISTRICTS.map((district) => (
                <option key={district} value={district}>
                  {district}
                </option>
              ))}
            </select>
            {errors.district?.message ? (
              <FormError
                id="player-edit-district-error"
                message={errors.district.message}
              />
            ) : null}
          </div>
        </div>

        <div className="flex flex-col-reverse gap-3 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
          {onCancel ? (
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={isBusy}
              onClick={onCancel}
            >
              Cancel
            </Button>
          ) : null}
          <Button
            type="submit"
            variant="primary"
            size="md"
            isLoading={isBusy}
            loadingText="Saving..."
            leftIcon={<Save className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Save Changes
          </Button>
        </div>
      </form>
    </Card>
  );
}
