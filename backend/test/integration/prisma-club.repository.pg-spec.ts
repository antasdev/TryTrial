import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import {
  AccountStatus as PrismaAccountStatus,
  ClubMembershipRole as PrismaClubMembershipRole,
  ClubMembershipStatus as PrismaClubMembershipStatus,
  ManagerApplicationStatus as PrismaManagerApplicationStatus,
  UserRole as PrismaUserRole,
} from "../../generated/prisma/client";
import { ClubMembershipRole } from "../../src/domain/enums/club-membership-role.enum";
import { ClubMembershipStatus } from "../../src/domain/enums/club-membership-status.enum";
import { ClubStatus } from "../../src/domain/enums/club-status.enum";
import { KeralaDistrict } from "../../src/domain/enums/kerala-district.enum";
import {
  ClubHasActivePlayersException,
  ClubNameExistsInDistrictException,
  InvalidClubStateException,
  ManagerApprovalRequiredException,
  UnauthorizedClubActionException,
  UserAlreadyInClubException,
} from "../../src/domain/exceptions/domain.exception";
import { PrismaService } from "../../src/infrastructure/database/prisma/prisma.service";
import { PrismaClubRepository } from "../../src/infrastructure/repositories/prisma-club.repository";
import { resolveSafePgTestEnv } from "../helpers/pg-test-env";

jest.setTimeout(30_000);

describe("PrismaClubRepository (Real PostgreSQL Integration)", () => {
  let prismaService: PrismaService;
  let repository: PrismaClubRepository;

  const createdUserIds = new Set<string>();
  const createdClubIds = new Set<string>();

  const uniqueToken = (prefix: string): string => {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
    return `pg_club_${prefix}_${suffix}`.toLowerCase();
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
            displayName: `Club Test ${prefix}`,
          },
        },
      },
      select: { id: true },
    });
    createdUserIds.add(created.id);
    return created.id;
  }

  async function seedApplication(
    userId: string,
    status: PrismaManagerApplicationStatus = PrismaManagerApplicationStatus.APPROVED,
  ): Promise<string> {
    const app = await prismaService.managerApplication.create({
      data: {
        userId,
        proofDocumentUrl: `private/manager-proofs/${userId}/proof.pdf`,
        proposedClubName: uniqueToken("PropClub"),
        proposedLocation: "Kochi",
        proposedDistrict: KeralaDistrict.Ernakulam,
        status,
      },
      select: { id: true },
    });
    return app.id;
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
    repository = new PrismaClubRepository(prismaService);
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

  it("atomically creates club, MANAGER membership, links application, and rejects concurrent creation", async () => {
    const ownerId = await seedUser("creator");
    const appId = await seedApplication(ownerId);
    const clubName = uniqueToken("MalabarFC");

    const results = await Promise.allSettled([
      repository.createClubAtomic({
        userId: ownerId,
        applicationId: appId,
        name: clubName,
        description: "Grassroots club",
        logoUrl: null,
        coverImageUrl: null,
        location: "Calicut Beach",
        district: KeralaDistrict.Kozhikode,
        contactEmail: "club@example.com",
        contactPhone: "+919876543210",
      }),
      repository.createClubAtomic({
        userId: ownerId,
        applicationId: appId,
        name: `${clubName}-dup`,
        description: null,
        logoUrl: null,
        coverImageUrl: null,
        location: "Calicut Beach",
        district: KeralaDistrict.Kozhikode,
        contactEmail: null,
        contactPhone: null,
      }),
    ]);

    const fulfilled = results.filter(
      (
        r,
      ): r is PromiseFulfilledResult<
        Awaited<ReturnType<typeof repository.createClubAtomic>>
      > => r.status === "fulfilled",
    );
    const rejected = results.filter(
      (r): r is PromiseRejectedResult => r.status === "rejected",
    );

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toBeInstanceOf(UserAlreadyInClubException);

    const winner = fulfilled[0];
    if (!winner) {
      throw new Error("Expected one fulfilled club creation.");
    }
    const createdClub = winner.value.club;
    createdClubIds.add(createdClub.id);
    expect(winner.value.membership.role).toBe(ClubMembershipRole.MANAGER);
    expect(winner.value.membership.status).toBe(
      ClubMembershipStatus.ACTIVE,
    );

    const linkedApp = await prismaService.managerApplication.findUnique({
      where: { id: appId },
      select: { clubId: true },
    });
    expect(linkedApp?.clubId).toBe(createdClub.id);

    // Another user trying to reuse same applicationId fails
    const otherId = await seedUser("thief");
    await expect(
      repository.createClubAtomic({
        userId: otherId,
        applicationId: appId,
        name: uniqueToken("HijackFC"),
        description: null,
        logoUrl: null,
        coverImageUrl: null,
        location: "Kochi",
        district: KeralaDistrict.Ernakulam,
        contactEmail: null,
        contactPhone: null,
      }),
    ).rejects.toBeInstanceOf(ManagerApprovalRequiredException);
  });

  it("enforces (name, district) uniqueness across clubs, allows same name across districts, and reserves deactivated names", async () => {
    const userA = await seedUser("userA");
    const userB = await seedUser("userB");
    const userC = await seedUser("userC");
    const appA = await seedApplication(userA);
    const appB = await seedApplication(userB);
    const appC = await seedApplication(userC);
    const sharedName = uniqueToken("StrikersUnited");

    const clubA = await repository.createClubAtomic({
      userId: userA,
      applicationId: appA,
      name: sharedName,
      description: null,
      logoUrl: null,
      coverImageUrl: null,
      location: "Calicut",
      district: KeralaDistrict.Kozhikode,
      contactEmail: null,
      contactPhone: null,
    });
    createdClubIds.add(clubA.club.id);

    // Duplicate (name, district) rejected
    await expect(
      repository.createClubAtomic({
        userId: userB,
        applicationId: appB,
        name: sharedName,
        description: null,
        logoUrl: null,
        coverImageUrl: null,
        location: "Calicut Town",
        district: KeralaDistrict.Kozhikode,
        contactEmail: null,
        contactPhone: null,
      }),
    ).rejects.toBeInstanceOf(ClubNameExistsInDistrictException);

    // Same name in different district succeeds
    const clubB = await repository.createClubAtomic({
      userId: userB,
      applicationId: appB,
      name: sharedName,
      description: null,
      logoUrl: null,
      coverImageUrl: null,
      location: "Fort Kochi",
      district: KeralaDistrict.Ernakulam,
      contactEmail: null,
      contactPhone: null,
    });
    createdClubIds.add(clubB.club.id);

    // Deactivate clubA -> cancels pending items, transitions manager LEFT, preserves history & reserves (name, district)
    const invitedId = await seedUser("invited");
    const joinerId = await seedUser("joiner");
    await prismaService.clubInvitation.create({
      data: {
        clubId: clubA.club.id,
        invitedUserId: invitedId,
        invitedBy: userA,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });
    await prismaService.clubJoinRequest.create({
      data: {
        clubId: clubA.club.id,
        userId: joinerId,
      },
    });

    const deactivated = await repository.deactivateClubAtomic({
      clubId: clubA.club.id,
      userId: userA,
    });
    expect(deactivated).toEqual({
      clubId: clubA.club.id,
      status: "INACTIVE",
      managerMembershipStatus: "LEFT",
      cancelledInvitationsCount: 1,
      cancelledJoinRequestsCount: 1,
      cancelledManagerTransfersCount: 0,
      nameDistrictReserved: true,
    });

    // Deactivated club name remains reserved
    await expect(
      repository.createClubAtomic({
        userId: userC,
        applicationId: appC,
        name: sharedName,
        description: null,
        logoUrl: null,
        coverImageUrl: null,
        location: "Calicut South",
        district: KeralaDistrict.Kozhikode,
        contactEmail: null,
        contactPhone: null,
      }),
    ).rejects.toBeInstanceOf(ClubNameExistsInDistrictException);

    // Discovery excludes INACTIVE clubA while returning ACTIVE clubB
    const listRes = await repository.listActiveClubs({
      q: sharedName,
      page: 1,
      limit: 20,
      sortBy: "name",
      sortOrder: "asc",
    });
    expect(listRes.items.map((c) => c.id)).toEqual([clubB.club.id]);

    // Deactivated club detail shows status=INACTIVE and manager=null
    const inactiveDetail = await repository.findClubDetailById(clubA.club.id);
    expect(inactiveDetail?.status).toBe(ClubStatus.INACTIVE);
    expect(inactiveDetail?.manager).toBeNull();
  });

  it("enforces manager authorization on edits, blocks deactivation with active players, and rejects concurrent deactivation/edit races", async () => {
    const managerId = await seedUser("mgr");
    const playerId = await seedUser("player");
    const outsiderId = await seedUser("outsider");
    const appId = await seedApplication(managerId);

    const created = await repository.createClubAtomic({
      userId: managerId,
      applicationId: appId,
      name: uniqueToken("RoversFC"),
      description: "Initial desc",
      logoUrl: null,
      coverImageUrl: null,
      location: "Kollam",
      district: KeralaDistrict.Kollam,
      contactEmail: null,
      contactPhone: null,
    });
    createdClubIds.add(created.club.id);

    const playerMem = await prismaService.clubMembership.create({
      data: {
        clubId: created.club.id,
        userId: playerId,
        role: PrismaClubMembershipRole.PLAYER,
        status: PrismaClubMembershipStatus.ACTIVE,
      },
      select: { id: true },
    });

    // Outsider cannot edit or deactivate
    await expect(
      repository.updateClubOperationalFields({
        clubId: created.club.id,
        userId: outsiderId,
        location: "Hacked",
      }),
    ).rejects.toBeInstanceOf(UnauthorizedClubActionException);

    await expect(
      repository.deactivateClubAtomic({
        clubId: created.club.id,
        userId: outsiderId,
      }),
    ).rejects.toBeInstanceOf(UnauthorizedClubActionException);

    // Active player blocks deactivation (422)
    await expect(
      repository.deactivateClubAtomic({
        clubId: created.club.id,
        userId: managerId,
      }),
    ).rejects.toBeInstanceOf(ClubHasActivePlayersException);

    // Simulate player leaving
    await prismaService.clubMembership.update({
      where: { id: playerMem.id },
      data: {
        status: PrismaClubMembershipStatus.LEFT,
        leftAt: new Date(),
      },
    });

    // Manager updates location safely
    const edited = await repository.updateClubOperationalFields({
      clubId: created.club.id,
      userId: managerId,
      location: "Asramam Ground",
    });
    expect(edited.detail.location).toBe("Asramam Ground");

    // Concurrent deactivations -> strictly 1 succeeds, contender receives InvalidClubStateException
    const concurrentDeact = await Promise.allSettled([
      repository.deactivateClubAtomic({
        clubId: created.club.id,
        userId: managerId,
      }),
      repository.deactivateClubAtomic({
        clubId: created.club.id,
        userId: managerId,
      }),
    ]);

    const deactSuccess = concurrentDeact.filter(
      (
        r,
      ): r is PromiseFulfilledResult<
        Awaited<ReturnType<typeof repository.deactivateClubAtomic>>
      > => r.status === "fulfilled",
    );
    const deactFailed = concurrentDeact.filter(
      (r): r is PromiseRejectedResult => r.status === "rejected",
    );
    expect(deactSuccess).toHaveLength(1);
    expect(deactFailed).toHaveLength(1);
    expect(deactFailed[0]?.reason).toBeInstanceOf(InvalidClubStateException);

    // Former manager after deactivation cannot edit
    await expect(
      repository.updateClubOperationalFields({
        clubId: created.club.id,
        userId: managerId,
        location: "After close",
      }),
    ).rejects.toBeInstanceOf(UnauthorizedClubActionException);
  });
});
