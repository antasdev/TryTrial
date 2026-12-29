import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { Alert } from '../components/atoms/Alert';
import { type BadgeTone } from '../components/atoms/Badge';
import { Button } from '../components/atoms/Button';
import { Card } from '../components/atoms/Card';
import { Divider } from '../components/atoms/Divider';
import { AuthHeader } from '../components/molecules/AuthHeader';
import { ButtonLink } from '../components/molecules/ButtonLink';
import { Modal } from '../components/molecules/Modal';
import { BrandingSection } from '../components/organisms/branding/BrandingSection';
import { AuthenticationTemplate } from '../components/templates/AuthenticationTemplate';
import { useAccountLifecycle } from '../hooks/useAccountLifecycle';
import { ACCOUNT_STATUS } from '../types/auth.types';
import type { ErasureLifecycleStatus } from '../types/profile.types';

function formatUtcTimestamp(isoValue: string | null): string {
  if (!isoValue) return 'Unavailable';
  const parsed = new Date(isoValue);
  if (Number.isNaN(parsed.getTime())) {
    return 'Unavailable';
  }

  return `${new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(parsed)} UTC`;
}

function resolveStatusBadge(
  status: ErasureLifecycleStatus | null,
  hasToken: boolean,
): { label: string; tone: BadgeTone } {
  if (status === 'CANCELLED') {
    return { label: 'CANCELLED', tone: 'emerald' };
  }
  if (status === 'COMPLETED') {
    return { label: 'COMPLETED', tone: 'crimson' };
  }
  if (status === 'PENDING') {
    return { label: 'ERASURE PENDING', tone: 'crimson' };
  }
  return {
    label: hasToken ? 'STATUS CHECK' : 'SESSION REQUIRED',
    tone: 'neutral',
  };
}

function isGracePeriodOpen(scheduledAtIso: string | null): boolean {
  if (!scheduledAtIso) return false;
  const parsed = new Date(scheduledAtIso);
  if (Number.isNaN(parsed.getTime())) return false;
  return Date.now() < parsed.getTime();
}

export function AccountErasurePage() {
  const {
    erasureSession,
    isLoadingStatus,
    isCancellingErasure,
    refreshErasureStatus,
    cancelErasure,
    clearErasureSession,
  } = useAccountLifecycle();

  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [errorFeedback, setErrorFeedback] = useState<string | null>(null);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelModalError, setCancelModalError] = useState<string | null>(null);
  const [cancellationExpired, setCancellationExpired] = useState(false);

  const hasToken = Boolean(erasureSession?.erasureActionToken);
  const currentStatus = erasureSession?.erasureStatus ?? null;
  const isPending = currentStatus === 'PENDING';
  const graceOpen =
    isPending &&
    !cancellationExpired &&
    isGracePeriodOpen(erasureSession?.erasureScheduledAt ?? null);
  const canCancel = isPending && hasToken && graceOpen;

  const badge = resolveStatusBadge(currentStatus, hasToken);

  const handleRefreshStatus = async (): Promise<void> => {
    setErrorFeedback(null);
    setStatusFeedback(null);

    const outcome = await refreshErasureStatus();
    if (!outcome) return;

    if (outcome.ok) {
      setStatusFeedback('Latest erasure status loaded from server.');
      return;
    }

    setErrorFeedback(outcome.errorMessage);
  };

  const handleOpenCancelModal = (): void => {
    setCancelModalError(null);
    setErrorFeedback(null);
    setStatusFeedback(null);
    setCancelModalOpen(true);
  };

  const handleCloseCancelModal = (): void => {
    if (isCancellingErasure) return;
    setCancelModalOpen(false);
    setCancelModalError(null);
  };

  const handleConfirmCancel = async (): Promise<void> => {
    if (isCancellingErasure) return;
    setCancelModalError(null);

    const outcome = await cancelErasure();
    if (!outcome) return;

    if (outcome.ok) {
      setCancelModalOpen(false);
      return;
    }

    if (outcome.cancellationExpired) {
      setCancellationExpired(true);
    }

    setCancelModalError(outcome.errorMessage);
  };

  return (
    <AuthenticationTemplate branding={<BrandingSection />}>
      <Card>
        <AuthHeader
          title="ACCOUNT ERASURE STATUS"
          subtitle="Manage your pending TryTrial 30-day account erasure request."
          badgeText={badge.label}
          badgeTone={badge.tone}
        />

        {errorFeedback ? (
          <Alert variant="error" className="mt-5">
            {errorFeedback}
          </Alert>
        ) : null}

        {statusFeedback ? (
          <Alert variant="info" className="mt-5">
            {statusFeedback}
          </Alert>
        ) : null}

        {/* Cancelled state */}
        {currentStatus === 'CANCELLED' ? (
          <div className="mt-6 space-y-5">
            {erasureSession?.accountStatus === ACCOUNT_STATUS.BLOCKED ? (
              <Alert variant="error">
                <div className="space-y-1.5">
                  <p className="font-semibold">
                    Erasure cancelled — account remains administratively blocked
                  </p>
                  <p>
                    Your pending erasure request was cancelled (status:{' '}
                    <strong>{erasureSession.erasureStatus}</strong>), but your
                    account status remains{' '}
                    <strong>{erasureSession.accountStatus}</strong> due to an
                    administrative suspension. Normal sign-in access is not
                    restored.
                  </p>
                </div>
              </Alert>
            ) : erasureSession?.accountStatus === ACCOUNT_STATUS.ACTIVE ? (
              <Alert variant="success">
                <div className="space-y-1.5">
                  <p className="font-semibold">
                    Account erasure cancelled and access restored
                  </p>
                  <p>
                    Erasure status:{' '}
                    <strong>{erasureSession.erasureStatus}</strong> • Account
                    status: <strong>{erasureSession.accountStatus}</strong>.
                    You can now sign in with your TryTrial credentials.
                  </p>
                </div>
              </Alert>
            ) : (
              <Alert variant="info">
                Erasure status:{' '}
                <strong>{erasureSession?.erasureStatus ?? 'CANCELLED'}</strong>{' '}
                • Account status:{' '}
                <strong>
                  {erasureSession?.accountStatus ?? ACCOUNT_STATUS.INACTIVE}
                </strong>
                . Normal access is restored only when account verification and
                standing rules permit.
              </Alert>
            )}

            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
                <dt className="text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
                  Erasure Status
                </dt>
                <dd className="mt-1 text-sm font-semibold text-text-primary">
                  {erasureSession?.erasureStatus}
                </dd>
              </div>
              <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
                <dt className="text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
                  Cancelled At
                </dt>
                <dd className="mt-1 text-sm text-text-primary">
                  {formatUtcTimestamp(erasureSession?.erasureCancelledAt ?? null)}
                </dd>
              </div>
            </dl>

            <Divider />

            {erasureSession?.accountStatus === ACCOUNT_STATUS.ACTIVE ? (
              <ButtonLink
                to="/login"
                state={{ erasureCancelled: true }}
                onClick={() => clearErasureSession()}
                rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
              >
                CONTINUE TO SIGN IN
              </ButtonLink>
            ) : (
              <ButtonLink
                to="/login"
                variant="secondary"
                onClick={() => clearErasureSession()}
                leftIcon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
              >
                BACK TO SIGN IN
              </ButtonLink>
            )}
          </div>
        ) : !erasureSession || !hasToken ? (
          /* Missing or invalidated scoped token recovery state */
          <div className="mt-6 space-y-5">
            {erasureSession?.erasureRequestedAt ||
            erasureSession?.erasureScheduledAt ? (
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
                  <dt className="text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
                    Requested At
                  </dt>
                  <dd className="mt-1 text-sm text-text-primary">
                    {formatUtcTimestamp(erasureSession.erasureRequestedAt)}
                  </dd>
                </div>
                <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
                  <dt className="text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
                    Scheduled Erasure Date
                  </dt>
                  <dd className="mt-1 text-sm text-text-primary">
                    {formatUtcTimestamp(erasureSession.erasureScheduledAt)}
                  </dd>
                </div>
              </dl>
            ) : null}

            <Alert variant="warning">
              <div className="space-y-1.5">
                <p className="font-semibold">
                  Erasure verification session required
                </p>
                <p>
                  {cancellationExpired
                    ? 'Cancellation is no longer available because the 30-day grace period has ended or this request is no longer cancellable.'
                    : 'Your short-lived erasure status session is unavailable, expired, or no longer valid. For security, status tokens stay in memory only. Sign in with your TryTrial email and password to retrieve a fresh status session during the 30-day grace period.'}
                </p>
              </div>
            </Alert>

            <ButtonLink
              to="/login"
              onClick={() => clearErasureSession()}
              rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            >
              SIGN IN TO CHECK ERASURE STATUS
            </ButtonLink>
          </div>
        ) : (
          /* Active in-memory erasure session (PENDING or COMPLETED) */
          <div className="mt-6 space-y-5">
            {currentStatus === 'COMPLETED' || cancellationExpired ? (
              <Alert variant="error">
                Account erasure is no longer cancellable because the 30-day
                grace period has expired or erasure has completed.
              </Alert>
            ) : (
              <Alert variant="warning">
                <div className="space-y-1">
                  <p className="font-semibold">
                    Account inactive during 30-day erasure grace period
                  </p>
                  <p>
                    Normal login and protected API access remain revoked while
                    erasure is pending. You can cancel before the scheduled
                    erasure date below.
                  </p>
                </div>
              </Alert>
            )}

            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
                <dt className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
                  <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                  <span>Erasure Status</span>
                </dt>
                <dd className="mt-1 text-sm font-semibold text-text-primary">
                  {erasureSession.erasureStatus ?? 'PENDING'}
                </dd>
              </div>

              <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
                <dt className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  <span>Cancellation Eligibility</span>
                </dt>
                <dd className="mt-1 text-sm text-text-primary">
                  {canCancel
                    ? 'Eligible during grace period'
                    : 'Not cancellable'}
                </dd>
              </div>

              <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
                <dt className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  <span>Requested At</span>
                </dt>
                <dd className="mt-1 text-sm text-text-primary">
                  {formatUtcTimestamp(erasureSession.erasureRequestedAt)}
                </dd>
              </div>

              <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
                <dt className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
                  <Calendar className="h-3 w-3" aria-hidden="true" />
                  <span>Scheduled Erasure Date</span>
                </dt>
                <dd className="mt-1 text-sm text-text-primary">
                  {formatUtcTimestamp(erasureSession.erasureScheduledAt)}
                </dd>
              </div>
            </dl>

            <Divider />

            <div className="flex flex-col gap-3 sm:flex-row">
              <Button
                type="button"
                variant="secondary"
                size="md"
                className="flex-1"
                disabled={isCancellingErasure}
                isLoading={isLoadingStatus}
                loadingText="Refreshing..."
                leftIcon={
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                }
                onClick={() => void handleRefreshStatus()}
              >
                Refresh Status
              </Button>

              {canCancel ? (
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  className="flex-1"
                  disabled={isLoadingStatus || isCancellingErasure}
                  onClick={handleOpenCancelModal}
                >
                  Cancel Erasure Request
                </Button>
              ) : null}
            </div>

            <div className="text-center">
              <ButtonLink
                to="/login"
                variant="ghost"
                size="sm"
                fullWidth={false}
                onClick={() => clearErasureSession()}
                leftIcon={<ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Back to Sign In
              </ButtonLink>
            </div>
          </div>
        )}
      </Card>

      {/* Cancel Pending Erasure Modal */}
      <Modal
        isOpen={cancelModalOpen}
        title="Cancel Account Erasure?"
        onClose={handleCloseCancelModal}
        footer={
          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isCancellingErasure}
              onClick={handleCloseCancelModal}
            >
              Keep Scheduled Erasure
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              isLoading={isCancellingErasure}
              loadingText="Cancelling Erasure..."
              onClick={() => void handleConfirmCancel()}
            >
              Confirm Cancellation
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {cancelModalError ? (
            <Alert variant="error">{cancelModalError}</Alert>
          ) : null}

          <div className="flex items-start gap-2.5 rounded-input border border-border-subtle bg-bg-input p-3 text-xs text-text-secondary">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-400"
              aria-hidden="true"
            />
            <p>
              Cancelling stops your scheduled deletion on{' '}
              <strong className="text-text-primary">
                {formatUtcTimestamp(erasureSession?.erasureScheduledAt ?? null)}
              </strong>
              . Normal account access is restored only if your email is verified
              and your account is not administratively suspended.
            </p>
          </div>
        </div>
      </Modal>
    </AuthenticationTemplate>
  );
}
