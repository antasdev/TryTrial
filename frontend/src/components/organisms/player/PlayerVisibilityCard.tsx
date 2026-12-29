import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { mapPlayerErrorMessage } from '../../../hooks/usePlayerProfile';
import type {
  PlayerVisibilityResult,
  UpdatePlayerVisibilityRequest,
} from '../../../types/player.types';
import { Alert } from '../../atoms/Alert';
import { Badge } from '../../atoms/Badge';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';

export interface PlayerVisibilityCardProps {
  isDiscoverable: boolean;
  isUpdating: boolean;
  onUpdateVisibility: (
    payload: UpdatePlayerVisibilityRequest,
  ) => Promise<PlayerVisibilityResult | null>;
}

export function PlayerVisibilityCard({
  isDiscoverable,
  isUpdating,
  onUpdateVisibility,
}: PlayerVisibilityCardProps) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleToggle = async (): Promise<void> => {
    if (isUpdating) return;
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const nextValue = !isDiscoverable;
      const result = await onUpdateVisibility({ isDiscoverable: nextValue });
      if (result) {
        setSuccessMessage(
          result.isDiscoverable
            ? 'Your football profile is now discoverable in Player Discovery.'
            : 'Your football profile is now hidden from Player Discovery.',
        );
      }
    } catch (error: unknown) {
      setErrorMessage(
        mapPlayerErrorMessage(
          error,
          'Unable to update player discovery visibility right now.',
        ),
      );
    }
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
            Player Discovery Visibility
          </h2>
          <p className="mt-1 text-xs text-text-secondary">
            Control whether other users can find your football profile in Player
            Discovery.
          </p>
        </div>
        <Badge tone={isDiscoverable ? 'emerald' : 'neutral'} showDot>
          {isDiscoverable ? 'Discoverable' : 'Hidden'}
        </Badge>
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

      <div className="flex flex-col gap-4 rounded-input border border-border-subtle bg-bg-input p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-input border border-border-subtle bg-bg-card text-accent-bright">
            {isDiscoverable ? (
              <Eye className="h-4 w-4" aria-hidden="true" />
            ) : (
              <EyeOff className="h-4 w-4 text-text-muted" aria-hidden="true" />
            )}
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-text-primary">
              {isDiscoverable
                ? 'Listed in Player Discovery'
                : 'Hidden from Player Discovery'}
            </p>
            <p className="text-xs leading-relaxed text-text-secondary">
              {isDiscoverable
                ? 'Authenticated players can find your football profile via search and filters. Your general online status remains independent.'
                : 'Your football profile is excluded from player search results and public player profile lookups. Your general user profile remains unchanged.'}
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant={isDiscoverable ? 'secondary' : 'primary'}
          size="md"
          isLoading={isUpdating}
          loadingText="Updating..."
          aria-pressed={isDiscoverable}
          onClick={() => void handleToggle()}
          className="shrink-0"
        >
          {isDiscoverable ? 'Hide Profile' : 'Enable Discovery'}
        </Button>
      </div>
    </Card>
  );
}
