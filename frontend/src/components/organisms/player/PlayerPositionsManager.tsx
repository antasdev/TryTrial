import { useState, type FormEvent } from 'react';
import { Plus, RefreshCw, Shield, Star, Trash2 } from 'lucide-react';
import { mapPlayerErrorMessage } from '../../../hooks/usePlayerProfile';
import type {
  AddPlayerPositionRequest,
  PlayerPosition,
  PositionCatalogItem,
} from '../../../types/player.types';
import { Alert } from '../../atoms/Alert';
import { Badge } from '../../atoms/Badge';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';
import { Label } from '../../atoms/Label';
import { Loader } from '../../atoms/Loader';
import { CheckboxField } from '../../molecules/CheckboxField';

export interface PlayerPositionsManagerProps {
  positions: PlayerPosition[];
  catalog: PositionCatalogItem[];
  isLoadingCatalog: boolean;
  catalogError?: string | null;
  onRetryCatalog?: () => void;
  isAdding: boolean;
  isRemoving: boolean;
  onAddPosition: (
    payload: AddPlayerPositionRequest,
  ) => Promise<PlayerPosition[]>;
  onRemovePosition: (positionId: string) => Promise<PlayerPosition[]>;
}

const SELECT_CLASSES =
  'h-[var(--height-input)] w-full rounded-input border border-border-subtle bg-bg-input px-3.5 text-sm text-text-primary transition-colors focus:border-white/35 focus:outline-none focus:ring-2 focus:ring-[var(--ring-default)] disabled:cursor-not-allowed disabled:opacity-60';

export function PlayerPositionsManager({
  positions,
  catalog,
  isLoadingCatalog,
  catalogError,
  onRetryCatalog,
  isAdding,
  isRemoving,
  onAddPosition,
  onRemovePosition,
}: PlayerPositionsManagerProps) {
  const [selectedPositionId, setSelectedPositionId] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);
  const [removingPositionId, setRemovingPositionId] = useState<string | null>(
    null,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const assignedIds = new Set(positions.map((pos) => pos.positionId));
  const availablePositions = catalog.filter(
    (item) => !assignedIds.has(item.id),
  );
  const currentPrimary = positions.find((pos) => pos.isPrimary) ?? null;

  const effectiveSelectedId = availablePositions.some(
    (item) => item.id === selectedPositionId,
  )
    ? selectedPositionId
    : (availablePositions[0]?.id ?? '');

  const orderedAssigned = [...positions].sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) {
      return a.isPrimary ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });

  const handleAdd = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (isAdding || isRemoving || !effectiveSelectedId) return;
    if (assignedIds.has(effectiveSelectedId)) {
      setErrorMessage('This playing position is already assigned.');
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      await onAddPosition({
        positionId: effectiveSelectedId,
        isPrimary,
      });
      setSelectedPositionId('');
      setIsPrimary(false);
      setSuccessMessage('Playing position added successfully.');
    } catch (error: unknown) {
      setErrorMessage(
        mapPlayerErrorMessage(
          error,
          'Unable to add playing position right now.',
        ),
      );
    }
  };

  const handleRemove = async (positionId: string): Promise<void> => {
    if (isRemoving || isAdding) return;
    setErrorMessage(null);
    setSuccessMessage(null);
    setRemovingPositionId(positionId);

    try {
      await onRemovePosition(positionId);
      setSuccessMessage('Playing position removed.');
    } catch (error: unknown) {
      setErrorMessage(
        mapPlayerErrorMessage(
          error,
          'Unable to remove playing position right now.',
        ),
      );
    } finally {
      setRemovingPositionId(null);
    }
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
            <Shield
              className="h-5 w-5 text-accent-bright"
              aria-hidden="true"
            />
            <span>Playing Positions</span>
          </h2>
          <p className="mt-1 text-xs text-text-secondary">
            Manage your football playing positions. You can hold multiple
            positions with up to one primary position.
          </p>
        </div>
        <Badge tone="neutral">{positions.length} assigned</Badge>
      </div>

      <Divider className="my-5" />

      {errorMessage ? (
        <Alert variant="error" className="mb-4">
          {errorMessage}
        </Alert>
      ) : null}

      {successMessage ? (
        <Alert variant="success" className="mb-4">
          {successMessage}
        </Alert>
      ) : null}

      {/* Assigned Positions */}
      <div className="space-y-3">
        <h3 className="text-[11px] font-semibold tracking-[0.08em] uppercase text-text-muted">
          Your Positions
        </h3>

        {orderedAssigned.length === 0 ? (
          <p className="rounded-input border border-border-subtle bg-bg-input p-3.5 text-xs text-text-muted">
            No playing positions added yet. Choose a position below to get
            started.
          </p>
        ) : (
          <ul className="space-y-2">
            {orderedAssigned.map((position) => {
              const isItemRemoving =
                isRemoving && removingPositionId === position.positionId;

              return (
                <li
                  key={position.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-input border p-3 ${
                    position.isPrimary
                      ? 'border-border-accent bg-bg-accent-subtle/40'
                      : 'border-border-subtle bg-bg-input'
                  }`}
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-text-primary">
                      {position.name}
                    </span>
                    <Badge tone={position.isPrimary ? 'crimson' : 'neutral'}>
                      {position.code}
                    </Badge>
                    {position.isPrimary ? (
                      <Badge
                        tone="crimson"
                        icon={
                          <Star
                            className="h-3 w-3 fill-current"
                            aria-hidden="true"
                          />
                        }
                      >
                        Primary Position
                      </Badge>
                    ) : null}
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    isLoading={isItemRemoving}
                    loadingText="Removing..."
                    disabled={isAdding || (isRemoving && !isItemRemoving)}
                    leftIcon={
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    }
                    aria-label={`Remove ${position.name} position`}
                    onClick={() => void handleRemove(position.positionId)}
                  >
                    Remove
                  </Button>
                </li>
              );
            })}
          </ul>
        )}

        {positions.some((pos) => !pos.isPrimary) ? (
          <p className="text-[11px] leading-relaxed text-text-muted">
            To promote an already-assigned secondary position to primary, remove
            it first and add it back with &ldquo;Set as primary playing
            position&rdquo; selected.
          </p>
        ) : null}
      </div>

      <Divider className="my-5" />

      {/* Add Position Form */}
      <div className="space-y-3">
        <h3 className="text-[11px] font-semibold tracking-[0.08em] uppercase text-text-muted">
          Add Playing Position
        </h3>

        {isLoadingCatalog ? (
          <Loader
            size="sm"
            label="Loading positions catalog..."
            className="py-2 text-xs [&_svg]:text-accent-bright"
          />
        ) : catalogError ? (
          <Alert variant="error">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{catalogError}</span>
              {onRetryCatalog ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  leftIcon={
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  }
                  onClick={onRetryCatalog}
                >
                  Retry
                </Button>
              ) : null}
            </div>
          </Alert>
        ) : catalog.length === 0 ? (
          <p className="text-xs text-text-muted">
            Position catalog is currently empty. Check back later.
          </p>
        ) : availablePositions.length === 0 ? (
          <p className="text-xs text-text-secondary">
            You have added every available playing position from the catalog.
          </p>
        ) : (
          <form onSubmit={handleAdd} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="player-add-position-select">
                Select Position
              </Label>
              <select
                id="player-add-position-select"
                value={effectiveSelectedId}
                disabled={isAdding || isRemoving}
                onChange={(event) => setSelectedPositionId(event.target.value)}
                className={SELECT_CLASSES}
              >
                {availablePositions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} ({item.code})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <CheckboxField
                id="player-add-position-primary"
                label="Set as primary playing position"
                checked={isPrimary}
                disabled={isAdding || isRemoving}
                onChange={(event) => setIsPrimary(event.target.checked)}
              />
              {isPrimary && currentPrimary ? (
                <p className="pl-6 text-[11px] text-amber-300">
                  Adding this position as primary will replace{' '}
                  <strong>
                    {currentPrimary.name} ({currentPrimary.code})
                  </strong>{' '}
                  as your primary position.
                </p>
              ) : null}
            </div>

            <Button
              type="submit"
              variant="primary"
              size="md"
              isLoading={isAdding}
              loadingText="Adding position..."
              disabled={isRemoving || !effectiveSelectedId}
              leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Add Position
            </Button>
          </form>
        )}
      </div>
    </Card>
  );
}
