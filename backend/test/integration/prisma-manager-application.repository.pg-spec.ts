import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import {
  AccountStatus as PrismaAccountStatus,
  ClubMembershipRole,
  ClubMembershipStatus,
  ClubStatus,
  ManagerApplicationStatus as PrismaManagerApplicationStatus,
  UserRole as PrismaUserRole,
} from "../../generated/prisma/client";
import { KeralaDistrict } from "../../src/domain/enums/kerala-district.enum";
import { ManagerApplicationStatus } from "../../src/domain/enums/manager-application-status.enum";
import {
  AlreadyClubManagerException,
  InvalidApplicationStateException,
  ManagerApplicationCooldownException,
  ManagerApplicationPendingException,
} from "../../src/domain/exceptions/domain.exception";
import { PrismaService } from "../../src/infrastructure/database/prisma/prisma.service";
import { PrismaManagerApplicationRepository } from "../../src/infrastructure/repositories/prisma-manager-application.repository";
import { resolveSafePgTestEnv } from "../helpers/pg-test-env";

jest.setTimeout(30_000);

describe("PrismaManagerApplicationRepository (Real PostgreSQL Integration)", () => {
  let prismaService: PrismaService;
  let repository: PrismaManagerApplicationRepository;

  const createdUserIds = new Set<string>();
  const createdClubIds = new Set<string>();

  const uniqueToken = (prefix: string): string => {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
    return `pg_ma_${prefix}_${suffix}`.toLowerCase();
  };

  async function seedUser(
    prefix: string,
    role: PrismaUserRole = PrismaUserRole.USER,
    status: PrismaAccountStatus = PrismaAccountStatus.ACTIVE,
  ): Promise<string> {
    const token = uniqueToken(prefix);
    const created = await prismaService.user.create({
      data: {
        email: `${token}@example.com`,
        passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$test$hash",
        role,
        status,
        emailVerifiedAt: new Date("2026-12-20T00:00:00.000Z"),
        profile: {
          create: {
            userName: token,
            displayName: `Manager Test ${prefix}`,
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
    repository = new PrismaManagerApplicationRepository(prismaService);
  });

  afterEach(async () => {
    const userIds = Array.from(createdUserIds);
    const clubIds = Array.from(createdClubIds);

    if (userIds.length > 0 || clubIds.length > 0) {
      await prismaService.clubMembership.deleteMany({
        where: {
          OR: [
            ...(userIds.length > 0 ? [{ userId: { in: userIds } }] : []),
            ...(clubIds.length > 0 ? [{ clubId: { in: clubIds } }] : []),
          ],
        },
      });
      await prismaService.managerApplication.deleteMany({
        where: {
          OR: [
            ...(userIds.length > 0
              ? [
                  { userId: { in: userIds } },
                  { reviewedBy: { in: userIds } },
                ]
              : []),
            ...(clubIds.length > 0 ? [{ clubId: { in: clubIds } }] : []),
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

  it("enforces pending uniqueness under concurrent submissions and blocks active club managers", async () => {
    const applicantId = await seedUser("conc_sub");

    const results = await Promise.allSettled([
      repository.createApplicationAtomic({
        userId: applicantId,
        reason: "First submission",
        proofDocumentUrl: `private/manager-proofs/${applicantId}/proof-a.pdf`,
        proposedClubName: uniqueToken("Strikers"),
        proposedDescription: null,
        proposedLocation: "Calicut Beach",
        proposedDistrict: KeralaDistrict.Kozhikode,
        proposedContactEmail: null,
        proposedContactPhone: null,
        proposedLogoUrl: null,
        proposedCoverImageUrl: null,
      }),
      repository.createApplicationAtomic({
        userId: applicantId,
        reason: "Concurrent submission",
        proofDocumentUrl: `private/manager-proofs/${applicantId}/proof-b.pdf`,
        proposedClubName: uniqueToken("United"),
        proposedDescription: null,
        proposedLocation: "Calicut Beach",
        proposedDistrict: KeralaDistrict.Kozhikode,
        proposedContactEmail: null,
        proposedContactPhone: null,
        proposedLogoUrl: null,
        proposedCoverImageUrl: null,
      }),
    ]);

    const fulfilled = results.filter(
      (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof repository.createApplicationAtomic>>> =>
        r.status === "fulfilled",
    );
    const rejected = results.filter(
      (r): r is PromiseRejectedResult => r.status === "rejected",
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toBeInstanceOf(
      ManagerApplicationPendingException,
    );

    const existingMgrId = await seedUser("active_mgr");
    const club = await prismaService.club.create({
      data: {
        name: uniqueToken("ExistingFC"),
        location: "Kochi",
        district: KeralaDistrict.Ernakulam,
        createdBy: existingMgrId,
        status: ClubStatus.ACTIVE,
      },
      select: { id: true },
    });
    createdClubIds.add(club.id);

    await prismaService.clubMembership.create({
      data: {
        clubId: club.id,
        userId: existingMgrId,
        role: ClubMembershipRole.MANAGER,
        status: ClubMembershipStatus.ACTIVE,
      },
    });

    await expect(
      repository.assertSubmissionEligible(existingMgrId),
    ).rejects.toBeInstanceOf(AlreadyClubManagerException);
  });

  it("enforces 30-day rejection cooldown and preserves application history on later reapplication", async () => {
    const applicantId = await seedUser("cooldown");
    const adminId = await seedUser("admin_cd", PrismaUserRole.ADMIN);

    const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const first = await prismaService.managerApplication.create({
      data: {
        userId: applicantId,
        proofDocumentUrl: `private/manager-proofs/${applicantId}/old.pdf`,
        proposedClubName: uniqueToken("OldClub"),
        proposedLocation: "Thrissur",
        proposedDistrict: KeralaDistrict.Thrissur,
        status: PrismaManagerApplicationStatus.REJECTED,
        reviewedBy: adminId,
        reviewedAt: fiveDaysAgo,
        rejectionReason: "Expired document",
      },
      select: { id: true },
    });

    await expect(
      repository.assertSubmissionEligible(applicantId),
    ).rejects.toBeInstanceOf(ManagerApplicationCooldownException);

    // Move reviewedAt older than 30 days and confirm reapplication succeeds while preserving old row
    const thirtyOneDaysAgo = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
    await prismaService.managerApplication.update({
      where: { id: first.id },
      data: { reviewedAt: thirtyOneDaysAgo },
    });

    const reapplied = await repository.createApplicationAtomic({
      userId: applicantId,
      reason: "Fresh valid document",
      proofDocumentUrl: `private/manager-proofs/${applicantId}/new.pdf`,
      proposedClubName: uniqueToken("NewClub"),
      proposedDescription: "Renewed application",
      proposedLocation: "Thrissur Round",
      proposedDistrict: KeralaDistrict.Thrissur,
      proposedContactEmail: "new@example.com",
      proposedContactPhone: "+919876543210",
      proposedLogoUrl: null,
      proposedCoverImageUrl: null,
    });

    const history = await repository.listByUserId(applicantId);
    expect(history).toHaveLength(2);
    expect(history[0]?.id).toBe(reapplied.id);
    expect(history[1]?.id).toBe(first.id);
    expect(history[1]?.status).toBe(ManagerApplicationStatus.REJECTED);
  });

  it("handles concurrent admin approve/reject transitions atomically without creating clubs or memberships", async () => {
    const applicantId = await seedUser("conc_rev");
    const adminAId = await seedUser("admin_a", PrismaUserRole.ADMIN);
    const adminBId = await seedUser("admin_b", PrismaUserRole.ADMIN);

    const created = await repository.createApplicationAtomic({
      userId: applicantId,
      reason: "Youth club founder",
      proofDocumentUrl: `private/manager-proofs/${applicantId}/proof.pdf`,
      proposedClubName: uniqueToken("ConcurrentFC"),
      proposedDescription: null,
      proposedLocation: "Kottayam",
      proposedDistrict: KeralaDistrict.Kottayam,
      proposedContactEmail: null,
      proposedContactPhone: null,
      proposedLogoUrl: null,
      proposedCoverImageUrl: null,
    });

    // Verify admin queue search and detail retrieval prior to decision
    const listed = await repository.listForAdmin({
      status: ManagerApplicationStatus.PENDING,
      q: "ConcurrentFC".toLowerCase(),
      page: 1,
      limit: 20,
      sortOrder: "asc",
    });
    expect(listed.items.some((item) => item.id === created.id)).toBe(true);

    const detail = await repository.findAdminDetailById(created.id);
    expect(detail?.applicant.userId).toBe(applicantId);
    expect("passwordHash" in (detail?.applicant ?? {})).toBe(false);

    // Concurrent approve vs reject by two admins -> strictly 1 winner
    const decisions = await Promise.allSettled([
      repository.approveApplication({
        applicationId: created.id,
        adminUserId: adminAId,
      }),
      repository.rejectApplication({
        applicationId: created.id,
        adminUserId: adminBId,
        rejectionReason: "Concurrent rejection",
      }),
    ]);

    const winners = decisions.filter(
      (d): d is PromiseFulfilledResult<Awaited<ReturnType<typeof repository.approveApplication>>> =>
        d.status === "fulfilled",
    );
    const losers = decisions.filter(
      (d): d is PromiseRejectedResult => d.status === "rejected",
    );
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);
    expect(losers[0]?.reason).toBeInstanceOf(
      InvalidApplicationStateException,
    );

    // Phase 3C must not create Club or ClubMembership records upon approval
    const clubsForUser = await prismaService.club.count({
      where: { createdBy: applicantId },
    });
    const membershipsForUser = await prismaService.clubMembership.count({
      where: { userId: applicantId },
    });
    expect(clubsForUser).toBe(0);
    expect(membershipsForUser).toBe(0);
  });
});
