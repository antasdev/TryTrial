import { ShieldCheck } from 'lucide-react';
import { formatAdminUserDisplayName } from '../../../hooks/useAdminUsers';
import type { AdminUserSummaryItem } from '../../../types/adminUsers.types';
import { Alert } from '../../atoms/Alert';
import { Badge } from '../../atoms/Badge';
import { Button } from '../../atoms/Button';
import { Modal } from '../../molecules/Modal';

export interface ReactivateUserDialogProps {
  user: AdminUserSummaryItem | null;
  isSubmitting: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onConfirm: (userId: string) => Promise<void> | void;
}

export function ReactivateUserDialog({
  user,
  isSubmitting,
  errorMessage,
  onClose,
  onConfirm,
}: ReactivateUserDialogProps) {
  const handleClose = (): void => {
    if (isSubmitting) return;
    onClose();
  };

  const handleConfirm = async (): Promise<void> => {
    if (!user || isSubmitting) return;
    await onConfirm(user.id);
  };

  const displayName = user ? formatAdminUserDisplayName(user) : '';

  return (
    <Modal
      isOpen={Boolean(user)}
      title="Reactivate User Account"
      onClose={handleClose}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            fullWidth={false}
            disabled={isSubmitting}
            onClick={handleClose}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            fullWidth={false}
            isLoading={isSubmitting}
            loadingText="Reactivating..."
            onClick={() => void handleConfirm()}
          >
            Confirm Reactivate
          </Button>
        </div>
      }
    >
      {user ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-input border border-success/30 bg-success/10 p-3">
            <ShieldCheck
              className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
              aria-hidden="true"
            />
            <div className="space-y-1.5 text-xs text-zinc-200">
              <p>
                Reactivating{' '}
                <strong className="font-semibold text-text-primary">
                  {displayName}
                </strong>{' '}
                (<span className="font-mono">{user.email}</span>) will restore
                account status to{' '}
                <Badge tone="emerald" className="align-middle">
                  ACTIVE
                </Badge>
                .
              </p>
              <p className="text-text-secondary">
                Pre-suspension tokens remain invalid, so the user will need to
                sign in again. Backend lifecycle checks continue to block
                reactivation for accounts pending email verification or account
                erasure.
              </p>
            </div>
          </div>

          {errorMessage ? (
            <Alert id="reactivate-user-error" variant="error">
              {errorMessage}
            </Alert>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
