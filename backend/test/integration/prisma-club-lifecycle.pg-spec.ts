import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import {
  AccountStatus as PrismaAccountStatus,
  ClubInvitationStatus as PrismaClubInvitationStatus,
  ClubJoinRequestStatus as PrismaClubJoinRequestStatus,
  ClubManagerTransferStatus as PrismaClubManagerTransferStatus,
  ClubMembershipRole as PrismaClubMembershipRole,
  ClubMembershipStatus as PrismaClubMembershipStatus,
  ManagerApplicationStatus as PrismaManagerApplicationStatus,
  UserRole as PrismaUserRole,
} from "../../generated/prisma/client";
import { ClubInvitationStatus } from "../../src/domain/enums/club-invitation-status.enum";
import { ClubJoinRequestStatus } from "../../src/domain/enums/club-join-request-status.enum";
import { ClubManagerTransferStatus } from "../../src/domain/enums/club-manager-transfer-status.enum";
import { ClubMembershipRole } from "../../src/domain/enums/club-membership-role.enum";
import { ClubMembershipStatus } from "../../src/domain/enums/club-membership-status.enum";
import { KeralaDistrict } from "../../src/domain/enums/kerala-district.enum";
import {
  ActiveMembershipNotFoundException,
  ActivePlayerMembershipNotFoundException,
  CannotRemoveSelfAsManagerException,
  DuplicatePendingInvitationException,
  DuplicatePendingJoinRequestException,
  ForbiddenActionException,
  InvalidRequestStateException,
  InvalidTransferTargetException,
  InvitationExpiredException,
  InvitationNotPendingException,
  ManagerCannotLeaveClubException,
  RemovedPlayerMustBeInvitedException,
  TransferExpiredException,
  UnauthorizedClubActionException,
  UserBlockRestrictedException,
} from "../../src/domain/exceptions/domain.exception";
import { PrismaService } from "../../src/infrastructure/database/prisma/prisma.service";
import { PrismaClubInvitationRepository } from "../../src/infrastructure/repositories/prisma-club-invitation.repository";
import { PrismaClubJoinRequestRepository } from "../../src/infrastructure/repositories/prisma-club-join-request.repository";
import { PrismaClubManagerTransferRepository } from "../../src/infrastructure/repositories/prisma-club-manager-transfer.repository";
import { PrismaClubMembershipRepository } from "../../src/infrastructure/repositories/prisma-club-membership.repository";
import { PrismaClubRepository } from "../../src/infrastructure/repositories/prisma-club.repository";
import { resolveSafePgTestEnv } from "../helpers/pg-test-env";

jest.setTimeout(60_000);

describe("Prisma Club Lifecycle Repositories (Real PostgreSQL Integration)", () => {
  let prismaService: PrismaService;
  let clubRepo: PrismaClubRepository;
  let invitationRepo: PrismaClubInvitationRepository;
  let joinRequestRepo: PrismaClubJoinRequestRepository;
  let membershipRepo: PrismaClubMembershipRepository;
  let transferRepo: PrismaClubManagerTransferRepository;

  const createdUserIds = new Set<string>();
  const createdClubIds = new Set<string>();
  const createdPositionIds = new Set<string>();

  const uniqueToken = (prefix: string): string => {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
    return `pg_lc_${prefix}_${suffix}`.toLowerCase();
  };

  async function seedUser(prefix: string): Promise<string> {
    const token = uniqueToken(prefix);
    const created = await prismaService.user.create({
      data: {
        email: `${token}@example.com`,
        passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$test$hash",
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-20T00:00:00.000Z"),
        profile: {
          create: {
            userName: token,
            displayName: `Lifecycle ${prefix}`,
          },
        },
      },
      select: { id: true },
    });
    createdUserIds.add(created.id);
    return created.id;
  }

  async function seedClubWithManager(prefix: string): Promise<{
    clubId: string;
    managerId: string;
  }> {
    const managerId = await seedUser(`${prefix}_mgr`);
    const app = await prismaService.managerApplication.create({
      data: {
        userId: managerId,
        proofDocumentUrl: `private/manager-proofs/${managerId}/proof.pdf`,
        proposedClubName: uniqueToken(`${prefix}_club`),
        proposedLocation: "Kochi",
        proposedDistrict: KeralaDistrict.Ernakulam,
        status: PrismaManagerApplicationStatus.APPROVED,
      },
      select: { id: true },
    });

    const { club } = await clubRepo.createClubAtomic({
      userId: managerId,
      applicationId: app.id,
      name: uniqueToken(`${prefix}_name`),
      description: "Test club",
      logoUrl: null,
      coverImageUrl: null,
      location: "Kochi Stadium",
      district: KeralaDistrict.Ernakulam,
      contactEmail: null,
      contactPhone: null,
    });

    createdClubIds.add(club.id);
    return { clubId: club.id, managerId };
  }

  beforeAll(async () => {
    const { databaseTestUrl } = resolveSafePgTestEnv();
    const configService = {
      get: (key: string) =>
        key === "DATABASE_URL"
          ? databaseTestUrl
          : key === "NODE_ENV"
            ? "test"
            : undefined,
    } as unknown as ConfigService;

    prismaService = new PrismaService(configService);
    prismaService.onModuleInit();
    await prismaService.$connect();

    clubRepo = new PrismaClubRepository(prismaService);
    invitationRepo = new PrismaClubInvitationRepository(prismaService);
    joinRequestRepo = new PrismaClubJoinRequestRepository(prismaService);
    membershipRepo = new PrismaClubMembershipRepository(prismaService);
    transferRepo = new PrismaClubManagerTransferRepository(prismaService);
  });

  afterEach(async () => {
    const userIds = Array.from(createdUserIds);
    const clubIds = Array.from(createdClubIds);
    const positionIds = Array.from(createdPositionIds);

    if (userIds.length > 0 || clubIds.length > 0) {
      await prismaService.clubManagerTransfer.deleteMany({
        where: {
          OR: [
            ...(clubIds.length > 0 ? [{ clubId: { in: clubIds } }] : []),
            ...(userIds.length > 0
              ? [
                  { currentManagerId: { in: userIds } },
                  { newManagerId: { in: userIds } },
                ]
              : []),
          ],
        },
      });
      await prismaService.clubJoinRequest.deleteMany({
        where: {
          OR: [
            ...(clubIds.length > 0 ? [{ clubId: { in: clubIds } }] : []),
            ...(userIds.length > 0 ? [{ userId: { in: userIds } }] : []),
          ],
        },
      });
      await prismaService.clubInvitation.deleteMany({
        where: {
          OR: [
            ...(clubIds.length > 0 ? [{ clubId: { in: clubIds } }] : []),
            ...(userIds.length > 0
              ? [
                  { invitedUserId: { in: userIds } },
                  { invitedBy: { in: userIds } },
                ]
              : []),
          ],
        },
      });
      await prismaService.clubMembership.deleteMany({
        where: {
          OR: [
            ...(clubIds.length > 0 ? [{ clubId: { in: clubIds } }] : []),
            ...(userIds.length > 0 ? [{ userId: { in: userIds } }] : []),
          ],
        },
      });
      await prismaService.managerApplication.deleteMany({
        where: {
          OR: [
            ...(clubIds.length > 0 ? [{ clubId: { in: clubIds } }] : []),
            ...(userIds.length > 0 ? [{ userId: { in: userIds } }] : []),
          ],
        },
      });
      if (userIds.length > 0) {
        await prismaService.userBlock.deleteMany({
          where: {
            OR: [
              { blockerUserId: { in: userIds } },
              { blockedUserId: { in: userIds } },
            ],
          },
        });
        await prismaService.playerProfile.deleteMany({
          where: { userId: { in: userIds } },
        });
      }
    }

    if (positionIds.length > 0) {
      await prismaService.position.deleteMany({
        where: { id: { in: positionIds } },
      });
      createdPositionIds.clear();
    }

    if (clubIds.length > 0) {
      await prismaService.club.deleteMany({
        where: { id: { in: clubIds } },
      });
      createdClubIds.clear();
    }

    if (userIds.length > 0) {
      await prismaService.userProfile.deleteMany({
        where: { userId: { in: userIds } },
      });
      await prismaService.user.deleteMany({
        where: { id: { in: userIds } },
      });
      createdUserIds.clear();
    }
  });

  afterAll(async () => {
    await prismaService.$disconnect();
  });

  it("allows at most one invitation acceptance across two concurrent club invitations and cancels remaining pending records", async () => {
    const clubA = await seedClubWithManager("a");
    const clubB = await seedClubWithManager("b");
    const clubC = await seedClubWithManager("c");
    const playerId = await seedUser("target_multi_inv");

    const invA = await invitationRepo.createInvitation({
      clubId: clubA.clubId,
      managerUserId: clubA.managerId,
      invitedUserId: playerId,
    });
    const invB = await invitationRepo.createInvitation({
      clubId: clubB.clubId,
      managerUserId: clubB.managerId,
      invitedUserId: playerId,
    });
    const reqC = await joinRequestRepo.submitJoinRequest({
      clubId: clubC.clubId,
      userId: playerId,
    });

    const results = await Promise.allSettled([
      invitationRepo.acceptInvitation({
        invitationId: invA.id,
        userId: playerId,
      }),
      invitationRepo.acceptInvitation({
        invitationId: invB.id,
        userId: playerId,
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const activeMemberships = await prismaService.clubMembership.findMany({
      where: { userId: playerId, status: PrismaClubMembershipStatus.ACTIVE },
    });
    expect(activeMemberships).toHaveLength(1);

    const otherInv = await prismaService.clubInvitation.findUniqueOrThrow({
      where: {
        id:
          fulfilled[0].value.invitation.id === invA.id ? invB.id : invA.id,
      },
    });
    expect(otherInv.status).toBe(PrismaClubInvitationStatus.CANCELLED);

    const otherReq = await prismaService.clubJoinRequest.findUniqueOrThrow({
      where: { id: reqC.id },
    });
    expect(otherReq.status).toBe(PrismaClubJoinRequestStatus.CANCELLED);
  });

  it("serializes invitation acceptance racing a join-request approval across clubs without violating single-active-membership", async () => {
    const clubA = await seedClubWithManager("race_a");
    const clubB = await seedClubWithManager("race_b");
    const playerId = await seedUser("race_player");

    const invA = await invitationRepo.createInvitation({
      clubId: clubA.clubId,
      managerUserId: clubA.managerId,
      invitedUserId: playerId,
    });
    const reqB = await joinRequestRepo.submitJoinRequest({
      clubId: clubB.clubId,
      userId: playerId,
    });

    const results = await Promise.allSettled([
      invitationRepo.acceptInvitation({
        invitationId: invA.id,
        userId: playerId,
      }),
      joinRequestRepo.approveJoinRequest({
        clubId: clubB.clubId,
        requestId: reqB.id,
        managerUserId: clubB.managerId,
      }),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);

    const active = await prismaService.clubMembership.findMany({
      where: { userId: playerId, status: PrismaClubMembershipStatus.ACTIVE },
    });
    expect(active).toHaveLength(1);
  });

  it("allows at most one manager join-request approval for the same user across two clubs concurrently", async () => {
    const clubA = await seedClubWithManager("jr_a");
    const clubB = await seedClubWithManager("jr_b");
    const playerId = await seedUser("jr_player");

    const reqA = await joinRequestRepo.submitJoinRequest({
      clubId: clubA.clubId,
      userId: playerId,
    });
    const reqB = await joinRequestRepo.submitJoinRequest({
      clubId: clubB.clubId,
      userId: playerId,
    });

    const results = await Promise.allSettled([
      joinRequestRepo.approveJoinRequest({
        clubId: clubA.clubId,
        requestId: reqA.id,
        managerUserId: clubA.managerId,
      }),
      joinRequestRepo.approveJoinRequest({
        clubId: clubB.clubId,
        requestId: reqB.id,
        managerUserId: clubB.managerId,
      }),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
  });

  it("enforces REMOVED restriction against join requests while permitting re-invitation, and supports 7-day cooldown expiry", async () => {
    const club = await seedClubWithManager("rem");
    const playerId = await seedUser("rem_player");

    const req1 = await joinRequestRepo.submitJoinRequest({
      clubId: club.clubId,
      userId: playerId,
    });
    const rejected = await joinRequestRepo.rejectJoinRequest({
      clubId: club.clubId,
      requestId: req1.id,
      managerUserId: club.managerId,
    });
    expect(rejected.status).toBe(ClubJoinRequestStatus.REJECTED);

    // Move eligibleToRequestAt back in time so user can submit again and get approved
    await prismaService.clubJoinRequest.update({
      where: { id: req1.id },
      data: { eligibleToRequestAt: new Date("2020-01-01T00:00:00.000Z") },
    });

    const req2 = await joinRequestRepo.submitJoinRequest({
      clubId: club.clubId,
      userId: playerId,
    });
    await joinRequestRepo.approveJoinRequest({
      clubId: club.clubId,
      requestId: req2.id,
      managerUserId: club.managerId,
    });

    await expect(
      membershipRepo.leaveClubAtomic({
        clubId: club.clubId,
        userId: club.managerId,
      }),
    ).rejects.toThrow(ManagerCannotLeaveClubException);

    await expect(
      membershipRepo.removeClubMemberAtomic({
        clubId: club.clubId,
        managerUserId: club.managerId,
        targetUserId: club.managerId,
      }),
    ).rejects.toThrow(CannotRemoveSelfAsManagerException);

    const removed = await membershipRepo.removeClubMemberAtomic({
      clubId: club.clubId,
      managerUserId: club.managerId,
      targetUserId: playerId,
      removalReason: "Code of conduct",
    });
    expect(removed.status).toBe(ClubMembershipStatus.REMOVED);

    await expect(
      joinRequestRepo.submitJoinRequest({
        clubId: club.clubId,
        userId: playerId,
      }),
    ).rejects.toThrow(RemovedPlayerMustBeInvitedException);

    const reinvite = await invitationRepo.createInvitation({
      clubId: club.clubId,
      managerUserId: club.managerId,
      invitedUserId: playerId,
    });
    const accepted = await invitationRepo.acceptInvitation({
      invitationId: reinvite.id,
      userId: playerId,
    });
    expect(accepted.membership.status).toBe(ClubMembershipStatus.ACTIVE);
  });

  it("handles concurrent leave vs remove cleanly and preserves history rows", async () => {
    const club = await seedClubWithManager("lv_rm");
    const playerId = await seedUser("lv_rm_player");

    const inv = await invitationRepo.createInvitation({
      clubId: club.clubId,
      managerUserId: club.managerId,
      invitedUserId: playerId,
    });
    await invitationRepo.acceptInvitation({
      invitationId: inv.id,
      userId: playerId,
    });

    const results = await Promise.allSettled([
      membershipRepo.leaveClubAtomic({
        clubId: club.clubId,
        userId: playerId,
      }),
      membershipRepo.removeClubMemberAtomic({
        clubId: club.clubId,
        managerUserId: club.managerId,
        targetUserId: playerId,
        removalReason: "Concurrent removal",
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    if (rejected[0]?.status === "rejected") {
      expect(
        rejected[0].reason instanceof ActiveMembershipNotFoundException ||
          rejected[0].reason instanceof ActivePlayerMembershipNotFoundException,
      ).toBe(true);
    }

    const rows = await prismaService.clubMembership.findMany({
      where: { clubId: club.clubId, userId: playerId },
    });
    expect(rows).toHaveLength(1);
    expect([
      PrismaClubMembershipStatus.LEFT,
      PrismaClubMembershipStatus.REMOVED,
    ]).toContain(rows[0]?.status);
  });

  it("executes manager transfer demote-before-promote under partial unique manager index and prevents double-accept or accept-vs-cancel races", async () => {
    const club1 = await seedClubWithManager("tr1");
    const player1 = await seedUser("tr1_p");
    const inv1 = await invitationRepo.createInvitation({
      clubId: club1.clubId,
      managerUserId: club1.managerId,
      invitedUserId: player1,
    });
    await invitationRepo.acceptInvitation({
      invitationId: inv1.id,
      userId: player1,
    });

    const transfer1 = await transferRepo.initiateTransfer({
      clubId: club1.clubId,
      currentManagerId: club1.managerId,
      newManagerId: player1,
    });

    const doubleAccept = await Promise.allSettled([
      transferRepo.acceptTransfer({
        clubId: club1.clubId,
        transferId: transfer1.id,
        userId: player1,
      }),
      transferRepo.acceptTransfer({
        clubId: club1.clubId,
        transferId: transfer1.id,
        userId: player1,
      }),
    ]);

    expect(doubleAccept.filter((r) => r.status === "fulfilled")).toHaveLength(
      1,
    );
    expect(doubleAccept.filter((r) => r.status === "rejected")).toHaveLength(1);

    const activeAfter = await prismaService.clubMembership.findMany({
      where: {
        clubId: club1.clubId,
        status: PrismaClubMembershipStatus.ACTIVE,
      },
    });
    const oldMgr = activeAfter.find((m) => m.userId === club1.managerId);
    const newMgr = activeAfter.find((m) => m.userId === player1);
    expect(oldMgr?.role).toBe(PrismaClubMembershipRole.PLAYER);
    expect(newMgr?.role).toBe(PrismaClubMembershipRole.MANAGER);

    // Accept vs Cancel race
    const club2 = await seedClubWithManager("tr2");
    const player2 = await seedUser("tr2_p");
    const inv2 = await invitationRepo.createInvitation({
      clubId: club2.clubId,
      managerUserId: club2.managerId,
      invitedUserId: player2,
    });
    await invitationRepo.acceptInvitation({
      invitationId: inv2.id,
      userId: player2,
    });

    const transfer2 = await transferRepo.initiateTransfer({
      clubId: club2.clubId,
      currentManagerId: club2.managerId,
      newManagerId: player2,
    });

    const raceResults = await Promise.allSettled([
      transferRepo.acceptTransfer({
        clubId: club2.clubId,
        transferId: transfer2.id,
        userId: player2,
      }),
      transferRepo.cancelTransfer({
        clubId: club2.clubId,
        transferId: transfer2.id,
        managerUserId: club2.managerId,
      }),
    ]);
    expect(raceResults.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(raceResults.filter((r) => r.status === "rejected")).toHaveLength(1);
  });

  it("cancels pending transfer when proposed newManager leaves or is removed, while keeping transfer when unrelated player leaves", async () => {
    const club = await seedClubWithManager("dep");
    const proposedMgr = await seedUser("dep_prop");
    const otherPlayer = await seedUser("dep_other");

    for (const pid of [proposedMgr, otherPlayer]) {
      const inv = await invitationRepo.createInvitation({
        clubId: club.clubId,
        managerUserId: club.managerId,
        invitedUserId: pid,
      });
      await invitationRepo.acceptInvitation({
        invitationId: inv.id,
        userId: pid,
      });
    }

    const transfer = await transferRepo.initiateTransfer({
      clubId: club.clubId,
      currentManagerId: club.managerId,
      newManagerId: proposedMgr,
    });

    await membershipRepo.leaveClubAtomic({
      clubId: club.clubId,
      userId: otherPlayer,
    });
    const afterUnrelated =
      await prismaService.clubManagerTransfer.findUniqueOrThrow({
        where: { id: transfer.id },
      });
    expect(afterUnrelated.status).toBe(PrismaClubManagerTransferStatus.PENDING);

    await membershipRepo.leaveClubAtomic({
      clubId: club.clubId,
      userId: proposedMgr,
    });
    const afterProposedLeave =
      await prismaService.clubManagerTransfer.findUniqueOrThrow({
        where: { id: transfer.id },
      });
    expect(afterProposedLeave.status).toBe(
      PrismaClubManagerTransferStatus.CANCELLED,
    );

    // Re-invite proposedMgr, initiate another transfer, remove proposedMgr -> also cancels
    const invAgain = await invitationRepo.createInvitation({
      clubId: club.clubId,
      managerUserId: club.managerId,
      invitedUserId: proposedMgr,
    });
    await invitationRepo.acceptInvitation({
      invitationId: invAgain.id,
      userId: proposedMgr,
    });
    const transfer2 = await transferRepo.initiateTransfer({
      clubId: club.clubId,
      currentManagerId: club.managerId,
      newManagerId: proposedMgr,
    });
    await membershipRepo.removeClubMemberAtomic({
      clubId: club.clubId,
      managerUserId: club.managerId,
      targetUserId: proposedMgr,
      removalReason: "Left team planning",
    });

    const afterProposedRemove =
      await prismaService.clubManagerTransfer.findUniqueOrThrow({
        where: { id: transfer2.id },
      });
    expect(afterProposedRemove.status).toBe(
      PrismaClubManagerTransferStatus.CANCELLED,
    );
  });

  it("commits EXPIRED state on expired invitation and expired transfer rather than rolling back on throw", async () => {
    const club = await seedClubWithManager("exp");
    const player = await seedUser("exp_p");

    const inv = await invitationRepo.createInvitation({
      clubId: club.clubId,
      managerUserId: club.managerId,
      invitedUserId: player,
    });
    await prismaService.clubInvitation.update({
      where: { id: inv.id },
      data: {
        createdAt: new Date("2020-01-01T00:00:00.000Z"),
        expiresAt: new Date("2020-01-08T00:00:00.000Z"),
      },
    });

    await expect(
      invitationRepo.acceptInvitation({
        invitationId: inv.id,
        userId: player,
      }),
    ).rejects.toThrow(InvitationExpiredException);

    const invAfter = await prismaService.clubInvitation.findUniqueOrThrow({
      where: { id: inv.id },
    });
    expect(invAfter.status).toBe(ClubInvitationStatus.EXPIRED);
    expect(invAfter.respondedAt).not.toBeNull();

    // Active invitation -> accept -> initiate transfer -> expire -> accept throws + commits EXPIRED
    const inv2 = await invitationRepo.createInvitation({
      clubId: club.clubId,
      managerUserId: club.managerId,
      invitedUserId: player,
    });
    await invitationRepo.acceptInvitation({
      invitationId: inv2.id,
      userId: player,
    });

    const transfer = await transferRepo.initiateTransfer({
      clubId: club.clubId,
      currentManagerId: club.managerId,
      newManagerId: player,
    });
    await prismaService.clubManagerTransfer.update({
      where: { id: transfer.id },
      data: {
        requestedAt: new Date("2020-01-01T00:00:00.000Z"),
        expiresAt: new Date("2020-01-08T00:00:00.000Z"),
      },
    });

    await expect(
      transferRepo.acceptTransfer({
        clubId: club.clubId,
        transferId: transfer.id,
        userId: player,
      }),
    ).rejects.toThrow(TransferExpiredException);

    const transferAfter =
      await prismaService.clubManagerTransfer.findUniqueOrThrow({
        where: { id: transfer.id },
      });
    expect(transferAfter.status).toBe(ClubManagerTransferStatus.EXPIRED);
    expect(transferAfter.respondedAt).not.toBeNull();
  });

  it("revalidates blocks and eligibility when accepting manager transfer and loads active members with PlayerProfile positions", async () => {
    const club = await seedClubWithManager("mem_pos");
    const player = await seedUser("mem_pos_p");

    const posCode = `P${randomUUID().slice(0, 5).toUpperCase()}`;
    const pos = await prismaService.position.create({
      data: { name: `Pos ${posCode}`, code: posCode },
      select: { id: true },
    });
    createdPositionIds.add(pos.id);

    await prismaService.playerProfile.create({
      data: {
        userId: player,
        district: KeralaDistrict.Ernakulam,
        positions: {
          create: { positionId: pos.id, isPrimary: true },
        },
      },
    });

    const inv = await invitationRepo.createInvitation({
      clubId: club.clubId,
      managerUserId: club.managerId,
      invitedUserId: player,
    });
    await invitationRepo.acceptInvitation({
      invitationId: inv.id,
      userId: player,
    });

    const membersPage = await membershipRepo.listActiveClubMembers({
      clubId: club.clubId,
      page: 1,
      limit: 20,
    });
    expect(membersPage.items).toHaveLength(2);
    const playerItem = membersPage.items.find((i) => i.userId === player);
    expect(playerItem?.role).toBe(ClubMembershipRole.PLAYER);
    expect(playerItem?.positions).toEqual([
      {
        positionId: pos.id,
        name: `Pos ${posCode}`,
        code: posCode,
        isPrimary: true,
      },
    ]);

    const transfer = await transferRepo.initiateTransfer({
      clubId: club.clubId,
      currentManagerId: club.managerId,
      newManagerId: player,
    });

    // Insert mutual block after transfer initiation
    await prismaService.userBlock.create({
      data: {
        blockerUserId: player,
        blockedUserId: club.managerId,
      },
    });

    await expect(
      transferRepo.acceptTransfer({
        clubId: club.clubId,
        transferId: transfer.id,
        userId: player,
      }),
    ).rejects.toThrow(UserBlockRestrictedException);

    // Clear block then remove player externally to test InvalidTransferTargetException
    await prismaService.userBlock.deleteMany({
      where: { blockerUserId: player, blockedUserId: club.managerId },
    });
    await prismaService.clubMembership.updateMany({
      where: { clubId: club.clubId, userId: player },
      data: { status: PrismaClubMembershipStatus.LEFT, leftAt: new Date() },
    });

    await expect(
      transferRepo.acceptTransfer({
        clubId: club.clubId,
        transferId: transfer.id,
        userId: player,
      }),
    ).rejects.toThrow(InvalidTransferTargetException);
  });

  it("enforces INVITATION_EXPIRED on cancellation (both discovered and pre-persisted EXPIRED), UNAUTHORIZED_CLUB_ACTION on listSentInvitations, and blocks former manager from current transfer", async () => {
    const club = await seedClubWithManager("hard");
    const playerA = await seedUser("hard_pa");
    const playerB = await seedUser("hard_pb");
    const outsider = await seedUser("hard_out");

    await expect(
      invitationRepo.listSentInvitations({
        clubId: club.clubId,
        managerUserId: outsider,
        page: 1,
        limit: 20,
      }),
    ).rejects.toThrow(UnauthorizedClubActionException);

    // Path 1: cancelInvitation discovers expiry -> 409 INVITATION_EXPIRED + persists EXPIRED
    const inv1 = await invitationRepo.createInvitation({
      clubId: club.clubId,
      managerUserId: club.managerId,
      invitedUserId: playerA,
    });
    await prismaService.clubInvitation.update({
      where: { id: inv1.id },
      data: {
        createdAt: new Date("2020-01-01T00:00:00.000Z"),
        expiresAt: new Date("2020-01-08T00:00:00.000Z"),
      },
    });
    await expect(
      invitationRepo.cancelInvitation({
        invitationId: inv1.id,
        managerUserId: club.managerId,
      }),
    ).rejects.toThrow(InvitationExpiredException);
    const inv1After = await prismaService.clubInvitation.findUniqueOrThrow({
      where: { id: inv1.id },
    });
    expect(inv1After.status).toBe(PrismaClubInvitationStatus.EXPIRED);

    // Path 2: listSentInvitations persists EXPIRED first -> cancelInvitation still throws 409 INVITATION_EXPIRED
    const inv2 = await invitationRepo.createInvitation({
      clubId: club.clubId,
      managerUserId: club.managerId,
      invitedUserId: playerB,
    });
    await prismaService.clubInvitation.update({
      where: { id: inv2.id },
      data: {
        createdAt: new Date("2020-01-01T00:00:00.000Z"),
        expiresAt: new Date("2020-01-08T00:00:00.000Z"),
      },
    });
    await invitationRepo.listSentInvitations({
      clubId: club.clubId,
      managerUserId: club.managerId,
      page: 1,
      limit: 20,
    });
    const inv2Persisted = await prismaService.clubInvitation.findUniqueOrThrow({
      where: { id: inv2.id },
    });
    expect(inv2Persisted.status).toBe(PrismaClubInvitationStatus.EXPIRED);
    await expect(
      invitationRepo.cancelInvitation({
        invitationId: inv2.id,
        managerUserId: club.managerId,
      }),
    ).rejects.toThrow(InvitationExpiredException);

    // After manager transfer completion, former manager cannot view current transfer
    const invJoin = await invitationRepo.createInvitation({
      clubId: club.clubId,
      managerUserId: club.managerId,
      invitedUserId: playerA,
    });
    await invitationRepo.acceptInvitation({
      invitationId: invJoin.id,
      userId: playerA,
    });
    const tr = await transferRepo.initiateTransfer({
      clubId: club.clubId,
      currentManagerId: club.managerId,
      newManagerId: playerA,
    });
    await transferRepo.acceptTransfer({
      clubId: club.clubId,
      transferId: tr.id,
      userId: playerA,
    });

    await expect(
      transferRepo.findCurrentTransfer({
        clubId: club.clubId,
        requesterUserId: club.managerId,
      }),
    ).rejects.toThrow(ForbiddenActionException);
    const activeView = await transferRepo.findCurrentTransfer({
      clubId: club.clubId,
      requesterUserId: playerA,
    });
    expect(activeView.transfer.status).toBe(ClubManagerTransferStatus.ACCEPTED);
  });

  it("serializes concurrent duplicate invitation creation, duplicate join-request creation, and cross-workflow create races", async () => {
    const club = await seedClubWithManager("cc_cr");
    const userInv = await seedUser("cc_cr_inv");
    const userJr = await seedUser("cc_cr_jr");
    const userCross = await seedUser("cc_cr_cross");

    // 1. Concurrent duplicate invitation creation
    const invRace = await Promise.allSettled([
      invitationRepo.createInvitation({
        clubId: club.clubId,
        managerUserId: club.managerId,
        invitedUserId: userInv,
      }),
      invitationRepo.createInvitation({
        clubId: club.clubId,
        managerUserId: club.managerId,
        invitedUserId: userInv,
      }),
    ]);
    expect(invRace.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const invRejected = invRace.filter((r) => r.status === "rejected");
    expect(invRejected).toHaveLength(1);
    expect(invRejected[0].reason).toBeInstanceOf(
      DuplicatePendingInvitationException,
    );
    expect(
      await prismaService.clubInvitation.count({
        where: {
          clubId: club.clubId,
          invitedUserId: userInv,
          status: PrismaClubInvitationStatus.PENDING,
        },
      }),
    ).toBe(1);

    // 2. Concurrent duplicate join-request creation
    const jrRace = await Promise.allSettled([
      joinRequestRepo.submitJoinRequest({
        clubId: club.clubId,
        userId: userJr,
      }),
      joinRequestRepo.submitJoinRequest({
        clubId: club.clubId,
        userId: userJr,
      }),
    ]);
    expect(jrRace.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const jrRejected = jrRace.filter((r) => r.status === "rejected");
    expect(jrRejected).toHaveLength(1);
    expect(jrRejected[0].reason).toBeInstanceOf(
      DuplicatePendingJoinRequestException,
    );
    expect(
      await prismaService.clubJoinRequest.count({
        where: {
          clubId: club.clubId,
          userId: userJr,
          status: PrismaClubJoinRequestStatus.PENDING,
        },
      }),
    ).toBe(1);

    // 3. Invitation creation racing join-request creation for the same (club, user)
    const crossRace = await Promise.allSettled([
      invitationRepo.createInvitation({
        clubId: club.clubId,
        managerUserId: club.managerId,
        invitedUserId: userCross,
      }),
      joinRequestRepo.submitJoinRequest({
        clubId: club.clubId,
        userId: userCross,
      }),
    ]);
    expect(crossRace.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const crossRejected = crossRace.filter((r) => r.status === "rejected");
    expect(crossRejected).toHaveLength(1);
    expect(
      crossRejected[0].reason instanceof DuplicatePendingInvitationException ||
        crossRejected[0].reason instanceof DuplicatePendingJoinRequestException,
    ).toBe(true);

    const pendingInvCount = await prismaService.clubInvitation.count({
      where: {
        clubId: club.clubId,
        invitedUserId: userCross,
        status: PrismaClubInvitationStatus.PENDING,
      },
    });
    const pendingJrCount = await prismaService.clubJoinRequest.count({
      where: {
        clubId: club.clubId,
        userId: userCross,
        status: PrismaClubJoinRequestStatus.PENDING,
      },
    });
    expect(pendingInvCount + pendingJrCount).toBe(1);
  });

  it("serializes invitation cancellation racing accept/decline and join-request cancellation racing approve/reject", async () => {
    const club = await seedClubWithManager("cc_res");
    const uInvAcc = await seedUser("cc_inv_acc");
    const uInvDec = await seedUser("cc_inv_dec");
    const uJrApp = await seedUser("cc_jr_app");
    const uJrRej = await seedUser("cc_jr_rej");

    // 1. Invitation cancel racing accept
    const invAcc = await invitationRepo.createInvitation({
      clubId: club.clubId,
      managerUserId: club.managerId,
      invitedUserId: uInvAcc,
    });
    const invAccRace = await Promise.allSettled([
      invitationRepo.cancelInvitation({
        invitationId: invAcc.id,
        managerUserId: club.managerId,
      }),
      invitationRepo.acceptInvitation({
        invitationId: invAcc.id,
        userId: uInvAcc,
      }),
    ]);
    expect(invAccRace.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const invAccRej = invAccRace.filter((r) => r.status === "rejected");
    expect(invAccRej).toHaveLength(1);
    expect(invAccRej[0].reason).toBeInstanceOf(InvitationNotPendingException);

    const invAccFinal = await prismaService.clubInvitation.findUniqueOrThrow({
      where: { id: invAcc.id },
    });
    const invAccMemberships = await prismaService.clubMembership.findMany({
      where: { clubId: club.clubId, userId: uInvAcc },
    });
    if (invAccFinal.status === PrismaClubInvitationStatus.ACCEPTED) {
      expect(invAccMemberships).toHaveLength(1);
      expect(invAccMemberships[0]?.status).toBe(
        PrismaClubMembershipStatus.ACTIVE,
      );
    } else {
      expect(invAccFinal.status).toBe(PrismaClubInvitationStatus.CANCELLED);
      expect(invAccMemberships).toHaveLength(0);
    }

    // 2. Invitation cancel racing decline
    const invDec = await invitationRepo.createInvitation({
      clubId: club.clubId,
      managerUserId: club.managerId,
      invitedUserId: uInvDec,
    });
    const invDecRace = await Promise.allSettled([
      invitationRepo.cancelInvitation({
        invitationId: invDec.id,
        managerUserId: club.managerId,
      }),
      invitationRepo.declineInvitation({
        invitationId: invDec.id,
        userId: uInvDec,
      }),
    ]);
    expect(invDecRace.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const invDecRej = invDecRace.filter((r) => r.status === "rejected");
    expect(invDecRej).toHaveLength(1);
    expect(invDecRej[0].reason).toBeInstanceOf(InvitationNotPendingException);
    const invDecFinal = await prismaService.clubInvitation.findUniqueOrThrow({
      where: { id: invDec.id },
    });
    expect([
      PrismaClubInvitationStatus.CANCELLED,
      PrismaClubInvitationStatus.DECLINED,
    ]).toContain(invDecFinal.status);

    // 3. Join-request cancel racing approve
    const jrApp = await joinRequestRepo.submitJoinRequest({
      clubId: club.clubId,
      userId: uJrApp,
    });
    const jrAppRace = await Promise.allSettled([
      joinRequestRepo.cancelJoinRequest({
        requestId: jrApp.id,
        userId: uJrApp,
      }),
      joinRequestRepo.approveJoinRequest({
        clubId: club.clubId,
        requestId: jrApp.id,
        managerUserId: club.managerId,
      }),
    ]);
    expect(jrAppRace.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const jrAppRej = jrAppRace.filter((r) => r.status === "rejected");
    expect(jrAppRej).toHaveLength(1);
    expect(jrAppRej[0].reason).toBeInstanceOf(InvalidRequestStateException);

    const jrAppFinal = await prismaService.clubJoinRequest.findUniqueOrThrow({
      where: { id: jrApp.id },
    });
    const jrAppMemberships = await prismaService.clubMembership.findMany({
      where: { clubId: club.clubId, userId: uJrApp },
    });
    if (jrAppFinal.status === PrismaClubJoinRequestStatus.APPROVED) {
      expect(jrAppMemberships).toHaveLength(1);
      expect(jrAppMemberships[0]?.status).toBe(
        PrismaClubMembershipStatus.ACTIVE,
      );
    } else {
      expect(jrAppFinal.status).toBe(PrismaClubJoinRequestStatus.CANCELLED);
      expect(jrAppMemberships).toHaveLength(0);
    }

    // 4. Join-request cancel racing reject
    const jrRej = await joinRequestRepo.submitJoinRequest({
      clubId: club.clubId,
      userId: uJrRej,
    });
    const jrRejRace = await Promise.allSettled([
      joinRequestRepo.cancelJoinRequest({
        requestId: jrRej.id,
        userId: uJrRej,
      }),
      joinRequestRepo.rejectJoinRequest({
        clubId: club.clubId,
        requestId: jrRej.id,
        managerUserId: club.managerId,
      }),
    ]);
    expect(jrRejRace.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const jrRejRejected = jrRejRace.filter((r) => r.status === "rejected");
    expect(jrRejRejected).toHaveLength(1);
    expect(jrRejRejected[0].reason).toBeInstanceOf(
      InvalidRequestStateException,
    );

    const jrRejFinal = await prismaService.clubJoinRequest.findUniqueOrThrow({
      where: { id: jrRej.id },
    });
    expect([
      PrismaClubJoinRequestStatus.CANCELLED,
      PrismaClubJoinRequestStatus.REJECTED,
    ]).toContain(jrRejFinal.status);
    if (jrRejFinal.status === PrismaClubJoinRequestStatus.CANCELLED) {
      expect(jrRejFinal.eligibleToRequestAt).toBeNull();
    } else {
      expect(jrRejFinal.eligibleToRequestAt).not.toBeNull();
    }
  });

  it("resolves unique username to internal user UUID case-insensitively", async () => {
    const targetId = await seedUser("u_lookup");
    const targetProfile = await prismaService.userProfile.findUniqueOrThrow({
      where: { userId: targetId },
      select: { userName: true },
    });

    await expect(
      invitationRepo.resolveUserIdByUsername(
        `  ${targetProfile.userName.toUpperCase()}  `,
      ),
    ).resolves.toBe(targetId);

    await expect(
      invitationRepo.resolveUserIdByUsername("nonexistent_username_999"),
    ).resolves.toBeNull();
  });
});
