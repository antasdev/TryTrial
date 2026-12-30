import { AccountStatus } from "../enums/account-status.enum";
import { ClubInvitationStatus } from "../enums/club-invitation-status.enum";
import { ClubJoinRequestStatus } from "../enums/club-join-request-status.enum";
import { ClubManagerTransferStatus } from "../enums/club-manager-transfer-status.enum";
import { ClubMembershipRole } from "../enums/club-membership-role.enum";
import { ClubMembershipStatus } from "../enums/club-membership-status.enum";
import { ClubStatus } from "../enums/club-status.enum";
import {
  ActiveMembershipNotFoundException,
  ActivePlayerMembershipNotFoundException,
  CannotRemoveSelfAsManagerException,
  DuplicatePendingInvitationException,
  DuplicatePendingJoinRequestException,
  ForbiddenActionException,
  InvalidClubStateException,
  InvalidRequestStateException,
  InvalidTransferStateException,
  InvalidTransferTargetException,
  InvitationNotPendingException,
  JoinRequestCooldownException,
  ManagerCannotLeaveClubException,
  PendingTransferExistsException,
  RemovedPlayerMustBeInvitedException,
  SelfInvitationValidationException,
  UnauthorizedClubActionException,
  UserAlreadyInClubException,
  UserBlockRestrictedException,
  UserNotFoundException,
} from "../exceptions/domain.exception";
import { assertApplicantAccountIsActive } from "./manager-application.policy";

export const CLUB_INVITATION_EXPIRY_DAYS = 7;
export const CLUB_INVITATION_EXPIRY_MS =
  CLUB_INVITATION_EXPIRY_DAYS * 24 * 60 * 60 * 1000;

export const CLUB_JOIN_REQUEST_COOLDOWN_DAYS = 7;
export const CLUB_JOIN_REQUEST_COOLDOWN_MS =
  CLUB_JOIN_REQUEST_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;

export const CLUB_MANAGER_TRANSFER_EXPIRY_DAYS = 7;
export const CLUB_MANAGER_TRANSFER_EXPIRY_MS =
  CLUB_MANAGER_TRANSFER_EXPIRY_DAYS * 24 * 60 * 60 * 1000;

export function computeClubInvitationExpiresAt(createdAt: Date): Date {
  return new Date(createdAt.getTime() + CLUB_INVITATION_EXPIRY_MS);
}

export function computeJoinRequestEligibleAt(reviewedAt: Date): Date {
  return new Date(reviewedAt.getTime() + CLUB_JOIN_REQUEST_COOLDOWN_MS);
}

export function computeManagerTransferExpiresAt(requestedAt: Date): Date {
  return new Date(requestedAt.getTime() + CLUB_MANAGER_TRANSFER_EXPIRY_MS);
}

export function isTimestampExpired(
  expiresAt: Date,
  now: Date = new Date(),
): boolean {
  return now.getTime() >= expiresAt.getTime();
}

export function assertActiveEligibleUserAccount(
  user: { status: AccountStatus; erasureCompletedAt: Date | null } | null,
): void {
  if (!user) {
    throw new UserNotFoundException();
  }

  assertApplicantAccountIsActive({
    status: user.status,
    erasureCompletedAt: user.erasureCompletedAt,
  });
}

export function assertTargetUserIsActiveAndVisible(
  user: { status: AccountStatus; erasureCompletedAt: Date | null } | null,
): void {
  if (
    !user ||
    user.status !== AccountStatus.ACTIVE ||
    user.erasureCompletedAt !== null
  ) {
    throw new UserNotFoundException();
  }
}

export function assertCanCreateClubInvitation(input: {
  managerUserId: string;
  invitedUserId: string;
  clubStatus: ClubStatus;
  callerIsActiveManager: boolean;
  targetUser: { status: AccountStatus; erasureCompletedAt: Date | null } | null;
  targetHasActiveMembership: boolean;
  hasMutualBlock: boolean;
  hasPendingInvitation: boolean;
  hasPendingJoinRequest: boolean;
}): void {
  if (input.invitedUserId === input.managerUserId) {
    throw new SelfInvitationValidationException();
  }

  if (!input.callerIsActiveManager) {
    throw new UnauthorizedClubActionException();
  }

  if (input.clubStatus !== ClubStatus.ACTIVE) {
    throw new InvalidClubStateException();
  }

  assertTargetUserIsActiveAndVisible(input.targetUser);

  if (input.hasMutualBlock) {
    throw new UserBlockRestrictedException();
  }

  if (input.targetHasActiveMembership) {
    throw new UserAlreadyInClubException();
  }

  if (input.hasPendingInvitation) {
    throw new DuplicatePendingInvitationException();
  }

  if (input.hasPendingJoinRequest) {
    throw new DuplicatePendingJoinRequestException();
  }
}

export function assertCanAcceptClubInvitation(input: {
  callerUserId: string;
  invitationInvitedUserId: string;
  invitationStatus: ClubInvitationStatus;
  clubStatus: ClubStatus;
  clubHasActiveManager: boolean;
  callerAccount: {
    status: AccountStatus;
    erasureCompletedAt: Date | null;
  } | null;
  callerHasActiveMembership: boolean;
  hasMutualBlockWithManager: boolean;
}): void {
  if (input.invitationInvitedUserId !== input.callerUserId) {
    throw new ForbiddenActionException(
      "You are not authorized to respond to this invitation.",
    );
  }

  if (input.invitationStatus !== ClubInvitationStatus.PENDING) {
    throw new InvitationNotPendingException();
  }

  assertActiveEligibleUserAccount(input.callerAccount);

  if (input.clubStatus !== ClubStatus.ACTIVE || !input.clubHasActiveManager) {
    throw new InvalidClubStateException();
  }

  if (input.hasMutualBlockWithManager) {
    throw new UserBlockRestrictedException();
  }

  if (input.callerHasActiveMembership) {
    throw new UserAlreadyInClubException();
  }
}

export function assertCanDeclineClubInvitation(input: {
  callerUserId: string;
  invitationInvitedUserId: string;
  invitationStatus: ClubInvitationStatus;
}): void {
  if (input.invitationInvitedUserId !== input.callerUserId) {
    throw new ForbiddenActionException(
      "You are not authorized to respond to this invitation.",
    );
  }

  if (input.invitationStatus !== ClubInvitationStatus.PENDING) {
    throw new InvitationNotPendingException();
  }
}

export function assertCanCancelClubInvitation(input: {
  callerIsActiveManager: boolean;
  clubStatus: ClubStatus;
  invitationStatus: ClubInvitationStatus;
}): void {
  if (!input.callerIsActiveManager) {
    throw new UnauthorizedClubActionException();
  }

  if (input.clubStatus !== ClubStatus.ACTIVE) {
    throw new InvalidClubStateException();
  }

  if (input.invitationStatus !== ClubInvitationStatus.PENDING) {
    throw new InvitationNotPendingException();
  }
}

export function assertCanSubmitJoinRequest(input: {
  clubStatus: ClubStatus;
  clubHasActiveManager: boolean;
  callerAccount: {
    status: AccountStatus;
    erasureCompletedAt: Date | null;
  } | null;
  callerHasActiveMembership: boolean;
  latestClubMembershipStatus: ClubMembershipStatus | null;
  hasMutualBlockWithManager: boolean;
  hasPendingJoinRequest: boolean;
  hasPendingInvitation: boolean;
  latestRejectedEligibleAt: Date | null;
  now?: Date;
}): void {
  assertActiveEligibleUserAccount(input.callerAccount);

  if (input.callerHasActiveMembership) {
    throw new UserAlreadyInClubException();
  }

  if (input.clubStatus !== ClubStatus.ACTIVE || !input.clubHasActiveManager) {
    throw new InvalidClubStateException();
  }

  if (input.latestClubMembershipStatus === ClubMembershipStatus.REMOVED) {
    throw new RemovedPlayerMustBeInvitedException();
  }

  if (input.hasMutualBlockWithManager) {
    throw new UserBlockRestrictedException();
  }

  if (input.hasPendingInvitation) {
    throw new DuplicatePendingInvitationException();
  }

  if (input.hasPendingJoinRequest) {
    throw new DuplicatePendingJoinRequestException();
  }

  if (input.latestRejectedEligibleAt !== null) {
    const now = input.now ?? new Date();
    if (now.getTime() < input.latestRejectedEligibleAt.getTime()) {
      throw new JoinRequestCooldownException(input.latestRejectedEligibleAt);
    }
  }
}

export function assertCanApproveJoinRequest(input: {
  callerIsActiveManager: boolean;
  clubStatus: ClubStatus;
  requestStatus: ClubJoinRequestStatus;
  applicantAccount: {
    status: AccountStatus;
    erasureCompletedAt: Date | null;
  } | null;
  applicantHasActiveMembership: boolean;
  hasMutualBlock: boolean;
}): void {
  if (!input.callerIsActiveManager) {
    throw new UnauthorizedClubActionException();
  }

  if (input.clubStatus !== ClubStatus.ACTIVE) {
    throw new InvalidClubStateException();
  }

  if (input.requestStatus !== ClubJoinRequestStatus.PENDING) {
    throw new InvalidRequestStateException();
  }

  assertTargetUserIsActiveAndVisible(input.applicantAccount);

  if (input.hasMutualBlock) {
    throw new UserBlockRestrictedException();
  }

  if (input.applicantHasActiveMembership) {
    throw new UserAlreadyInClubException();
  }
}

export function assertCanRejectJoinRequest(input: {
  callerIsActiveManager: boolean;
  clubStatus: ClubStatus;
  requestStatus: ClubJoinRequestStatus;
}): void {
  if (!input.callerIsActiveManager) {
    throw new UnauthorizedClubActionException();
  }

  if (input.clubStatus !== ClubStatus.ACTIVE) {
    throw new InvalidClubStateException();
  }

  if (input.requestStatus !== ClubJoinRequestStatus.PENDING) {
    throw new InvalidRequestStateException();
  }
}

export function assertCanCancelJoinRequest(input: {
  callerUserId: string;
  requestUserId: string;
  requestStatus: ClubJoinRequestStatus;
}): void {
  if (input.requestUserId !== input.callerUserId) {
    throw new ForbiddenActionException(
      "You are not authorized to cancel this join request.",
    );
  }

  if (input.requestStatus !== ClubJoinRequestStatus.PENDING) {
    throw new InvalidRequestStateException();
  }
}

export function assertCanLeaveClub(input: {
  clubStatus: ClubStatus;
  activeMembershipRole: ClubMembershipRole | null;
}): void {
  if (!input.activeMembershipRole) {
    throw new ActiveMembershipNotFoundException();
  }

  if (input.activeMembershipRole === ClubMembershipRole.MANAGER) {
    throw new ManagerCannotLeaveClubException();
  }

  if (input.clubStatus !== ClubStatus.ACTIVE) {
    throw new InvalidClubStateException();
  }
}

export function assertCanRemoveClubMember(input: {
  managerUserId: string;
  targetUserId: string;
  clubStatus: ClubStatus;
  callerIsActiveManager: boolean;
  targetActiveRole: ClubMembershipRole | null;
}): void {
  if (!input.callerIsActiveManager) {
    throw new UnauthorizedClubActionException();
  }

  if (input.managerUserId === input.targetUserId) {
    throw new CannotRemoveSelfAsManagerException();
  }

  if (input.clubStatus !== ClubStatus.ACTIVE) {
    throw new InvalidClubStateException();
  }

  if (input.targetActiveRole !== ClubMembershipRole.PLAYER) {
    throw new ActivePlayerMembershipNotFoundException();
  }
}

export function assertCanInitiateManagerTransfer(input: {
  managerUserId: string;
  newManagerId: string;
  clubStatus: ClubStatus;
  callerIsActiveManager: boolean;
  targetAccount: {
    status: AccountStatus;
    erasureCompletedAt: Date | null;
  } | null;
  targetActiveMembershipInClub: ClubMembershipRole | null;
  targetManagesAnotherClub: boolean;
  hasMutualBlock: boolean;
  hasPendingTransfer: boolean;
}): void {
  if (!input.callerIsActiveManager) {
    throw new UnauthorizedClubActionException();
  }

  if (input.clubStatus !== ClubStatus.ACTIVE) {
    throw new InvalidClubStateException();
  }

  if (input.newManagerId === input.managerUserId) {
    throw new InvalidTransferTargetException(
      "Cannot transfer manager role to yourself.",
    );
  }

  if (
    !input.targetAccount ||
    input.targetAccount.status !== AccountStatus.ACTIVE ||
    input.targetAccount.erasureCompletedAt !== null ||
    input.targetActiveMembershipInClub !== ClubMembershipRole.PLAYER ||
    input.targetManagesAnotherClub
  ) {
    throw new InvalidTransferTargetException();
  }

  if (input.hasMutualBlock) {
    throw new UserBlockRestrictedException();
  }

  if (input.hasPendingTransfer) {
    throw new PendingTransferExistsException();
  }
}

export function assertCanCompleteManagerTransfer(input: {
  callerUserId: string;
  transferNewManagerId: string;
  transferCurrentManagerId: string;
  transferStatus: ClubManagerTransferStatus;
  clubStatus: ClubStatus;
  currentManagerActiveRole: ClubMembershipRole | null;
  newManagerActiveRole: ClubMembershipRole | null;
  currentManagerAccount: {
    status: AccountStatus;
    erasureCompletedAt: Date | null;
  } | null;
  newManagerAccount: {
    status: AccountStatus;
    erasureCompletedAt: Date | null;
  } | null;
  newManagerHasOtherActiveClub: boolean;
  hasMutualBlock: boolean;
}): void {
  if (input.transferNewManagerId !== input.callerUserId) {
    throw new ForbiddenActionException(
      "Only the proposed new manager may respond to this transfer request.",
    );
  }

  if (input.transferStatus !== ClubManagerTransferStatus.PENDING) {
    throw new InvalidTransferStateException();
  }

  if (input.clubStatus !== ClubStatus.ACTIVE) {
    throw new InvalidClubStateException();
  }

  if (
    !input.currentManagerAccount ||
    input.currentManagerAccount.status !== AccountStatus.ACTIVE ||
    input.currentManagerAccount.erasureCompletedAt !== null ||
    input.currentManagerActiveRole !== ClubMembershipRole.MANAGER ||
    !input.newManagerAccount ||
    input.newManagerAccount.status !== AccountStatus.ACTIVE ||
    input.newManagerAccount.erasureCompletedAt !== null ||
    input.newManagerActiveRole !== ClubMembershipRole.PLAYER ||
    input.newManagerHasOtherActiveClub
  ) {
    throw new InvalidTransferTargetException();
  }

  if (input.hasMutualBlock) {
    throw new UserBlockRestrictedException();
  }
}
