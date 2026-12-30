import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import {
  AccountStatus as PrismaAccountStatus,
  ClubMembershipRole,
  ClubMembershipStatus,
  ClubStatus,
  ManagerApplicationStatus,
} from "../../generated/prisma/client";
import { PrismaService } from "../../src/infrastructure/database/prisma/prisma.service";
import { PrismaUploadAuthorizationRepository } from "../../src/infrastructure/repositories/prisma-upload-authorization.repository";
import { resolveSafePgTestEnv } from "../helpers/pg-test-env";

jest.setTimeout(30_000);

describe("PrismaUploadAuthorizationRepository (Real PostgreSQL Integration)", () => {
  let prismaService: PrismaService;
  let repository: PrismaUploadAuthorizationRepository;

  const createdUserIds = new Set<string>();
  const createdClubIds = new Set<string>();

  const uniqueToken = (prefix: string): string => {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
    return `pg_uauth_${prefix}_${suffix}`.toLowerCase();
  };

  async function seedUser(
    prefix: string,
    status: PrismaAccountStatus = PrismaAccountStatus.ACTIVE,
  ): Promise<string> {
    const token = uniqueToken(prefix);
    const created = await prismaService.user.create({
      data: {
        email: `${token}@example.com`,
        passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$test$hash",
        status,
        emailVerifiedAt: new Date("2026-12-20T00:00:00.000Z"),
        profile: {
          create: {
            userName: token,
            displayName: `Test ${prefix}`,
          },
        },
      },
      select: { id: true },
    });
    createdUserIds.add(created.id);
    return created.id;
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
    repository = new PrismaUploadAuthorizationRepository(prismaService);
  });

  afterEach(async () => {
    if (createdUserIds.size > 0) {
      await prismaService.clubMembership.deleteMany({
        where: { userId: { in: Array.from(createdUserIds) } },
      });
      await prismaService.managerApplication.deleteMany({
        where: { userId: { in: Array.from(createdUserIds) } },
      });
    }

    if (createdClubIds.size > 0) {
      await prismaService.club.deleteMany({
        where: { id: { in: Array.from(createdClubIds) } },
      });
      createdClubIds.clear();
    }

    if (createdUserIds.size > 0) {
      await prismaService.userProfile.deleteMany({
        where: { userId: { in: Array.from(createdUserIds) } },
      });
      await prismaService.user.deleteMany({
        where: { id: { in: Array.from(createdUserIds) } },
      });
      createdUserIds.clear();
    }
  });

  afterAll(async () => {
    await prismaService.$disconnect();
  });

  it("checks manager-proof eligibility against User.status, pending applications, and active manager memberships", async () => {
    const eligibleUserId = await seedUser("eligible");
    const blockedUserId = await seedUser("blocked", PrismaAccountStatus.BLOCKED);
    const pendingApplicantId = await seedUser("pending");

    await prismaService.managerApplication.create({
      data: {
        userId: pendingApplicantId,
        proofDocumentUrl: `private/manager-proofs/${pendingApplicantId}/existing.pdf`,
        proposedClubName: uniqueToken("club"),
        proposedLocation: "Kochi",
        proposedDistrict: "Ernakulam",
        status: ManagerApplicationStatus.PENDING,
      },
    });

    await expect(
      repository.isUserEligibleForManagerApplication(eligibleUserId),
    ).resolves.toBe(true);
    await expect(
      repository.isUserEligibleForManagerApplication(blockedUserId),
    ).resolves.toBe(false);
    await expect(
      repository.isUserEligibleForManagerApplication(pendingApplicantId),
    ).resolves.toBe(false);
    await expect(
      repository.isUserEligibleForManagerApplication(randomUUID()),
    ).resolves.toBe(false);
  });

  it("authorizes CLUB_LOGO/CLUB_COVER_IMAGE only for active MANAGER of the target club or unlinked APPROVED applicant", async () => {
    const managerId = await seedUser("mgr");
    const memberId = await seedUser("member");
    const approvedApplicantId = await seedUser("approved");
    const outsiderId = await seedUser("outsider");

    const club = await prismaService.club.create({
      data: {
        name: uniqueToken("fc"),
        location: "Kozhikode",
        district: "Kozhikode",
        createdBy: managerId,
        status: ClubStatus.ACTIVE,
      },
      select: { id: true },
    });
    createdClubIds.add(club.id);

    await prismaService.clubMembership.createMany({
      data: [
        {
          clubId: club.id,
          userId: managerId,
          role: ClubMembershipRole.MANAGER,
          status: ClubMembershipStatus.ACTIVE,
        },
        {
          clubId: club.id,
          userId: memberId,
          role: ClubMembershipRole.PLAYER,
          status: ClubMembershipStatus.ACTIVE,
        },
      ],
    });

    await prismaService.managerApplication.create({
      data: {
        userId: approvedApplicantId,
        proofDocumentUrl: `private/manager-proofs/${approvedApplicantId}/approved.pdf`,
        proposedClubName: uniqueToken("approvedfc"),
        proposedLocation: "Thrissur",
        proposedDistrict: "Thrissur",
        status: ManagerApplicationStatus.APPROVED,
      },
    });

    // Active MANAGER of target club -> allowed for clubId
    await expect(
      repository.canUserUploadClubMedia(managerId, club.id),
    ).resolves.toBe(true);
    // Plain MEMBER or outsider -> rejected
    await expect(
      repository.canUserUploadClubMedia(memberId, club.id),
    ).resolves.toBe(false);
    await expect(
      repository.canUserUploadClubMedia(outsiderId, club.id),
    ).resolves.toBe(false);
    await expect(
      repository.canUserUploadClubMedia(outsiderId),
    ).resolves.toBe(false);
    // Approved applicant without a clubId -> allowed to upload new club logo/cover
    await expect(
      repository.canUserUploadClubMedia(approvedApplicantId),
    ).resolves.toBe(true);
    // Approved applicant trying to upload for another clubId -> rejected
    await expect(
      repository.canUserUploadClubMedia(approvedApplicantId, club.id),
    ).resolves.toBe(false);
  });
});
