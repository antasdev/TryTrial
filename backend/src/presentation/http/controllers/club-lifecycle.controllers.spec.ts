import { GUARDS_METADATA, PIPES_METADATA } from "@nestjs/common/constants";
import { Test, TestingModule } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import {
  AcceptClubInvitationUseCase,
  CancelClubInvitationUseCase,
  DeclineClubInvitationUseCase,
  InviteUserToClubUseCase,
  ListReceivedInvitationsUseCase,
  ListSentInvitationsUseCase,
} from "../../../application/use-cases/club-invitations.use-cases";
import {
  ApproveClubJoinRequestUseCase,
  CancelOwnJoinRequestUseCase,
  ListClubJoinRequestsUseCase,
  ListOwnJoinRequestsUseCase,
  RejectClubJoinRequestUseCase,
  SubmitClubJoinRequestUseCase,
} from "../../../application/use-cases/club-join-requests.use-cases";
import {
  AcceptManagerTransferUseCase,
  CancelManagerTransferUseCase,
  GetCurrentManagerTransferUseCase,
  InitiateManagerTransferUseCase,
  RejectManagerTransferUseCase,
} from "../../../application/use-cases/club-manager-transfers.use-cases";
import {
  GetOwnActiveMembershipUseCase,
  LeaveClubUseCase,
  ListActiveClubMembersUseCase,
  ListClubMembershipHistoryUseCase,
  ListOwnMembershipHistoryUseCase,
  RemoveClubMemberUseCase,
} from "../../../application/use-cases/club-memberships.use-cases";
import { AccountStatus } from "../../../domain/enums/account-status.enum";
import { ClubJoinRequestStatus } from "../../../domain/enums/club-join-request-status.enum";
import { UserRole } from "../../../domain/enums/user-role.enum";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import { ClubInvitationsController } from "./club-invitations.controller";
import { ClubJoinRequestsController } from "./club-join-requests.controller";
import { ClubManagerTransfersController } from "./club-manager-transfers.controller";
import { ClubMembershipsController } from "./club-memberships.controller";

describe("Phase 3E Club Lifecycle Controllers", () => {
  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const otherId = "660e8400-e29b-41d4-a716-446655440001";
  const clubId = "770e8400-e29b-41d4-a716-446655440002";
  const entityId = "880e8400-e29b-41d4-a716-446655440003";

  const authRequest = {
    requestId: "req-1",
    user: {
      userId,
      email: "user@example.com",
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
      sessionId: "sess-1",
    },
  };

  const emptyPage = {
    items: [],
    pagination: {
      page: 1,
      limit: 20,
      totalItems: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  };

  it("wires JwtAuthGuard and delegates all invitation endpoints cleanly", async () => {
    const inviteUc = { execute: jest.fn().mockResolvedValue({ id: entityId }) };
    const receivedUc = { execute: jest.fn().mockResolvedValue(emptyPage) };
    const sentUc = { execute: jest.fn().mockResolvedValue(emptyPage) };
    const acceptUc = {
      execute: jest.fn().mockResolvedValue({ invitation: { id: entityId } }),
    };
    const declineUc = { execute: jest.fn().mockResolvedValue({ id: entityId }) };
    const cancelUc = { execute: jest.fn().mockResolvedValue({ id: entityId }) };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [ClubInvitationsController],
      providers: [
        { provide: InviteUserToClubUseCase, useValue: inviteUc },
        { provide: ListReceivedInvitationsUseCase, useValue: receivedUc },
        { provide: ListSentInvitationsUseCase, useValue: sentUc },
        { provide: AcceptClubInvitationUseCase, useValue: acceptUc },
        { provide: DeclineClubInvitationUseCase, useValue: declineUc },
        { provide: CancelClubInvitationUseCase, useValue: cancelUc },
      ],
    }).compile();

    const controller = moduleRef.get(ClubInvitationsController);
    expect(Reflect.getMetadata(GUARDS_METADATA, ClubInvitationsController)).toEqual([
      JwtAuthGuard,
    ]);
    expect(
      Reflect.getMetadata(
        PIPES_METADATA,
        ClubInvitationsController.prototype.inviteUser,
      ),
    ).toEqual([ZodValidationPipe]);

    await expect(
      controller.inviteUser(clubId, { username: "other_player" }, authRequest),
    ).resolves.toMatchObject({ success: true, data: { id: entityId } });
    await controller.listReceivedInvitations(
      { page: 1, limit: 20 },
      authRequest,
    );
    await controller.listSentInvitations(
      clubId,
      { page: 1, limit: 20 },
      authRequest,
    );
    await controller.acceptInvitation(entityId, authRequest);
    await controller.declineInvitation(entityId, authRequest);
    await controller.cancelInvitation(entityId, authRequest);

    expect(inviteUc.execute).toHaveBeenCalledWith({
      clubId,
      managerUserId: userId,
      username: "other_player",
    });
    expect(cancelUc.execute).toHaveBeenCalledWith({
      invitationId: entityId,
      managerUserId: userId,
    });
    await expect(
      controller.acceptInvitation(entityId, { requestId: "req-unauth" }),
    ).rejects.toThrow(AccessTokenUnauthorizedException);
  });

  it("wires JwtAuthGuard and delegates all join-request endpoints cleanly", async () => {
    const submitUc = { execute: jest.fn().mockResolvedValue({ id: entityId }) };
    const ownUc = { execute: jest.fn().mockResolvedValue(emptyPage) };
    const cancelUc = { execute: jest.fn().mockResolvedValue({ id: entityId }) };
    const clubListUc = { execute: jest.fn().mockResolvedValue(emptyPage) };
    const approveUc = {
      execute: jest.fn().mockResolvedValue({ joinRequest: { id: entityId } }),
    };
    const rejectUc = { execute: jest.fn().mockResolvedValue({ id: entityId }) };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [ClubJoinRequestsController],
      providers: [
        { provide: SubmitClubJoinRequestUseCase, useValue: submitUc },
        { provide: ListOwnJoinRequestsUseCase, useValue: ownUc },
        { provide: CancelOwnJoinRequestUseCase, useValue: cancelUc },
        { provide: ListClubJoinRequestsUseCase, useValue: clubListUc },
        { provide: ApproveClubJoinRequestUseCase, useValue: approveUc },
        { provide: RejectClubJoinRequestUseCase, useValue: rejectUc },
      ],
    }).compile();

    const controller = moduleRef.get(ClubJoinRequestsController);
    expect(Reflect.getMetadata(GUARDS_METADATA, ClubJoinRequestsController)).toEqual([
      JwtAuthGuard,
    ]);

    await controller.submitJoinRequest(clubId, authRequest);
    await controller.listOwnJoinRequests({ page: 1, limit: 20 }, authRequest);
    await controller.cancelOwnJoinRequest(entityId, authRequest);
    await controller.listClubJoinRequests(
      clubId,
      { status: ClubJoinRequestStatus.PENDING, page: 1, limit: 20 },
      authRequest,
    );
    await controller.approveJoinRequest(clubId, entityId, authRequest);
    await controller.rejectJoinRequest(clubId, entityId, authRequest);

    expect(submitUc.execute).toHaveBeenCalledWith({ clubId, userId });
    expect(approveUc.execute).toHaveBeenCalledWith({
      clubId,
      requestId: entityId,
      managerUserId: userId,
    });
    await expect(
      controller.submitJoinRequest(clubId, { requestId: "req-unauth" }),
    ).rejects.toThrow(AccessTokenUnauthorizedException);
  });

  it("wires JwtAuthGuard and delegates all membership endpoints cleanly", async () => {
    const activeUc = { execute: jest.fn().mockResolvedValue(emptyPage) };
    const ownActiveUc = { execute: jest.fn().mockResolvedValue(null) };
    const ownHistUc = { execute: jest.fn().mockResolvedValue(emptyPage) };
    const clubHistUc = { execute: jest.fn().mockResolvedValue(emptyPage) };
    const leaveUc = { execute: jest.fn().mockResolvedValue({ id: entityId }) };
    const removeUc = { execute: jest.fn().mockResolvedValue({ id: entityId }) };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [ClubMembershipsController],
      providers: [
        { provide: ListActiveClubMembersUseCase, useValue: activeUc },
        { provide: GetOwnActiveMembershipUseCase, useValue: ownActiveUc },
        { provide: ListOwnMembershipHistoryUseCase, useValue: ownHistUc },
        { provide: ListClubMembershipHistoryUseCase, useValue: clubHistUc },
        { provide: LeaveClubUseCase, useValue: leaveUc },
        { provide: RemoveClubMemberUseCase, useValue: removeUc },
      ],
    }).compile();

    const controller = moduleRef.get(ClubMembershipsController);
    expect(Reflect.getMetadata(GUARDS_METADATA, ClubMembershipsController)).toEqual([
      JwtAuthGuard,
    ]);

    await controller.listActiveMembers(
      clubId,
      { page: 1, limit: 20 },
      authRequest,
    );
    await expect(
      controller.getOwnActiveMembership(authRequest),
    ).resolves.toMatchObject({ success: true, data: null });
    await controller.listOwnHistory({ page: 1, limit: 20 }, authRequest);
    await controller.listClubHistory(
      clubId,
      { page: 1, limit: 20 },
      authRequest,
    );
    await controller.leaveClub(clubId, authRequest);
    await controller.removeMember(
      clubId,
      otherId,
      { removalReason: "Disciplinary" },
      authRequest,
    );

    expect(removeUc.execute).toHaveBeenCalledWith({
      clubId,
      managerUserId: userId,
      targetUserId: otherId,
      removalReason: "Disciplinary",
    });
    await expect(
      controller.leaveClub(clubId, { requestId: "req-unauth" }),
    ).rejects.toThrow(AccessTokenUnauthorizedException);
  });

  it("wires JwtAuthGuard and delegates all manager-transfer endpoints cleanly", async () => {
    const initiateUc = { execute: jest.fn().mockResolvedValue({ id: entityId }) };
    const currentUc = { execute: jest.fn().mockResolvedValue({ id: entityId }) };
    const acceptUc = {
      execute: jest.fn().mockResolvedValue({ transfer: { id: entityId } }),
    };
    const rejectUc = { execute: jest.fn().mockResolvedValue({ id: entityId }) };
    const cancelUc = { execute: jest.fn().mockResolvedValue({ id: entityId }) };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [ClubManagerTransfersController],
      providers: [
        { provide: InitiateManagerTransferUseCase, useValue: initiateUc },
        { provide: GetCurrentManagerTransferUseCase, useValue: currentUc },
        { provide: AcceptManagerTransferUseCase, useValue: acceptUc },
        { provide: RejectManagerTransferUseCase, useValue: rejectUc },
        { provide: CancelManagerTransferUseCase, useValue: cancelUc },
      ],
    }).compile();

    const controller = moduleRef.get(ClubManagerTransfersController);
    expect(
      Reflect.getMetadata(GUARDS_METADATA, ClubManagerTransfersController),
    ).toEqual([JwtAuthGuard]);
    expect(
      Reflect.getMetadata(
        PIPES_METADATA,
        ClubManagerTransfersController.prototype.initiateTransfer,
      ),
    ).toEqual([ZodValidationPipe]);

    await controller.initiateTransfer(
      clubId,
      { newManagerId: otherId },
      authRequest,
    );
    await controller.getCurrentTransfer(clubId, authRequest);
    await controller.acceptTransfer(clubId, entityId, authRequest);
    await controller.rejectTransfer(clubId, entityId, authRequest);
    await controller.cancelTransfer(clubId, entityId, authRequest);

    expect(initiateUc.execute).toHaveBeenCalledWith({
      clubId,
      currentManagerId: userId,
      newManagerId: otherId,
    });
    expect(cancelUc.execute).toHaveBeenCalledWith({
      clubId,
      transferId: entityId,
      managerUserId: userId,
    });
    await expect(
      controller.getCurrentTransfer(clubId, { requestId: "req-unauth" }),
    ).rejects.toThrow(AccessTokenUnauthorizedException);
  });
});
