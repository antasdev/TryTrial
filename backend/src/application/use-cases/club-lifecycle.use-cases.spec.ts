import { ClubInvitationStatus } from "../../domain/enums/club-invitation-status.enum";
import { ClubJoinRequestStatus } from "../../domain/enums/club-join-request-status.enum";
import { ClubManagerTransferStatus } from "../../domain/enums/club-manager-transfer-status.enum";
import { ClubMembershipRole } from "../../domain/enums/club-membership-role.enum";
import { ClubMembershipStatus } from "../../domain/enums/club-membership-status.enum";
import { ClubStatus } from "../../domain/enums/club-status.enum";
import { KeralaDistrict } from "../../domain/enums/kerala-district.enum";
import {
  SelfInvitationValidationException,
  UserNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";
import {
  AcceptClubInvitationUseCase,
  CancelClubInvitationUseCase,
  DeclineClubInvitationUseCase,
  InviteUserToClubUseCase,
  ListReceivedInvitationsUseCase,
  ListSentInvitationsUseCase,
} from "./club-invitations.use-cases";
import {
  ApproveClubJoinRequestUseCase,
  CancelOwnJoinRequestUseCase,
  ListClubJoinRequestsUseCase,
  ListOwnJoinRequestsUseCase,
  RejectClubJoinRequestUseCase,
  SubmitClubJoinRequestUseCase,
} from "./club-join-requests.use-cases";
import {
  AcceptManagerTransferUseCase,
  CancelManagerTransferUseCase,
  GetCurrentManagerTransferUseCase,
  InitiateManagerTransferUseCase,
  RejectManagerTransferUseCase,
} from "./club-manager-transfers.use-cases";
import {
  GetOwnActiveMembershipUseCase,
  LeaveClubUseCase,
  ListActiveClubMembersUseCase,
  ListClubMembershipHistoryUseCase,
  ListOwnMembershipHistoryUseCase,
  RemoveClubMemberUseCase,
} from "./club-memberships.use-cases";

describe("club-lifecycle use cases", () => {
  const clubId = "550e8400-e29b-41d4-a716-446655440010";
  const managerId = "550e8400-e29b-41d4-a716-446655440001";
  const playerId = "550e8400-e29b-41d4-a716-446655440002";
  const now = new Date("2026-12-20T10:00:00.000Z");

  const logger: jest.Mocked<IAppLogger> = {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };

  const fileStorage: Pick<IFileStorageService, "resolvePublicUrl"> = {
    resolvePublicUrl: (key: string) => `https://cdn.example.com/${key}`,
  };

  const sampleClubRef = {
    id: clubId,
    name: "Kochi Strikers",
    district: KeralaDistrict.Ernakulam,
    logoUrl: "clubs/logo.png",
    status: ClubStatus.ACTIVE,
  };

  const sampleUserRef = {
    userId: playerId,
    userName: "arjun_st",
    displayName: "Arjun",
    profileImageUrl: "users/arjun.png",
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("handles invitation creation, self-invite rejection, listings, accept, decline, and cancel", async () => {
    const invitationEntity = {
      id: "inv-1",
      clubId,
      invitedUserId: playerId,
      invitedBy: managerId,
      status: ClubInvitationStatus.PENDING,
      expiresAt: new Date("2026-12-27T10:00:00.000Z"),
      respondedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    const membershipEntity = {
      id: "mem-1",
      clubId,
      userId: playerId,
      role: ClubMembershipRole.PLAYER,
      status: ClubMembershipStatus.ACTIVE,
      joinedAt: now,
      leftAt: null,
      removedBy: null,
      removalReason: null,
      createdAt: now,
      updatedAt: now,
    };

    const repo = {
      resolveUserIdByUsername: jest.fn((username: string) => {
        if (username === "mgr_user") return Promise.resolve(managerId);
        if (username === "arjun_st") return Promise.resolve(playerId);
        return Promise.resolve(null);
      }),
      createInvitation: jest.fn().mockResolvedValue(invitationEntity),
      listReceivedInvitations: jest.fn().mockResolvedValue({
        items: [
          {
            invitation: invitationEntity,
            club: sampleClubRef,
            inviter: sampleUserRef,
          },
        ],
        pagination: {
          page: 1,
          limit: 20,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      }),
      listSentInvitations: jest.fn().mockResolvedValue({
        items: [{ invitation: invitationEntity, invitedUser: sampleUserRef }],
        pagination: {
          page: 1,
          limit: 20,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      }),
      acceptInvitation: jest.fn().mockResolvedValue({
        invitation: {
          ...invitationEntity,
          status: ClubInvitationStatus.ACCEPTED,
          respondedAt: now,
        },
        membership: membershipEntity,
      }),
      declineInvitation: jest.fn().mockResolvedValue({
        ...invitationEntity,
        status: ClubInvitationStatus.DECLINED,
        respondedAt: now,
      }),
      cancelInvitation: jest.fn().mockResolvedValue({
        ...invitationEntity,
        status: ClubInvitationStatus.CANCELLED,
        respondedAt: now,
      }),
    };

    const inviteUc = new InviteUserToClubUseCase(repo, logger);
    await expect(
      inviteUc.execute({
        clubId,
        managerUserId: managerId,
        username: "unknown_user",
      }),
    ).rejects.toThrow(UserNotFoundException);

    await expect(
      inviteUc.execute({
        clubId,
        managerUserId: managerId,
        username: "mgr_user",
      }),
    ).rejects.toThrow(SelfInvitationValidationException);
    expect(repo.createInvitation).not.toHaveBeenCalled();

    const created = await inviteUc.execute({
      clubId,
      managerUserId: managerId,
      username: "  Arjun_ST ",
    });
    expect(repo.resolveUserIdByUsername).toHaveBeenCalledWith("arjun_st");
    expect(repo.createInvitation).toHaveBeenCalledWith({
      clubId,
      managerUserId: managerId,
      invitedUserId: playerId,
    });
    expect(created.id).toBe("inv-1");
    expect(created.expiresAt).toBe("2026-12-27T10:00:00.000Z");

    const received = await new ListReceivedInvitationsUseCase(
      repo,
      fileStorage,
    ).execute({ userId: playerId, page: 1, limit: 20 });
    expect(received.items[0]?.club.logoUrl).toBe(
      "https://cdn.example.com/clubs/logo.png",
    );
    expect(received.items[0]?.inviter.profileImageUrl).toBe(
      "https://cdn.example.com/users/arjun.png",
    );

    const sent = await new ListSentInvitationsUseCase(repo, fileStorage).execute(
      { clubId, managerUserId: managerId, page: 1, limit: 20 },
    );
    expect(sent.items[0]?.invitedUser.userName).toBe("arjun_st");

    const accepted = await new AcceptClubInvitationUseCase(repo, logger).execute(
      { invitationId: "inv-1", userId: playerId },
    );
    expect(accepted.invitation.status).toBe(ClubInvitationStatus.ACCEPTED);
    expect(accepted.membership.role).toBe(ClubMembershipRole.PLAYER);

    const declined = await new DeclineClubInvitationUseCase(
      repo,
      logger,
    ).execute({ invitationId: "inv-1", userId: playerId });
    expect(declined.status).toBe(ClubInvitationStatus.DECLINED);

    const cancelled = await new CancelClubInvitationUseCase(
      repo,
      logger,
    ).execute({ invitationId: "inv-1", managerUserId: managerId });
    expect(cancelled.status).toBe(ClubInvitationStatus.CANCELLED);
  });

  it("handles join request submit, listings, cancel, approve, and reject", async () => {
    const requestEntity = {
      id: "jr-1",
      clubId,
      userId: playerId,
      status: ClubJoinRequestStatus.PENDING,
      reviewedBy: null,
      createdAt: now,
      reviewedAt: null,
      eligibleToRequestAt: null,
    };
    const membershipEntity = {
      id: "mem-2",
      clubId,
      userId: playerId,
      role: ClubMembershipRole.PLAYER,
      status: ClubMembershipStatus.ACTIVE,
      joinedAt: now,
      leftAt: null,
      removedBy: null,
      removalReason: null,
      createdAt: now,
      updatedAt: now,
    };
    const pagination = {
      page: 1,
      limit: 20,
      totalItems: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    };

    const repo = {
      submitJoinRequest: jest.fn().mockResolvedValue(requestEntity),
      listOwnJoinRequests: jest.fn().mockResolvedValue({
        items: [{ joinRequest: requestEntity, club: sampleClubRef }],
        pagination,
      }),
      cancelJoinRequest: jest.fn().mockResolvedValue({
        ...requestEntity,
        status: ClubJoinRequestStatus.CANCELLED,
      }),
      listClubJoinRequests: jest.fn().mockResolvedValue({
        items: [{ joinRequest: requestEntity, applicant: sampleUserRef }],
        pagination,
      }),
      approveJoinRequest: jest.fn().mockResolvedValue({
        joinRequest: {
          ...requestEntity,
          status: ClubJoinRequestStatus.APPROVED,
          reviewedBy: managerId,
          reviewedAt: now,
        },
        membership: membershipEntity,
      }),
      rejectJoinRequest: jest.fn().mockResolvedValue({
        ...requestEntity,
        status: ClubJoinRequestStatus.REJECTED,
        reviewedBy: managerId,
        reviewedAt: now,
        eligibleToRequestAt: new Date("2026-12-27T10:00:00.000Z"),
      }),
    };

    const created = await new SubmitClubJoinRequestUseCase(
      repo,
      logger,
    ).execute({ clubId, userId: playerId });
    expect(created.status).toBe(ClubJoinRequestStatus.PENDING);

    const own = await new ListOwnJoinRequestsUseCase(repo, fileStorage).execute(
      { userId: playerId, page: 1, limit: 20 },
    );
    expect(own.items[0]?.club.logoUrl).toBe(
      "https://cdn.example.com/clubs/logo.png",
    );

    const queue = await new ListClubJoinRequestsUseCase(
      repo,
      fileStorage,
    ).execute({
      clubId,
      managerUserId: managerId,
      status: ClubJoinRequestStatus.PENDING,
      page: 1,
      limit: 20,
    });
    expect(queue.items[0]?.applicant.profileImageUrl).toBe(
      "https://cdn.example.com/users/arjun.png",
    );

    const approved = await new ApproveClubJoinRequestUseCase(
      repo,
      logger,
    ).execute({ clubId, requestId: "jr-1", managerUserId: managerId });
    expect(approved.membership.clubId).toBe(clubId);

    const rejected = await new RejectClubJoinRequestUseCase(
      repo,
      logger,
    ).execute({ clubId, requestId: "jr-1", managerUserId: managerId });
    expect(rejected.eligibleToRequestAt).toBe("2026-12-27T10:00:00.000Z");

    const cancelled = await new CancelOwnJoinRequestUseCase(
      repo,
      logger,
    ).execute({ requestId: "jr-1", userId: playerId });
    expect(cancelled.status).toBe(ClubJoinRequestStatus.CANCELLED);
  });

  it("handles membership queries, leave, remove, and null active membership", async () => {
    const membershipEntity = {
      id: "mem-3",
      clubId,
      userId: playerId,
      role: ClubMembershipRole.PLAYER,
      status: ClubMembershipStatus.ACTIVE,
      joinedAt: now,
      leftAt: null,
      removedBy: null,
      removalReason: null,
      createdAt: now,
      updatedAt: now,
    };
    const pagination = {
      page: 1,
      limit: 20,
      totalItems: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    };

    const repo = {
      listActiveClubMembers: jest.fn().mockResolvedValue({
        items: [
          {
            membershipId: "mem-3",
            userId: playerId,
            role: ClubMembershipRole.PLAYER,
            joinedAt: now,
            userName: "arjun_st",
            displayName: "Arjun",
            profileImageUrl: "users/arjun.png",
            positions: [
              {
                positionId: "pos-1",
                name: "Striker",
                code: "ST",
                isPrimary: true,
              },
            ],
          },
        ],
        pagination,
      }),
      findOwnActiveMembership: jest
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          membership: membershipEntity,
          club: sampleClubRef,
        }),
      listOwnMembershipHistory: jest.fn().mockResolvedValue({
        items: [{ membership: membershipEntity, club: sampleClubRef }],
        pagination,
      }),
      listClubMembershipHistory: jest.fn().mockResolvedValue({
        items: [{ membership: membershipEntity, member: sampleUserRef }],
        pagination,
      }),
      leaveClubAtomic: jest.fn().mockResolvedValue({
        ...membershipEntity,
        status: ClubMembershipStatus.LEFT,
        leftAt: now,
      }),
      removeClubMemberAtomic: jest.fn().mockResolvedValue({
        ...membershipEntity,
        status: ClubMembershipStatus.REMOVED,
        leftAt: now,
        removedBy: managerId,
        removalReason: "Attendance issue",
      }),
    };

    const members = await new ListActiveClubMembersUseCase(
      repo,
      fileStorage,
    ).execute({ clubId, page: 1, limit: 20 });
    expect(members.items[0]?.positions[0]?.code).toBe("ST");
    expect(members.items[0]?.profileImageUrl).toBe(
      "https://cdn.example.com/users/arjun.png",
    );

    const ownUc = new GetOwnActiveMembershipUseCase(repo, fileStorage);
    expect(await ownUc.execute(playerId)).toBeNull();
    const active = await ownUc.execute(playerId);
    expect(active?.club.logoUrl).toBe("https://cdn.example.com/clubs/logo.png");

    const ownHistory = await new ListOwnMembershipHistoryUseCase(
      repo,
      fileStorage,
    ).execute({ userId: playerId, page: 1, limit: 20 });
    expect(ownHistory.items).toHaveLength(1);

    const clubHistory = await new ListClubMembershipHistoryUseCase(
      repo,
      fileStorage,
    ).execute({ clubId, managerUserId: managerId, page: 1, limit: 20 });
    expect(clubHistory.items[0]?.member.userName).toBe("arjun_st");

    const left = await new LeaveClubUseCase(repo, logger).execute({
      clubId,
      userId: playerId,
    });
    expect(left.status).toBe(ClubMembershipStatus.LEFT);

    const removed = await new RemoveClubMemberUseCase(repo, logger).execute({
      clubId,
      managerUserId: managerId,
      targetUserId: playerId,
      removalReason: "Attendance issue",
    });
    expect(removed.status).toBe(ClubMembershipStatus.REMOVED);
    expect(removed.removalReason).toBe("Attendance issue");
  });

  it("handles manager transfer initiate, current detail, accept, reject, and cancel", async () => {
    const transferEntity = {
      id: "tr-1",
      clubId,
      currentManagerId: managerId,
      newManagerId: playerId,
      status: ClubManagerTransferStatus.PENDING,
      requestedAt: now,
      expiresAt: new Date("2026-12-27T10:00:00.000Z"),
      respondedAt: null,
      completedAt: null,
    };

    const repo = {
      initiateTransfer: jest.fn().mockResolvedValue(transferEntity),
      findCurrentTransfer: jest.fn().mockResolvedValue({
        transfer: transferEntity,
        club: sampleClubRef,
        currentManager: {
          userId: managerId,
          userName: "coach_one",
          displayName: "Coach One",
          profileImageUrl: null,
        },
        newManager: sampleUserRef,
      }),
      acceptTransfer: jest.fn().mockResolvedValue({
        transfer: {
          ...transferEntity,
          status: ClubManagerTransferStatus.ACCEPTED,
          respondedAt: now,
        },
        newManagerMembership: {
          id: "mem-new",
          clubId,
          userId: playerId,
          role: ClubMembershipRole.MANAGER,
          status: ClubMembershipStatus.ACTIVE,
          joinedAt: now,
          leftAt: null,
          removedBy: null,
          removalReason: null,
          createdAt: now,
          updatedAt: now,
        },
        previousManagerMembership: {
          id: "mem-old",
          clubId,
          userId: managerId,
          role: ClubMembershipRole.PLAYER,
          status: ClubMembershipStatus.ACTIVE,
          joinedAt: now,
          leftAt: null,
          removedBy: null,
          removalReason: null,
          createdAt: now,
          updatedAt: now,
        },
      }),
      rejectTransfer: jest.fn().mockResolvedValue({
        ...transferEntity,
        status: ClubManagerTransferStatus.REJECTED,
        respondedAt: now,
      }),
      cancelTransfer: jest.fn().mockResolvedValue({
        ...transferEntity,
        status: ClubManagerTransferStatus.CANCELLED,
        respondedAt: now,
      }),
    };

    const created = await new InitiateManagerTransferUseCase(
      repo,
      logger,
    ).execute({
      clubId,
      currentManagerId: managerId,
      newManagerId: playerId,
    });
    expect(created.status).toBe(ClubManagerTransferStatus.PENDING);

    const detail = await new GetCurrentManagerTransferUseCase(
      repo,
      fileStorage,
    ).execute({ clubId, requesterUserId: playerId });
    expect(detail.currentManager.profileImageUrl).toBeNull();
    expect(detail.newManager.profileImageUrl).toBe(
      "https://cdn.example.com/users/arjun.png",
    );

    const accepted = await new AcceptManagerTransferUseCase(
      repo,
      logger,
    ).execute({ clubId, transferId: "tr-1", userId: playerId });
    expect(accepted.newManagerMembership.role).toBe(ClubMembershipRole.MANAGER);
    expect(accepted.previousManagerMembership.role).toBe(
      ClubMembershipRole.PLAYER,
    );

    const rejected = await new RejectManagerTransferUseCase(
      repo,
      logger,
    ).execute({ clubId, transferId: "tr-1", userId: playerId });
    expect(rejected.status).toBe(ClubManagerTransferStatus.REJECTED);

    const cancelled = await new CancelManagerTransferUseCase(
      repo,
      logger,
    ).execute({ clubId, transferId: "tr-1", managerUserId: managerId });
    expect(cancelled.status).toBe(ClubManagerTransferStatus.CANCELLED);
  });
});
