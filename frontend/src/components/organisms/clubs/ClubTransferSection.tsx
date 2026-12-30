import { useState } from 'react';
import { ArrowLeftRight, CheckCircle2, Info, XCircle } from 'lucide-react';
import {
  mapClubErrorMessage,
  useAcceptManagerTransferMutation,
  useCancelManagerTransferMutation,
  useInitiateManagerTransferMutation,
  useRejectManagerTransferMutation,
} from '../../../hooks/useClubs';
import type {
  ClubActiveMember,
  ClubManagerTransferDetail,
} from '../../../types/club.types';
import { Alert } from '../../atoms/Alert';
import { Badge } from '../../atoms/Badge';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';
import { Label } from '../../atoms/Label';

const SELECT_CLASSES =
  'h-[var(--height-input)] w-full rounded-input border border-border-subtle bg-bg-input px-3.5 text-sm text-text-primary transition-colors focus:border-white/35 focus:outline-none focus:ring-2 focus:ring-[var(--ring-default)]';

export interface ClubTransferSectionProps {
  clubId: string;
  currentUserId: string;
  isCurrentManager: boolean;
  activePlayers: ClubActiveMember[];
  currentTransfer: ClubManagerTransferDetail | null;
  onTransferAccepted?: () => void;
}

function transferTone(
  status: ClubManagerTransferDetail['status'],
): 'emerald' | 'crimson' | 'neutral' {
  if (status === 'ACCEPTED') return 'emerald';
  if (status === 'REJECTED' || status === 'CANCELLED' || status === 'EXPIRED') {
    return 'crimson';
  }
  return 'neutral';
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ClubTransferSection({
  clubId,
  currentUserId,
  isCurrentManager,
  activePlayers,
  currentTransfer,
  onTransferAccepted,
}: ClubTransferSectionProps) {
  const [selectedPlayerId, setSelectedPlayerId] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const initiateMutation = useInitiateManagerTransferMutation(clubId);
  const acceptMutation = useAcceptManagerTransferMutation(clubId);
  const rejectMutation = useRejectManagerTransferMutation(clubId);
  const cancelMutation = useCancelManagerTransferMutation(clubId);

  const isBusy =
    initiateMutation.isPending ||
    acceptMutation.isPending ||
    rejectMutation.isPending ||
    cancelMutation.isPending;

  const isProposedNewManager =
    currentTransfer?.newManagerId === currentUserId &&
    currentTransfer?.status === 'PENDING';
  const isInitiatingManager =
    currentTransfer?.currentManagerId === currentUserId &&
    currentTransfer?.status === 'PENDING';

  const handleInitiate = async () => {
    if (!selectedPlayerId || isBusy) return;
    setActionError(null);
    setActionSuccess(null);
    try {
      await initiateMutation.mutateAsync(selectedPlayerId);
      setSelectedPlayerId('');
      setActionSuccess(
        'Manager transfer request sent. Leadership will only change if the proposed player accepts.',
      );
    } catch (error: unknown) {
      setActionError(
        mapClubErrorMessage(error, 'Could not initiate manager transfer.'),
      );
    }
  };

  const handleAccept = async () => {
    if (!currentTransfer || isBusy) return;
    setActionError(null);
    setActionSuccess(null);
    try {
      await acceptMutation.mutateAsync(currentTransfer.id);
      setActionSuccess(
        'Manager transfer accepted. You are now the active club manager.',
      );
      onTransferAccepted?.();
    } catch (error: unknown) {
      setActionError(
        mapClubErrorMessage(error, 'Could not accept manager transfer.'),
      );
    }
  };

  const handleReject = async () => {
    if (!currentTransfer || isBusy) return;
    setActionError(null);
    setActionSuccess(null);
    try {
      await rejectMutation.mutateAsync(currentTransfer.id);
      setActionSuccess('Manager transfer declined.');
    } catch (error: unknown) {
      setActionError(
        mapClubErrorMessage(error, 'Could not decline manager transfer.'),
      );
    }
  };

  const handleCancel = async () => {
    if (!currentTransfer || isBusy) return;
    setActionError(null);
    setActionSuccess(null);
    try {
      await cancelMutation.mutateAsync(currentTransfer.id);
      setActionSuccess('Pending manager transfer cancelled.');
    } catch (error: unknown) {
      setActionError(
        mapClubErrorMessage(error, 'Could not cancel manager transfer.'),
      );
    }
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
            <ArrowLeftRight
              className="h-5 w-5 text-accent-bright"
              aria-hidden="true"
            />
            <span>Manager Transfer</span>
          </h2>
          <p className="mt-1 text-xs text-text-secondary">
            Dual-consent leadership handoff to an active club player (valid for
            7 days).
          </p>
        </div>
        {currentTransfer ? (
          <Badge tone={transferTone(currentTransfer.status)}>
            {currentTransfer.status}
          </Badge>
        ) : null}
      </div>

      <Divider className="my-4" />

      <div className="mb-4 flex items-start gap-2.5 rounded-input border border-border-subtle bg-bg-input p-3 text-xs text-text-secondary">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent-bright" aria-hidden="true" />
        <p className="leading-relaxed">
          Dual-consent rule: Initiating a transfer does not demote the current
          manager immediately. Ownership transfers only after the proposed
          active player explicitly accepts before expiration.
        </p>
      </div>

      {actionError ? (
        <Alert variant="error" className="mb-4">
          {actionError}
        </Alert>
      ) : null}

      {actionSuccess ? (
        <Alert variant="success" className="mb-4">
          {actionSuccess}
        </Alert>
      ) : null}

      {currentTransfer ? (
        <div className="space-y-3 rounded-input border border-border-subtle bg-bg-input p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-text-secondary">Current Manager:</span>
            <span className="font-semibold text-text-primary">
              {currentTransfer.currentManager.displayName ??
                currentTransfer.currentManager.userName ??
                currentTransfer.currentManagerId}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-text-secondary">Proposed New Manager:</span>
            <span className="font-semibold text-text-primary">
              {currentTransfer.newManager.displayName ??
                currentTransfer.newManager.userName ??
                currentTransfer.newManagerId}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-text-secondary">Expires At:</span>
            <span className="text-text-primary">
              {formatDate(currentTransfer.expiresAt)}
            </span>
          </div>

          {isProposedNewManager ? (
            <div className="flex flex-wrap gap-2 pt-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                isLoading={acceptMutation.isPending}
                disabled={isBusy}
                leftIcon={
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                }
                onClick={() => void handleAccept()}
              >
                Accept Transfer
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                isLoading={rejectMutation.isPending}
                disabled={isBusy}
                leftIcon={<XCircle className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => void handleReject()}
              >
                Reject Transfer
              </Button>
            </div>
          ) : null}

          {isInitiatingManager ? (
            <div className="flex flex-wrap gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                isLoading={cancelMutation.isPending}
                disabled={isBusy}
                onClick={() => void handleCancel()}
              >
                Cancel Transfer Request
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {isCurrentManager && (!currentTransfer || currentTransfer.status !== 'PENDING') ? (
        <div className="mt-4 space-y-3">
          <Label htmlFor="transfer-new-manager-select">
            Propose Active Player as New Manager
          </Label>
          {activePlayers.length === 0 ? (
            <p className="text-xs text-text-muted">
              No active players on the roster are eligible for leadership
              transfer yet.
            </p>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row">
              <select
                id="transfer-new-manager-select"
                value={selectedPlayerId}
                disabled={isBusy}
                onChange={(event) => setSelectedPlayerId(event.target.value)}
                className={SELECT_CLASSES}
              >
                <option value="">Select an active player...</option>
                {activePlayers.map((player) => (
                  <option key={player.userId} value={player.userId}>
                    {player.displayName ?? player.userName ?? player.userId}
                    {player.userName ? ` (@${player.userName})` : ''}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="primary"
                size="md"
                disabled={!selectedPlayerId || isBusy}
                isLoading={initiateMutation.isPending}
                onClick={() => void handleInitiate()}
              >
                Initiate Transfer
              </Button>
            </div>
          )}
        </div>
      ) : null}
    </Card>
  );
}
