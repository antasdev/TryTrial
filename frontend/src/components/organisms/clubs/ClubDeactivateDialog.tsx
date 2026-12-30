import { AlertTriangle } from 'lucide-react';
import { Alert } from '../../atoms/Alert';
import { Button } from '../../atoms/Button';
import { Modal } from '../../molecules/Modal';

export interface ClubDeactivateDialogProps {
  isOpen: boolean;
  clubName: string;
  isSubmitting: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

export function ClubDeactivateDialog({
  isOpen,
  clubName,
  isSubmitting,
  errorMessage,
  onClose,
  onConfirm,
}: ClubDeactivateDialogProps) {
  return (
    <Modal
      isOpen={isOpen}
      title="Deactivate Club"
      onClose={onClose}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isSubmitting}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            isLoading={isSubmitting}
            loadingText="Deactivating..."
            onClick={onConfirm}
          >
            Confirm Deactivation
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-input border border-border-accent bg-bg-accent-subtle p-3.5 text-xs text-text-secondary">
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-accent-bright"
            aria-hidden="true"
          />
          <p className="leading-relaxed">
            Deactivating <strong className="text-text-primary">{clubName}</strong>{' '}
            ends your manager membership, cancels pending invitations, join
            requests, and manager transfers, and reserves the club name in this
            district. Deactivation is blocked if any active players remain on
            the roster.
          </p>
        </div>

        {errorMessage ? <Alert variant="error">{errorMessage}</Alert> : null}
      </div>
    </Modal>
  );
}
