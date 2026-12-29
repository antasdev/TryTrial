import { useState } from 'react';
import { AlertTriangle, LogOut, ShieldAlert, Trash2 } from 'lucide-react';
import { useAccountLifecycle } from '../../../hooks/useAccountLifecycle';
import { Alert } from '../../atoms/Alert';
import { Badge } from '../../atoms/Badge';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';
import { CheckboxField } from '../../molecules/CheckboxField';
import { Modal } from '../../molecules/Modal';

export function AccountControlCard() {
  const { isDeactivating, isRequestingErasure, deactivateAccount, requestErasure } =
    useAccountLifecycle();

  const [deactivateModalOpen, setDeactivateModalOpen] = useState(false);
  const [deactivateError, setDeactivateError] = useState<string | null>(null);

  const [erasureModalOpen, setErasureModalOpen] = useState(false);
  const [erasureConfirmed, setErasureConfirmed] = useState(false);
  const [erasureError, setErasureError] = useState<string | null>(null);

  const handleOpenDeactivate = (): void => {
    setDeactivateError(null);
    setDeactivateModalOpen(true);
  };

  const handleCloseDeactivate = (): void => {
    if (isDeactivating) return;
    setDeactivateModalOpen(false);
    setDeactivateError(null);
  };

  const handleConfirmDeactivate = async (): Promise<void> => {
    if (isDeactivating) return;
    setDeactivateError(null);

    const outcome = await deactivateAccount();
    if (outcome && !outcome.ok) {
      setDeactivateError(outcome.errorMessage);
    }
  };

  const handleOpenErasure = (): void => {
    setErasureError(null);
    setErasureConfirmed(false);
    setErasureModalOpen(true);
  };

  const handleCloseErasure = (): void => {
    if (isRequestingErasure) return;
    setErasureModalOpen(false);
    setErasureConfirmed(false);
    setErasureError(null);
  };

  const handleConfirmErasure = async (): Promise<void> => {
    if (isRequestingErasure || !erasureConfirmed) return;
    setErasureError(null);

    const outcome = await requestErasure();
    if (outcome && !outcome.ok) {
      setErasureError(outcome.errorMessage);
    }
  };

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <ShieldAlert
                className="h-4 w-4 text-accent-bright"
                aria-hidden="true"
              />
              <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
                Account Control
              </h2>
            </div>
            <p className="mt-1 text-xs text-text-secondary">
              Deactivate your TryTrial account temporarily or schedule permanent
              account erasure under the 30-day grace period.
            </p>
          </div>
          <Badge tone="crimson">Sensitive</Badge>
        </div>

        <Divider className="my-5" />

        <div className="space-y-5">
          {/* Deactivate Own Account */}
          <div className="rounded-input border border-border-subtle bg-bg-input p-4 sm:p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-2">
                <div className="flex items-center gap-2">
                  <LogOut
                    className="h-4 w-4 shrink-0 text-amber-400"
                    aria-hidden="true"
                  />
                  <h3 className="text-sm font-bold uppercase tracking-wide text-text-primary">
                    Deactivate Account
                  </h3>
                </div>
                <p className="text-xs leading-relaxed text-text-secondary">
                  Sets your account status to{' '}
                  <strong className="font-semibold text-text-primary">
                    INACTIVE
                  </strong>{' '}
                  and signs you out immediately. Normal login and protected
                  access are blocked while inactive. Historical club memberships
                  and manager application records are preserved.
                </p>
                <p className="text-[11px] leading-relaxed text-text-muted">
                  Sole active managers of an active club must transfer manager
                  responsibility or deactivate the club before deactivating their
                  account.
                </p>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isDeactivating || isRequestingErasure}
                onClick={handleOpenDeactivate}
                className="shrink-0 self-start"
              >
                Deactivate Account
              </Button>
            </div>
          </div>

          {/* Request Account Erasure (Danger Zone) */}
          <div className="rounded-input border border-error-border/45 bg-error-surface/35 p-4 sm:p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-2">
                <div className="flex items-center gap-2">
                  <Trash2
                    className="h-4 w-4 shrink-0 text-error"
                    aria-hidden="true"
                  />
                  <h3 className="text-sm font-bold uppercase tracking-wide text-text-primary">
                    Request Account Erasure
                  </h3>
                  <Badge tone="crimson">Danger Zone</Badge>
                </div>
                <p className="text-xs leading-relaxed text-text-secondary">
                  Places your account into{' '}
                  <strong className="font-semibold text-text-primary">
                    INACTIVE
                  </strong>{' '}
                  status immediately, revokes all active sessions, and schedules
                  account erasure{' '}
                  <strong className="font-semibold text-text-primary">
                    30 days
                  </strong>{' '}
                  from submission.
                </p>
                <p className="text-[11px] leading-relaxed text-text-muted">
                  You can cancel during the 30-day grace period, subject to
                  account rules. After the grace period completes, cancellation is
                  unavailable and eligible personal data is erased/anonymized
                  while documented audit and membership history is retained. Sole
                  active managers of an active club must transfer or deactivate
                  their club first.
                </p>
              </div>

              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={isDeactivating || isRequestingErasure}
                onClick={handleOpenErasure}
                className="shrink-0 self-start"
              >
                Request Erasure
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* Deactivate Confirmation Modal */}
      <Modal
        isOpen={deactivateModalOpen}
        title="Confirm Account Deactivation"
        onClose={handleCloseDeactivate}
        footer={
          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isDeactivating}
              onClick={handleCloseDeactivate}
            >
              Keep Account Active
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              isLoading={isDeactivating}
              loadingText="Deactivating..."
              onClick={() => void handleConfirmDeactivate()}
            >
              Confirm Deactivation
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {deactivateError ? (
            <Alert variant="error">{deactivateError}</Alert>
          ) : null}

          <p>
            Are you sure you want to deactivate your TryTrial account? Once
            confirmed:
          </p>
          <ul className="list-disc space-y-1.5 pl-4 text-text-secondary">
            <li>
              Your account becomes <strong className="text-text-primary">INACTIVE</strong>{' '}
              and all active sessions are revoked.
            </li>
            <li>
              You will be signed out immediately and cannot access protected
              pages while deactivated.
            </li>
            <li>
              Historical club membership and manager application records remain
              preserved.
            </li>
            <li>
              If you are the sole active manager of an active club, you must
              transfer manager responsibility or deactivate the club first.
            </li>
          </ul>
        </div>
      </Modal>

      {/* Request Erasure Confirmation Modal */}
      <Modal
        isOpen={erasureModalOpen}
        title="Confirm Account Erasure Request"
        onClose={handleCloseErasure}
        footer={
          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRequestingErasure}
              onClick={handleCloseErasure}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={!erasureConfirmed}
              isLoading={isRequestingErasure}
              loadingText="Submitting Request..."
              onClick={() => void handleConfirmErasure()}
            >
              Confirm Erasure Request
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {erasureError ? <Alert variant="error">{erasureError}</Alert> : null}

          <div className="flex items-start gap-2.5 rounded-input border border-error-border/45 bg-error-surface/40 p-3 text-xs text-red-200">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-error"
              aria-hidden="true"
            />
            <p>
              This action immediately deactivates your account and schedules
              erasure after a <strong>30-day grace period</strong>.
            </p>
          </div>

          <ul className="list-disc space-y-1.5 pl-4 text-text-secondary">
            <li>
              Normal login and protected access are revoked immediately across
              all sessions.
            </li>
            <li>
              You may cancel the request during the 30-day grace period unless
              the grace period expires or erasure completes.
            </li>
            <li>
              After the grace period completes, cancellation is unavailable and
              eligible personal data is erased or anonymized while documented
              club/manager audit records remain retained.
            </li>
            <li>
              Sole active managers of an active club must transfer responsibility
              or deactivate the club first.
            </li>
          </ul>

          <CheckboxField
            id="confirm-account-erasure-checkbox"
            checked={erasureConfirmed}
            disabled={isRequestingErasure}
            onChange={(event) => setErasureConfirmed(event.target.checked)}
            label="I understand my account will become inactive immediately and erasure will be scheduled 30 days from today."
          />
        </div>
      </Modal>
    </>
  );
}
