import { useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import type { ProfileUpdateOutcome } from '../../../hooks/useOwnProfile';
import { Alert } from '../../atoms/Alert';
import { Badge } from '../../atoms/Badge';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';

export interface PrivacySettingsCardProps {
  showOnlineStatus: boolean;
  isUpdating: boolean;
  onToggleOnlineStatus: (
    nextValue: boolean,
  ) => Promise<ProfileUpdateOutcome | null>;
}

export function PrivacySettingsCard({
  showOnlineStatus,
  isUpdating,
  onToggleOnlineStatus,
}: PrivacySettingsCardProps) {
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSuccess, setStatusSuccess] = useState<string | null>(null);

  const handleToggle = async (): Promise<void> => {
    if (isUpdating) return;
    setStatusError(null);
    setStatusSuccess(null);

    const outcome = await onToggleOnlineStatus(!showOnlineStatus);
    if (!outcome) return;

    if (outcome.ok) {
      setStatusSuccess(
        outcome.profile.showOnlineStatus
          ? 'Online status is now visible to other TryTrial users.'
          : 'Online status is now hidden.',
      );
      return;
    }

    setStatusError(
      outcome.fieldErrors.showOnlineStatus ??
        outcome.bannerError ??
        'Unable to update your online status preference right now.',
    );
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
            Privacy &amp; Visibility
          </h2>
          <p className="mt-1 text-xs text-text-secondary">
            Control your online presence across TryTrial.
          </p>
        </div>
        <Badge tone={showOnlineStatus ? 'emerald' : 'neutral'} showDot>
          {showOnlineStatus ? 'Visible' : 'Hidden'}
        </Badge>
      </div>

      <Divider className="my-5" />

      {statusError ? (
        <Alert variant="error" className="mb-4">
          {statusError}
        </Alert>
      ) : null}

      {statusSuccess ? (
        <Alert variant="success" className="mb-4">
          {statusSuccess}
        </Alert>
      ) : null}

      <div className="space-y-4">
        <div className="flex flex-col gap-4 rounded-input border border-border-subtle bg-bg-input p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              {showOnlineStatus ? (
                <Eye
                  className="h-4 w-4 shrink-0 text-accent-bright"
                  aria-hidden="true"
                />
              ) : (
                <EyeOff
                  className="h-4 w-4 shrink-0 text-text-muted"
                  aria-hidden="true"
                />
              )}
              <span
                id="online-status-label"
                className="text-sm font-semibold text-text-primary"
              >
                Show online status
              </span>
            </div>
            <p
              id="online-status-description"
              className="text-xs leading-relaxed text-text-secondary"
            >
              Allow other TryTrial users to see whether you are currently active
              and your last-seen timestamp.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={showOnlineStatus}
            aria-labelledby="online-status-label"
            aria-describedby="online-status-description"
            disabled={isUpdating}
            onClick={() => void handleToggle()}
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-[var(--duration-fast)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60 disabled:cursor-not-allowed disabled:opacity-55 ${
              showOnlineStatus
                ? 'border-accent-bright bg-accent-bright'
                : 'border-border-strong bg-bg-card'
            }`}
          >
            <span className="sr-only">
              {isUpdating
                ? 'Updating online status'
                : showOnlineStatus
                  ? 'Disable online status visibility'
                  : 'Enable online status visibility'}
            </span>
            <span
              aria-hidden="true"
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform duration-[var(--duration-fast)] ${
                showOnlineStatus ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="flex items-start gap-3 rounded-input border border-border-subtle bg-bg-card/60 p-3.5 text-xs text-text-muted">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            Optional football player discovery visibility and additional privacy
            controls are separate from your general user profile and are not
            currently enabled.
          </p>
        </div>
      </div>
    </Card>
  );
}
