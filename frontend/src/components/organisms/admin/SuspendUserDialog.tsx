import { useEffect } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { formatAdminUserDisplayName } from '../../../hooks/useAdminUsers';
import {
  ADMIN_SUSPEND_REASON_MAX_LENGTH,
  adminSuspendUserFormSchema,
  type AdminSuspendUserFormValues,
} from '../../../schemas/adminUsers.schemas';
import type { AdminUserSummaryItem } from '../../../types/adminUsers.types';
import { Alert } from '../../atoms/Alert';
import { Button } from '../../atoms/Button';
import { FormError } from '../../atoms/FormError';
import { Label } from '../../atoms/Label';
import { Textarea } from '../../atoms/Textarea';
import { Modal } from '../../molecules/Modal';

export interface SuspendUserDialogProps {
  user: AdminUserSummaryItem | null;
  isSubmitting: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onConfirm: (userId: string, reason?: string) => Promise<void> | void;
}

export function SuspendUserDialog({
  user,
  isSubmitting,
  errorMessage,
  onClose,
  onConfirm,
}: SuspendUserDialogProps) {
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm<AdminSuspendUserFormValues>({
    resolver: zodResolver(adminSuspendUserFormSchema),
    defaultValues: { reason: '' },
    mode: 'onChange',
  });

  const reasonValue = useWatch({ control, name: 'reason' }) ?? '';

  useEffect(() => {
    if (user) {
      reset({ reason: '' });
    }
  }, [user, reset]);

  const handleClose = (): void => {
    if (isSubmitting) return;
    onClose();
  };

  const handleFormSubmit = handleSubmit(async (values) => {
    if (!user || isSubmitting) return;
    const trimmedReason = values.reason.trim();
    await onConfirm(user.id, trimmedReason.length > 0 ? trimmedReason : undefined);
  });

  const displayName = user ? formatAdminUserDisplayName(user) : '';

  return (
    <Modal
      isOpen={Boolean(user)}
      title="Suspend User Account"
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
            type="submit"
            form="suspend-user-form"
            variant="primary"
            size="sm"
            fullWidth={false}
            isLoading={isSubmitting}
            loadingText="Suspending..."
          >
            Confirm Suspend
          </Button>
        </div>
      }
    >
      {user ? (
        <form
          id="suspend-user-form"
          onSubmit={handleFormSubmit}
          noValidate
          className="space-y-4"
        >
          <div className="flex items-start gap-2.5 rounded-input border border-error-border/40 bg-error-surface/35 p-3">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-error"
              aria-hidden="true"
            />
            <div className="space-y-1 text-xs text-zinc-200">
              <p>
                Suspending{' '}
                <strong className="font-semibold text-text-primary">
                  {displayName}
                </strong>{' '}
                (<span className="font-mono">{user.email}</span>) will set their
                account status to{' '}
                <strong className="font-semibold text-accent-bright">
                  BLOCKED
                </strong>
                .
              </p>
              <p className="text-text-secondary">
                All active refresh sessions will be revoked and login/API access
                will be blocked until an administrator reactivates the account.
              </p>
            </div>
          </div>

          {errorMessage ? (
            <Alert id="suspend-user-error" variant="error">
              {errorMessage}
            </Alert>
          ) : null}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="suspend-reason-input">
                Reason (optional, audit log)
              </Label>
              <span className="text-[11px] text-text-muted">
                {reasonValue.length}/{ADMIN_SUSPEND_REASON_MAX_LENGTH}
              </span>
            </div>

            <Textarea
              id="suspend-reason-input"
              rows={3}
              disabled={isSubmitting}
              hasError={Boolean(errors.reason)}
              placeholder="Optional administrative reason (max 500 characters)"
              {...register('reason')}
            />
            <FormError message={errors.reason?.message} />
          </div>
        </form>
      ) : null}
    </Modal>
  );
}
