import { AccountStatus } from "../enums/account-status.enum";
import { ClubInvitationStatus } from "../enums/club-invitation-status.enum";
import { ClubJoinRequestStatus } from "../enums/club-join-request-status.enum";
import { ClubManagerTransferStatus } from "../enums/club-manager-transfer-status.enum";
import { ClubMembershipRole } from "../enums/club-membership-role.enum";
import { ClubMembershipStatus } from "../enums/club-membership-status.enum";
import { ClubStatus } from "../enums/club-status.enum";
import {
  AccountSuspendedException,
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
import {
  assertCanAcceptClubInvitation,
  assertCanApproveJoinRequest,
  assertCanCancelClubInvitation,
  assertCanCancelJoinRequest,
  assertCanCompleteManagerTransfer,
  assertCanCreateClubInvitation,
  assertCanDeclineClubInvitation,
  assertCanInitiateManagerTransfer,
  assertCanLeaveClub,
  assertCanRejectJoinRequest,
  assertCanRemoveClubMember,
  assertCanSubmitJoinRequest,
  CLUB_INVITATION_EXPIRY_MS,
  CLUB_JOIN_REQUEST_COOLDOWN_MS,
  CLUB_MANAGER_TRANSFER_EXPIRY_MS,
  computeClubInvitationExpiresAt,
  computeJoinRequestEligibleAt,
  computeManagerTransferExpiresAt,
  isTimestampExpired,
} from "./club-lifecycle.policy";

describe("club-lifecycle.policy", () => {
  const managerId = "550e8400-e29b-41d4-a716-446655440000";
  const playerId = "660e8400-e29b-41d4-a716-446655440001";
  const otherId = "770e8400-e29b-41d4-a716-446655440002";

  describe("expiry & cooldown helpers", () => {
    it("computes 7-day timestamps accurately and treats now >= expiresAt as expired", () => {
      const base = new Date("2026-12-01T10:00:00.000Z");
      const inviteExpiry = computeClubInvitationExpiresAt(base);
      const joinEligible = computeJoinRequestEligibleAt(base);
      const transferExpiry = computeManagerTransferExpiresAt(base);

      expect(inviteExpiry.getTime() - base.getTime()).toBe(
        CLUB_INVITATION_EXPIRY_MS,
      );
      expect(joinEligible.getTime() - base.getTime()).toBe(
        CLUB_JOIN_REQUEST_COOLDOWN_MS,
      );
      expect(transferExpiry.getTime() - base.getTime()).toBe(
        CLUB_MANAGER_TRANSFER_EXPIRY_MS,
      );

      expect(
        isTimestampExpired(inviteExpiry, new Date(inviteExpiry.getTime() - 1)),
      ).toBe(false);
      expect(isTimestampExpired(inviteExpiry, inviteExpiry)).toBe(true);
      expect(
        isTimestampExpired(inviteExpiry, new Date(inviteExpiry.getTime() + 1)),
      ).toBe(true);
    });
  });

  describe("invitation policies", () => {
    const validCreateInput = {
      managerUserId: managerId,
      invitedUserId: playerId,
      clubStatus: ClubStatus.ACTIVE,
      callerIsActiveManager: true,
      targetUser: { status: AccountStatus.ACTIVE, erasureCompletedAt: null },
      targetHasActiveMembership: false,
      hasMutualBlock: false,
      hasPendingInvitation: false,
      hasPendingJoinRequest: false,
    };

    it("permits valid invitation creation and rejects self-invite, authorization, club state, invisible targets, blocks, memberships, and duplicate pending records", () => {
      expect(() =>
        assertCanCreateClubInvitation(validCreateInput),
      ).not.toThrow();

      expect(() =>
        assertCanCreateClubInvitation({
          ...validCreateInput,
          invitedUserId: managerId,
        }),
      ).toThrow(SelfInvitationValidationException);

      expect(() =>
        assertCanCreateClubInvitation({
          ...validCreateInput,
          callerIsActiveManager: false,
        }),
      ).toThrow(UnauthorizedClubActionException);

      expect(() =>
        assertCanCreateClubInvitation({
          ...validCreateInput,
          clubStatus: ClubStatus.INACTIVE,
        }),
      ).toThrow(InvalidClubStateException);

      for (const badTarget of [
        null,
        { status: AccountStatus.BLOCKED, erasureCompletedAt: null },
        { status: AccountStatus.INACTIVE, erasureCompletedAt: null },
        { status: AccountStatus.PENDING_VERIFICATION, erasureCompletedAt: null },
        {
          status: AccountStatus.ACTIVE,
          erasureCompletedAt: new Date("2026-12-01T00:00:00.000Z"),
        },
      ]) {
        expect(() =>
          assertCanCreateClubInvitation({
            ...validCreateInput,
            targetUser: badTarget,
          }),
        ).toThrow(UserNotFoundException);
      }

      expect(() =>
        assertCanCreateClubInvitation({
          ...validCreateInput,
          hasMutualBlock: true,
        }),
      ).toThrow(UserBlockRestrictedException);

      expect(() =>
        assertCanCreateClubInvitation({
          ...validCreateInput,
          targetHasActiveMembership: true,
        }),
      ).toThrow(UserAlreadyInClubException);

      expect(() =>
        assertCanCreateClubInvitation({
          ...validCreateInput,
          hasPendingInvitation: true,
        }),
      ).toThrow(DuplicatePendingInvitationException);

      expect(() =>
        assertCanCreateClubInvitation({
          ...validCreateInput,
          hasPendingJoinRequest: true,
        }),
      ).toThrow(DuplicatePendingJoinRequestException);
    });

    it("enforces invitation accept, decline, and cancel guards", () => {
      const validAccept = {
        callerUserId: playerId,
        invitationInvitedUserId: playerId,
        invitationStatus: ClubInvitationStatus.PENDING,
        clubStatus: ClubStatus.ACTIVE,
        clubHasActiveManager: true,
        callerAccount: { status: AccountStatus.ACTIVE, erasureCompletedAt: null },
        callerHasActiveMembership: false,
        hasMutualBlockWithManager: false,
      };
      expect(() => assertCanAcceptClubInvitation(validAccept)).not.toThrow();

      expect(() =>
        assertCanAcceptClubInvitation({
          ...validAccept,
          callerUserId: otherId,
        }),
      ).toThrow(ForbiddenActionException);
      expect(() =>
        assertCanAcceptClubInvitation({
          ...validAccept,
          invitationStatus: ClubInvitationStatus.DECLINED,
        }),
      ).toThrow(InvitationNotPendingException);
      expect(() =>
        assertCanAcceptClubInvitation({
          ...validAccept,
          callerAccount: {
            status: AccountStatus.BLOCKED,
            erasureCompletedAt: null,
          },
        }),
      ).toThrow(AccountSuspendedException);
      expect(() =>
        assertCanAcceptClubInvitation({
          ...validAccept,
          clubStatus: ClubStatus.INACTIVE,
        }),
      ).toThrow(InvalidClubStateException);
      expect(() =>
        assertCanAcceptClubInvitation({
          ...validAccept,
          clubHasActiveManager: false,
        }),
      ).toThrow(InvalidClubStateException);
      expect(() =>
        assertCanAcceptClubInvitation({
          ...validAccept,
          hasMutualBlockWithManager: true,
        }),
      ).toThrow(UserBlockRestrictedException);
      expect(() =>
        assertCanAcceptClubInvitation({
          ...validAccept,
          callerHasActiveMembership: true,
        }),
      ).toThrow(UserAlreadyInClubException);

      expect(() =>
        assertCanDeclineClubInvitation({
          callerUserId: playerId,
          invitationInvitedUserId: playerId,
          invitationStatus: ClubInvitationStatus.PENDING,
        }),
      ).not.toThrow();
      expect(() =>
        assertCanDeclineClubInvitation({
          callerUserId: otherId,
          invitationInvitedUserId: playerId,
          invitationStatus: ClubInvitationStatus.PENDING,
        }),
      ).toThrow(ForbiddenActionException);
      expect(() =>
        assertCanDeclineClubInvitation({
          callerUserId: playerId,
          invitationInvitedUserId: playerId,
          invitationStatus: ClubInvitationStatus.ACCEPTED,
        }),
      ).toThrow(InvitationNotPendingException);

      expect(() =>
        assertCanCancelClubInvitation({
          callerIsActiveManager: true,
          clubStatus: ClubStatus.ACTIVE,
          invitationStatus: ClubInvitationStatus.PENDING,
        }),
      ).not.toThrow();
      expect(() =>
        assertCanCancelClubInvitation({
          callerIsActiveManager: false,
          clubStatus: ClubStatus.ACTIVE,
          invitationStatus: ClubInvitationStatus.PENDING,
        }),
      ).toThrow(UnauthorizedClubActionException);
      expect(() =>
        assertCanCancelClubInvitation({
          callerIsActiveManager: true,
          clubStatus: ClubStatus.INACTIVE,
          invitationStatus: ClubInvitationStatus.PENDING,
        }),
      ).toThrow(InvalidClubStateException);
      expect(() =>
        assertCanCancelClubInvitation({
          callerIsActiveManager: true,
          clubStatus: ClubStatus.ACTIVE,
          invitationStatus: ClubInvitationStatus.CANCELLED,
        }),
      ).toThrow(InvitationNotPendingException);
    });
  });

  describe("join-request policies", () => {
    const validSubmit = {
      clubStatus: ClubStatus.ACTIVE,
      clubHasActiveManager: true,
      callerAccount: { status: AccountStatus.ACTIVE, erasureCompletedAt: null },
      callerHasActiveMembership: false,
      latestClubMembershipStatus: null as ClubMembershipStatus | null,
      hasMutualBlockWithManager: false,
      hasPendingJoinRequest: false,
      hasPendingInvitation: false,
      latestRejectedEligibleAt: null as Date | null,
      now: new Date("2026-12-10T00:00:00.000Z"),
    };

    it("validates join request submission including REMOVED restriction and exact cooldown boundary", () => {
      expect(() => assertCanSubmitJoinRequest(validSubmit)).not.toThrow();

      expect(() =>
        assertCanSubmitJoinRequest({
          ...validSubmit,
          latestClubMembershipStatus: ClubMembershipStatus.LEFT,
        }),
      ).not.toThrow();

      expect(() =>
        assertCanSubmitJoinRequest({
          ...validSubmit,
          latestClubMembershipStatus: ClubMembershipStatus.REMOVED,
        }),
      ).toThrow(RemovedPlayerMustBeInvitedException);

      expect(() =>
        assertCanSubmitJoinRequest({
          ...validSubmit,
          callerHasActiveMembership: true,
        }),
      ).toThrow(UserAlreadyInClubException);

      expect(() =>
        assertCanSubmitJoinRequest({
          ...validSubmit,
          hasMutualBlockWithManager: true,
        }),
      ).toThrow(UserBlockRestrictedException);

      expect(() =>
        assertCanSubmitJoinRequest({
          ...validSubmit,
          hasPendingInvitation: true,
        }),
      ).toThrow(DuplicatePendingInvitationException);

      expect(() =>
        assertCanSubmitJoinRequest({
          ...validSubmit,
          hasPendingJoinRequest: true,
        }),
      ).toThrow(DuplicatePendingJoinRequestException);

      const eligibleAt = new Date("2026-12-10T00:00:01.000Z");
      expect(() =>
        assertCanSubmitJoinRequest({
          ...validSubmit,
          latestRejectedEligibleAt: eligibleAt,
          now: new Date("2026-12-10T00:00:00.999Z"),
        }),
      ).toThrow(JoinRequestCooldownException);
      expect(() =>
        assertCanSubmitJoinRequest({
          ...validSubmit,
          latestRejectedEligibleAt: eligibleAt,
          now: eligibleAt,
        }),
      ).not.toThrow();
    });

    it("validates join request approval, rejection, and applicant cancellation", () => {
      expect(() =>
        assertCanApproveJoinRequest({
          callerIsActiveManager: true,
          clubStatus: ClubStatus.ACTIVE,
          requestStatus: ClubJoinRequestStatus.PENDING,
          applicantAccount: {
            status: AccountStatus.ACTIVE,
            erasureCompletedAt: null,
          },
          applicantHasActiveMembership: false,
          hasMutualBlock: false,
        }),
      ).not.toThrow();

      expect(() =>
        assertCanApproveJoinRequest({
          callerIsActiveManager: true,
          clubStatus: ClubStatus.ACTIVE,
          requestStatus: ClubJoinRequestStatus.REJECTED,
          applicantAccount: {
            status: AccountStatus.ACTIVE,
            erasureCompletedAt: null,
          },
          applicantHasActiveMembership: false,
          hasMutualBlock: false,
        }),
      ).toThrow(InvalidRequestStateException);

      expect(() =>
        assertCanRejectJoinRequest({
          callerIsActiveManager: false,
          clubStatus: ClubStatus.ACTIVE,
          requestStatus: ClubJoinRequestStatus.PENDING,
        }),
      ).toThrow(UnauthorizedClubActionException);

      expect(() =>
        assertCanCancelJoinRequest({
          callerUserId: otherId,
          requestUserId: playerId,
          requestStatus: ClubJoinRequestStatus.PENDING,
        }),
      ).toThrow(ForbiddenActionException);
    });
  });

  describe("membership lifecycle and manager transfer policies", () => {
    it("enforces leave and remove rules for players vs managers", () => {
      expect(() =>
        assertCanLeaveClub({
          clubStatus: ClubStatus.ACTIVE,
          activeMembershipRole: ClubMembershipRole.PLAYER,
        }),
      ).not.toThrow();

      expect(() =>
        assertCanLeaveClub({
          clubStatus: ClubStatus.ACTIVE,
          activeMembershipRole: null,
        }),
      ).toThrow(ActiveMembershipNotFoundException);

      expect(() =>
        assertCanLeaveClub({
          clubStatus: ClubStatus.ACTIVE,
          activeMembershipRole: ClubMembershipRole.MANAGER,
        }),
      ).toThrow(ManagerCannotLeaveClubException);

      expect(() =>
        assertCanLeaveClub({
          clubStatus: ClubStatus.INACTIVE,
          activeMembershipRole: ClubMembershipRole.PLAYER,
        }),
      ).toThrow(InvalidClubStateException);

      expect(() =>
        assertCanRemoveClubMember({
          managerUserId: managerId,
          targetUserId: playerId,
          clubStatus: ClubStatus.ACTIVE,
          callerIsActiveManager: true,
          targetActiveRole: ClubMembershipRole.PLAYER,
        }),
      ).not.toThrow();

      expect(() =>
        assertCanRemoveClubMember({
          managerUserId: managerId,
          targetUserId: managerId,
          clubStatus: ClubStatus.ACTIVE,
          callerIsActiveManager: true,
          targetActiveRole: ClubMembershipRole.MANAGER,
        }),
      ).toThrow(CannotRemoveSelfAsManagerException);

      expect(() =>
        assertCanRemoveClubMember({
          managerUserId: managerId,
          targetUserId: playerId,
          clubStatus: ClubStatus.ACTIVE,
          callerIsActiveManager: true,
          targetActiveRole: null,
        }),
      ).toThrow(ActivePlayerMembershipNotFoundException);
    });

    it("enforces initiate and complete manager transfer rules", () => {
      expect(() =>
        assertCanInitiateManagerTransfer({
          managerUserId: managerId,
          newManagerId: playerId,
          clubStatus: ClubStatus.ACTIVE,
          callerIsActiveManager: true,
          targetAccount: {
            status: AccountStatus.ACTIVE,
            erasureCompletedAt: null,
          },
          targetActiveMembershipInClub: ClubMembershipRole.PLAYER,
          targetManagesAnotherClub: false,
          hasMutualBlock: false,
          hasPendingTransfer: false,
        }),
      ).not.toThrow();

      expect(() =>
        assertCanInitiateManagerTransfer({
          managerUserId: managerId,
          newManagerId: managerId,
          clubStatus: ClubStatus.ACTIVE,
          callerIsActiveManager: true,
          targetAccount: {
            status: AccountStatus.ACTIVE,
            erasureCompletedAt: null,
          },
          targetActiveMembershipInClub: ClubMembershipRole.MANAGER,
          targetManagesAnotherClub: true,
          hasMutualBlock: false,
          hasPendingTransfer: false,
        }),
      ).toThrow(InvalidTransferTargetException);

      expect(() =>
        assertCanInitiateManagerTransfer({
          managerUserId: managerId,
          newManagerId: playerId,
          clubStatus: ClubStatus.ACTIVE,
          callerIsActiveManager: true,
          targetAccount: {
            status: AccountStatus.ACTIVE,
            erasureCompletedAt: null,
          },
          targetActiveMembershipInClub: ClubMembershipRole.PLAYER,
          targetManagesAnotherClub: false,
          hasMutualBlock: false,
          hasPendingTransfer: true,
        }),
      ).toThrow(PendingTransferExistsException);

      const validComplete = {
        callerUserId: playerId,
        transferNewManagerId: playerId,
        transferCurrentManagerId: managerId,
        transferStatus: ClubManagerTransferStatus.PENDING,
        clubStatus: ClubStatus.ACTIVE,
        currentManagerActiveRole: ClubMembershipRole.MANAGER,
        newManagerActiveRole: ClubMembershipRole.PLAYER,
        currentManagerAccount: {
          status: AccountStatus.ACTIVE,
          erasureCompletedAt: null,
        },
        newManagerAccount: {
          status: AccountStatus.ACTIVE,
          erasureCompletedAt: null,
        },
        newManagerHasOtherActiveClub: false,
        hasMutualBlock: false,
      };

      expect(() =>
        assertCanCompleteManagerTransfer(validComplete),
      ).not.toThrow();

      expect(() =>
        assertCanCompleteManagerTransfer({
          ...validComplete,
          callerUserId: otherId,
        }),
      ).toThrow(ForbiddenActionException);

      expect(() =>
        assertCanCompleteManagerTransfer({
          ...validComplete,
          transferStatus: ClubManagerTransferStatus.CANCELLED,
        }),
      ).toThrow(InvalidTransferStateException);

      expect(() =>
        assertCanCompleteManagerTransfer({
          ...validComplete,
          newManagerActiveRole: null,
        }),
      ).toThrow(InvalidTransferTargetException);

      expect(() =>
        assertCanCompleteManagerTransfer({
          ...validComplete,
          hasMutualBlock: true,
        }),
      ).toThrow(UserBlockRestrictedException);
    });
  });
});
