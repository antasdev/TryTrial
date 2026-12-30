import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import {
  AccountStatus as PrismaAccountStatus,
  ManagerApplicationStatus as PrismaManagerApplicationStatus,
  UserRole as PrismaUserRole,
} from "../../generated/prisma/client";
import { ClubMembershipRole } from "../../src/domain/enums/club-membership-role.enum";
import { KeralaDistrict } from "../../src/domain/enums/kerala-district.enum";
import {
  InvalidTransferTargetException,
  SoleClubManagerAccountLifecycleException,
} from "../../src/domain/exceptions/domain.exception";
import { PrismaService } from "../../src/infrastructure/database/prisma/prisma.service";
import { PrismaClubInvitationRepository } from "../../src/infrastructure/repositories/prisma-club-invitation.repository";
import { PrismaClubManagerTransferRepository } from "../../src/infrastructure/repositories/prisma-club-manager-transfer.repository";
import { PrismaClubMembershipRepository } from "../../src/infrastructure/repositories/prisma-club-membership.repository";
import { PrismaClubRepository } from "../../src/infrastructure/repositories/prisma-club.repository";
import { PrismaPlayerProfileRepository } from "../../src/infrastructure/repositories/prisma-player-profile.repository";
import { PrismaUserRepository } from "../../src/infrastructure/repositories/prisma-user.repository";
import { resolveSafePgTestEnv } from "../helpers/pg-test-env";

jest.setTimeout(60_000);

describe("Phase 3F Existing Module Integration (Real PostgreSQL)", () => {
  let prismaService: PrismaService;
  let userRepo: PrismaUserRepository;
  let playerProfileRepo: PrismaPlayerProfileRepository;
  let clubRepo: PrismaClubRepository;
  let invitationRepo: PrismaClubInvitationRepository;
  let membershipRepo: PrismaClubMembershipRepository;
  let transferRepo: PrismaClubManagerTransferRepository;

  const createdUserIds = new Set<string>();
  const createdClubIds = new Set<string>();

  const uniqueToken = (prefix: string): string => {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
    return `pg_3f_${prefix}_${suffix}`.toLowerCase();
  };

  async function seedUser(prefix: string): Promise<{
    userId: string;
    email: string;
  }> {
    const token = uniqueToken(prefix);
    const email = `${token}@example.com`;
    const created = await prismaService.user.create({
      data: {
        email,
        passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$test$hash",
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-20T00:00:00.000Z"),
        profile: {
          create: {
            userName: token,
            displayName: `Phase3F ${prefix}`,
          },
        },
      },
      select: { id: true },
    });
    createdUserIds.add(created.id);
    return { userId: created.id, email };
  }

  async function seedClub(
    managerId: string,
    prefix: string,
  ): Promise<{ clubId: string; clubName: string }> {
    const app = await prismaService.managerApplication.create({
      data: {
        userId: managerId,
        proofDocumentUrl: `private/manager-proofs/${managerId}/proof.pdf`,
        proposedClubName: uniqueToken(`${prefix}_prop`),
        proposedLocation: "Kochi",
        proposedDistrict: KeralaDistrict.Ernakulam,
        status: PrismaManagerApplicationStatus.APPROVED,
      },
      select: { id: true },
    });

    const clubName = uniqueToken(`${prefix}_club`);
    const { club } = await clubRepo.createClubAtomic({
      userId: managerId,
      applicationId: app.id,
      name: clubName,
      description: "Integration Club",
      logoUrl: null,
      coverImageUrl: null,
      location: "Kochi",
      district: KeralaDistrict.Ernakulam,
      contactEmail: null,
      contactPhone: null,
    });
    createdClubIds.add(club.id);
    return { clubId: club.id, clubName };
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

    userRepo = new PrismaUserRepository(prismaService);
    playerProfileRepo = new PrismaPlayerProfileRepository(prismaService);
    clubRepo = new PrismaClubRepository(prismaService);
    invitationRepo = new PrismaClubInvitationRepository(prismaService);
    membershipRepo = new PrismaClubMembershipRepository(prismaService);
    transferRepo = new PrismaClubManagerTransferRepository(prismaService);
  });

  afterEach(async () => {
    const userIds = Array.from(createdUserIds);
    const clubIds = Array.from(createdClubIds);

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

  it("derives hasPlayerProfile, activeClubMembership, currentClub, clubId discovery, and same-club hidden visibility from live ClubMembership", async () => {
    const mgr = await seedUser("mgr");
    const p1 = await seedUser("p1");
    const outsider = await seedUser("out");

    const beforeLogin = await userRepo.findForLoginByEmail(p1.email);
    expect(beforeLogin?.hasPlayerProfile).toBe(false);
    expect(beforeLogin?.activeClubMembership).toBeNull();

    await playerProfileRepo.createProfile({
      userId: p1.userId,
      experienceYears: 4,
      district: KeralaDistrict.Ernakulam,
      isDiscoverable: false,
      positions: [],
      skillIds: [],
    });

    await playerProfileRepo.createProfile({
      userId: mgr.userId,
      experienceYears: 7,
      district: KeralaDistrict.Ernakulam,
      isDiscoverable: true,
      positions: [],
      skillIds: [],
    });

    const club = await seedClub(mgr.userId, "alpha");
    const inv = await invitationRepo.createInvitation({
      clubId: club.clubId,
      managerUserId: mgr.userId,
      invitedUserId: p1.userId,
    });
    await invitationRepo.acceptInvitation({
      invitationId: inv.id,
      userId: p1.userId,
    });

    // Auth user projections reflect live PlayerProfile + ClubMembership
    const p1Current = await userRepo.findById(p1.userId);
    expect(p1Current?.hasPlayerProfile).toBe(true);
    expect(p1Current?.activeClubMembership).toMatchObject({
      clubId: club.clubId,
      clubName: club.clubName,
      role: ClubMembershipRole.PLAYER,
    });

    const p1Login = await userRepo.findForLoginByEmail(p1.email);
    expect(p1Login?.hasPlayerProfile).toBe(true);
    expect(p1Login?.activeClubMembership?.clubId).toBe(club.clubId);

    // Own player profile reflects active club
    const ownProfile = await playerProfileRepo.findOwnProfileByUserId(p1.userId);
    expect(ownProfile?.currentClub).toMatchObject({
      clubId: club.clubId,
      clubName: club.clubName,
      role: ClubMembershipRole.PLAYER,
    });

    // Hidden profile is visible to same-club teammate (mgr) but NOT to outsider
    const teammateView = await playerProfileRepo.findPublicPlayerProfile({
      requesterUserId: mgr.userId,
      targetUserId: p1.userId,
    });
    expect(teammateView?.userId).toBe(p1.userId);
    expect(teammateView?.currentClub?.clubId).toBe(club.clubId);

    const outsiderView = await playerProfileRepo.findPublicPlayerProfile({
      requesterUserId: outsider.userId,
      targetUserId: p1.userId,
    });
    expect(outsiderView).toBeNull();

    // UserBlock overrides even same-club teammate access
    await prismaService.userBlock.create({
      data: { blockerUserId: p1.userId, blockedUserId: mgr.userId },
    });
    const blockedTeammateView = await playerProfileRepo.findPublicPlayerProfile({
      requesterUserId: mgr.userId,
      targetUserId: p1.userId,
    });
    expect(blockedTeammateView).toBeNull();
    await prismaService.userBlock.deleteMany({
      where: { blockerUserId: p1.userId, blockedUserId: mgr.userId },
    });

    // Discovery clubId filter returns active discoverable members of club
    await playerProfileRepo.updateVisibilityByUserId(p1.userId, true);
    const discovered = await playerProfileRepo.discoverPlayers({
      requesterUserId: outsider.userId,
      clubId: club.clubId,
      page: 1,
      limit: 20,
    });
    expect(discovered.items.map((i) => i.userId).sort()).toEqual(
      [mgr.userId, p1.userId].sort(),
    );
    expect(
      discovered.items.find((i) => i.userId === p1.userId)?.currentClub?.clubId,
    ).toBe(club.clubId);

    // After p1 leaves, currentClub becomes null & clubId filter excludes p1
    await membershipRepo.leaveClubAtomic({
      clubId: club.clubId,
      userId: p1.userId,
    });
    const afterLeaveOwn = await playerProfileRepo.findOwnProfileByUserId(
      p1.userId,
    );
    expect(afterLeaveOwn?.currentClub).toBeNull();

    const afterLeaveDisc = await playerProfileRepo.discoverPlayers({
      requesterUserId: outsider.userId,
      clubId: club.clubId,
      page: 1,
      limit: 20,
    });
    expect(afterLeaveDisc.items.map((i) => i.userId)).toEqual([mgr.userId]);
  });

  it("blocks sole active club manager from deactivation/erasure and allows after transfer or club deactivation", async () => {
    const mgr = await seedUser("sole_mgr");
    const player = await seedUser("sole_plr");
    const club = await seedClub(mgr.userId, "sole");

    const inv = await invitationRepo.createInvitation({
      clubId: club.clubId,
      managerUserId: mgr.userId,
      invitedUserId: player.userId,
    });
    await invitationRepo.acceptInvitation({
      invitationId: inv.id,
      userId: player.userId,
    });

    // Sole manager blocked from both deactivation and erasure request
    await expect(userRepo.deactivateOwnAccount(mgr.userId)).rejects.toThrow(
      SoleClubManagerAccountLifecycleException,
    );
    await expect(
      userRepo.requestAccountErasure({
        userId: mgr.userId,
        requestedAt: new Date(),
        scheduledAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      }),
    ).rejects.toThrow(SoleClubManagerAccountLifecycleException);

    // Transfer manager to player -> former manager can deactivate, new manager is blocked
    const tr = await transferRepo.initiateTransfer({
      clubId: club.clubId,
      currentManagerId: mgr.userId,
      newManagerId: player.userId,
    });
    await transferRepo.acceptTransfer({
      clubId: club.clubId,
      transferId: tr.id,
      userId: player.userId,
    });

    await expect(userRepo.deactivateOwnAccount(player.userId)).rejects.toThrow(
      SoleClubManagerAccountLifecycleException,
    );

    const mgrDeactivated = await userRepo.deactivateOwnAccount(mgr.userId);
    expect(mgrDeactivated.status).toBe(PrismaAccountStatus.INACTIVE);

    // New manager removes self's remaining players? No other players (mgr is INACTIVE player; remove them first)
    await membershipRepo.removeClubMemberAtomic({
      clubId: club.clubId,
      managerUserId: player.userId,
      targetUserId: mgr.userId,
    });

    // Deactivate club -> former new manager can now request erasure
    await clubRepo.deactivateClubAtomic({
      clubId: club.clubId,
      userId: player.userId,
    });
    const erasureRes = await userRepo.requestAccountErasure({
      userId: player.userId,
      requestedAt: new Date(),
      scheduledAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    });
    expect(erasureRes.status).toBe(PrismaAccountStatus.INACTIVE);
  });

  it("serializes concurrent account deactivation against manager transfer acceptance without invalid club ownership", async () => {
    const mgr = await seedUser("race_mgr");
    const player = await seedUser("race_plr");
    const club = await seedClub(mgr.userId, "race");

    const inv = await invitationRepo.createInvitation({
      clubId: club.clubId,
      managerUserId: mgr.userId,
      invitedUserId: player.userId,
    });
    await invitationRepo.acceptInvitation({
      invitationId: inv.id,
      userId: player.userId,
    });

    const tr = await transferRepo.initiateTransfer({
      clubId: club.clubId,
      currentManagerId: mgr.userId,
      newManagerId: player.userId,
    });

    const results = await Promise.allSettled([
      userRepo.deactivateOwnAccount(player.userId),
      transferRepo.acceptTransfer({
        clubId: club.clubId,
        transferId: tr.id,
        userId: player.userId,
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const activeManager = await prismaService.clubMembership.findFirstOrThrow({
      where: {
        clubId: club.clubId,
        role: ClubMembershipRole.MANAGER,
        status: "ACTIVE",
      },
      include: { user: { select: { status: true } } },
    });
    // The active manager MUST remain ACTIVE (never INACTIVE)
    expect(activeManager.user.status).toBe(PrismaAccountStatus.ACTIVE);

    if (rejected[0]?.status === "rejected") {
      expect(
        rejected[0].reason instanceof InvalidTransferTargetException ||
          rejected[0].reason instanceof SoleClubManagerAccountLifecycleException,
      ).toBe(true);
    }
  });
});
