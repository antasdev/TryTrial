import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Check, MapPin, Shield, Sparkles, Star } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import {
  mapPlayerErrorMessage,
  mapPlayerFieldErrors,
} from '../../../hooks/usePlayerProfile';
import {
  buildCreatePlayerProfilePayload,
  createPlayerProfileFormSchema,
} from '../../../schemas/player.schemas';
import {
  KERALA_DISTRICTS,
  type CreatePlayerProfileFormValues,
  type CreatePlayerProfileRequest,
  type OwnPlayerProfile,
  type PositionCatalogItem,
  type SkillCatalogItem,
} from '../../../types/player.types';
import { Alert } from '../../atoms/Alert';
import { Badge } from '../../atoms/Badge';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';
import { FormError } from '../../atoms/FormError';
import { Label } from '../../atoms/Label';
import { Loader } from '../../atoms/Loader';
import { CheckboxField } from '../../molecules/CheckboxField';
import { FormField } from '../../molecules/FormField';

export interface PlayerProfileCreateFormProps {
  positionsCatalog: PositionCatalogItem[];
  skillsCatalog: SkillCatalogItem[];
  isLoadingCatalogs: boolean;
  catalogError?: string | null;
  onRetryCatalogs?: () => void;
  isSubmittingRequest: boolean;
  onCreate: (
    payload: CreatePlayerProfileRequest,
  ) => Promise<OwnPlayerProfile | null>;
  onSuccess?: (profile: OwnPlayerProfile) => void;
  onCancel?: () => void;
}

const SELECT_CLASSES =
  'h-[var(--height-input)] w-full rounded-input border border-border-subtle bg-bg-input px-3.5 text-sm text-text-primary transition-colors focus:border-white/35 focus:outline-none focus:ring-2 focus:ring-[var(--ring-default)] disabled:cursor-not-allowed disabled:opacity-60';

export function PlayerProfileCreateForm({
  positionsCatalog,
  skillsCatalog,
  isLoadingCatalogs,
  catalogError,
  onRetryCatalogs,
  isSubmittingRequest,
  onCreate,
  onSuccess,
  onCancel,
}: PlayerProfileCreateFormProps) {
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<CreatePlayerProfileFormValues>({
    resolver: zodResolver(createPlayerProfileFormSchema),
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      experienceYears: '',
      district: '',
      isDiscoverable: true,
      selectedPositionIds: [],
      primaryPositionId: '',
      selectedSkillIds: [],
    },
  });

  const selectedPositionIds =
    useWatch({ control, name: 'selectedPositionIds' }) ?? [];
  const primaryPositionId =
    useWatch({ control, name: 'primaryPositionId' }) ?? '';
  const selectedSkillIds =
    useWatch({ control, name: 'selectedSkillIds' }) ?? [];
  const isDiscoverable = useWatch({ control, name: 'isDiscoverable' }) ?? true;

  const isBusy = isSubmittingRequest || isSubmitting;

  const togglePosition = (positionId: string): void => {
    if (isBusy) return;
    const exists = selectedPositionIds.includes(positionId);
    const nextIds = exists
      ? selectedPositionIds.filter((id) => id !== positionId)
      : [...selectedPositionIds, positionId];

    setValue('selectedPositionIds', nextIds, { shouldValidate: true });

    if (exists && primaryPositionId === positionId) {
      setValue('primaryPositionId', '', { shouldValidate: true });
    }
  };

  const handleSelectPrimary = (positionId: string): void => {
    if (isBusy) return;
    if (!selectedPositionIds.includes(positionId)) {
      setValue(
        'selectedPositionIds',
        [...selectedPositionIds, positionId],
        { shouldValidate: true },
      );
    }
    setValue(
      'primaryPositionId',
      primaryPositionId === positionId ? '' : positionId,
      { shouldValidate: true },
    );
  };

  const toggleSkill = (skillId: string): void => {
    if (isBusy) return;
    const exists = selectedSkillIds.includes(skillId);
    const nextIds = exists
      ? selectedSkillIds.filter((id) => id !== skillId)
      : [...selectedSkillIds, skillId];

    setValue('selectedSkillIds', nextIds, { shouldValidate: true });
  };

  const onSubmit = async (
    values: CreatePlayerProfileFormValues,
  ): Promise<void> => {
    if (isBusy) return;
    setServerError(null);

    try {
      const payload = buildCreatePlayerProfilePayload(values);
      const created = await onCreate(payload);
      if (created) {
        onSuccess?.(created);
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
      if (fieldErrors.positions) {
        setError('selectedPositionIds', {
          type: 'server',
          message: fieldErrors.positions,
        });
      }
      if (fieldErrors.skillIds) {
        setError('selectedSkillIds', {
          type: 'server',
          message: fieldErrors.skillIds,
        });
      }
      setServerError(
        mapPlayerErrorMessage(
          error,
          'Unable to create your football player profile right now.',
        ),
      );
    }
  };

  return (
    <Card>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge tone="crimson" showDot>
            Optional Football Identity
          </Badge>
          <span className="text-[11px] font-semibold tracking-[0.08em] uppercase text-text-muted">
            All fields optional
          </span>
        </div>

        <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight text-text-primary sm:text-3xl">
          Create Football Player Profile
        </h1>

        <p className="text-sm leading-relaxed text-text-secondary">
          Your Football Player Profile showcases your district, experience,
          playing positions, and skills so clubs and scouts across Kerala can
          discover you. It stays completely separate from your general account
          profile and does not change your platform role.
        </p>
      </div>

      <Divider className="my-5" />

      {serverError ? (
        <Alert variant="error" className="mb-5">
          {serverError}
        </Alert>
      ) : null}

      <form
        noValidate
        onSubmit={handleSubmit(onSubmit)}
        className="space-y-6"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            id="player-create-experience"
            label="Experience (Years)"
            type="text"
            inputMode="numeric"
            placeholder="e.g., 4"
            helperText="Whole non-negative years of competitive or amateur football."
            error={errors.experienceYears?.message}
            disabled={isBusy}
            {...register('experienceYears')}
          />

          <div className="space-y-1.5">
            <Label
              htmlFor="player-create-district"
              showErrorStatus={Boolean(errors.district)}
            >
              Kerala District
            </Label>
            <div className="relative">
              <select
                id="player-create-district"
                disabled={isBusy}
                aria-invalid={errors.district ? true : undefined}
                aria-describedby={
                  errors.district ? 'player-create-district-error' : undefined
                }
                className={SELECT_CLASSES}
                {...register('district')}
              >
                <option value="">Select a district (optional)</option>
                {KERALA_DISTRICTS.map((district) => (
                  <option key={district} value={district}>
                    {district}
                  </option>
                ))}
              </select>
            </div>
            {errors.district?.message ? (
              <FormError
                id="player-create-district-error"
                message={errors.district.message}
              />
            ) : (
              <p className="flex items-center gap-1 text-[11px] text-text-muted">
                <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>Approved 14 Kerala football districts</span>
              </p>
            )}
          </div>
        </div>

        {/* Playing Positions Selection */}
        <div className="space-y-3 rounded-input border border-border-subtle bg-bg-secondary/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 font-display text-lg font-extrabold uppercase tracking-wide text-text-primary">
                <Shield
                  className="h-4 w-4 text-accent-bright"
                  aria-hidden="true"
                />
                <span>Playing Positions</span>
              </h2>
              <p className="text-xs text-text-secondary">
                Select one or more positions, then optionally mark one as your
                primary position.
              </p>
            </div>
            <Badge tone="neutral">
              {selectedPositionIds.length} selected
            </Badge>
          </div>

          {isLoadingCatalogs ? (
            <Loader
              size="sm"
              label="Loading positions catalog..."
              className="py-2 text-xs [&_svg]:text-accent-bright"
            />
          ) : catalogError ? (
            <Alert variant="warning">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{catalogError}</span>
                {onRetryCatalogs ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={onRetryCatalogs}
                  >
                    Retry
                  </Button>
                ) : null}
              </div>
            </Alert>
          ) : positionsCatalog.length === 0 ? (
            <p className="text-xs text-text-muted">
              No playing positions are available in the catalog right now.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {positionsCatalog.map((position) => {
                const isSelected = selectedPositionIds.includes(position.id);
                const isPrimary = primaryPositionId === position.id;

                return (
                  <div
                    key={position.id}
                    className={`flex items-center justify-between gap-2 rounded-input border p-2.5 transition-colors ${
                      isPrimary
                        ? 'border-border-accent bg-bg-accent-subtle/60'
                        : isSelected
                          ? 'border-white/25 bg-bg-input'
                          : 'border-border-subtle bg-bg-input/60'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-pressed={isSelected}
                      onClick={() => togglePosition(position.id)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60 disabled:cursor-not-allowed"
                    >
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          isSelected
                            ? 'border-accent bg-accent text-white'
                            : 'border-border-strong bg-bg-primary'
                        }`}
                      >
                        {isSelected ? (
                          <Check className="h-3 w-3" aria-hidden="true" />
                        ) : null}
                      </span>
                      <span className="truncate text-xs font-semibold text-text-primary">
                        {position.name} ({position.code})
                      </span>
                    </button>

                    {isSelected ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-pressed={isPrimary}
                        onClick={() => handleSelectPrimary(position.id)}
                        className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-bold tracking-[0.08em] uppercase transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60 ${
                          isPrimary
                            ? 'border-accent bg-accent text-white'
                            : 'border-border-subtle bg-bg-primary text-text-secondary hover:border-white/25 hover:text-text-primary'
                        }`}
                      >
                        <Star
                          className={`h-2.5 w-2.5 ${isPrimary ? 'fill-current' : ''}`}
                          aria-hidden="true"
                        />
                        <span>{isPrimary ? 'Primary' : 'Make Primary'}</span>
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}

          {errors.selectedPositionIds?.message ? (
            <FormError message={errors.selectedPositionIds.message} />
          ) : null}
          {errors.primaryPositionId?.message ? (
            <FormError message={errors.primaryPositionId.message} />
          ) : null}
        </div>

        {/* Football Skills Selection */}
        <div className="space-y-3 rounded-input border border-border-subtle bg-bg-secondary/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 font-display text-lg font-extrabold uppercase tracking-wide text-text-primary">
                <Sparkles
                  className="h-4 w-4 text-accent-bright"
                  aria-hidden="true"
                />
                <span>Football Skills</span>
              </h2>
              <p className="text-xs text-text-secondary">
                Choose the technical, tactical, or physical skills that match
                your game.
              </p>
            </div>
            <Badge tone="neutral">{selectedSkillIds.length} selected</Badge>
          </div>

          {isLoadingCatalogs ? (
            <Loader
              size="sm"
              label="Loading skills catalog..."
              className="py-2 text-xs [&_svg]:text-accent-bright"
            />
          ) : catalogError ? null : skillsCatalog.length === 0 ? (
            <p className="text-xs text-text-muted">
              No football skills are available in the catalog right now.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {skillsCatalog.map((skill) => {
                const isSelected = selectedSkillIds.includes(skill.id);
                return (
                  <button
                    key={skill.id}
                    type="button"
                    disabled={isBusy}
                    aria-pressed={isSelected}
                    onClick={() => toggleSkill(skill.id)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60 disabled:cursor-not-allowed ${
                      isSelected
                        ? 'border-accent bg-bg-accent-subtle text-text-primary'
                        : 'border-border-subtle bg-bg-input text-text-secondary hover:border-white/25 hover:text-text-primary'
                    }`}
                  >
                    {isSelected ? (
                      <Check
                        className="h-3 w-3 text-accent-bright"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span>{skill.name}</span>
                  </button>
                );
              })}
            </div>
          )}

          {errors.selectedSkillIds?.message ? (
            <FormError message={errors.selectedSkillIds.message} />
          ) : null}
        </div>

        {/* Discovery Visibility */}
        <div className="rounded-input border border-border-subtle bg-bg-input p-4">
          <CheckboxField
            id="player-create-discoverable"
            label="Make my football profile discoverable in Player Discovery"
            checked={isDiscoverable}
            disabled={isBusy}
            {...register('isDiscoverable')}
          />
          <p className="mt-1.5 pl-6 text-xs text-text-secondary">
            Controls only whether other players see your football profile in
            discovery and public player lookups. Your general online status stays
            managed separately.
          </p>
        </div>

        <div className="flex flex-col-reverse gap-3 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
          {onCancel ? (
            <Button
              type="button"
              variant="secondary"
              size="lg"
              disabled={isBusy}
              onClick={onCancel}
            >
              Cancel
            </Button>
          ) : null}
          <Button
            type="submit"
            variant="primary"
            size="lg"
            isLoading={isBusy}
            loadingText="CREATING PROFILE..."
          >
            Create Football Profile
          </Button>
        </div>
      </form>
    </Card>
  );
}
