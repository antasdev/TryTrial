import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import {
  AccountStatus as PrismaAccountStatus,
  ClubInvitationStatus,
  ClubJoinRequestStatus,
  ClubManagerTransferStatus,
  ClubMembershipRole,
  ClubMembershipStatus,
  ClubStatus,
  ManagerApplicationStatus,
  UserRole as PrismaUserRole,
} from "../../generated/prisma/client";
import { PrismaService } from "../../src/infrastructure/database/prisma/prisma.service";
import { resolveSafePgTestEnv } from "../helpers/pg-test-env";

jest.setTimeout(30_000);

interface PgNameRow {
  name: string;
}

interface PgIndexRow {
  indexname: string;
  indexdef: string;
}

function extractPgErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

describe("Module 3 Database Foundation (Real PostgreSQL Integration)", () => {
  let prismaService: PrismaService;

  const createdUserIds = new Set<string>();
  const createdClubIds = new Set<string>();

  const uniqueToken = (prefix: string): string => {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
    return `pg_m3_${prefix}_${suffix}`.toLowerCase();
  };

  async function createTestUser(
    prefix: string,
    role: PrismaUserRole = PrismaUserRole.USER,
  ): Promise<{ userId: string; email: string; userName: string }> {
    const token = uniqueToken(prefix);
    const email = `${token}@example.com`;
    const userName = token.slice(0, 50);

    const user = await prismaService.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$test$m3hash",
          role,
          status: PrismaAccountStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
        select: { id: true },
      });

      await tx.userProfile.create({
        data: {
          userId: created.id,
          userName,
          displayName: `Module 3 ${prefix}`,
        },
      });

      return created;
    });

    createdUserIds.add(user.id);
    return { userId: user.id, email, userName };
  }

  async function createTestClub(
    createdBy: string,
    overrides?: Partial<{
      name: string;
      district: string;
      location: string;
      status: ClubStatus;
    }>,
  ) {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 8);
    const club = await prismaService.club.create({
      data: {
        name: overrides?.name ?? `Test Club ${suffix}`,
        district: overrides?.district ?? "Ernakulam",
        location: overrides?.location ?? "Kochi Stadium Road",
        createdBy,
        ...(overrides?.status !== undefined ? { status: overrides.status } : {}),
      },
    });
    createdClubIds.add(club.id);
    return club;
  }

  beforeAll(async () => {
    const { databaseTestUrl } = resolveSafePgTestEnv();
    const testConfig = {
      get: (key: string): string | undefined => {
        if (key === "NODE_ENV") return "test";
        if (key === "DATABASE_URL") return databaseTestUrl;
        return undefined;
      },
    } as unknown as ConfigService;

    prismaService = new PrismaService(testConfig);
    prismaService.onModuleInit();
    await prismaService.$queryRaw`SELECT 1`;
  });

  afterEach(async () => {
    const userIds = Array.from(createdUserIds);
    const clubIds = Array.from(createdClubIds);

    if (userIds.length === 0 && clubIds.length === 0) {
      return;
    }

    try {
      await prismaService.$transaction(async (tx) => {
        if (clubIds.length > 0 || userIds.length > 0) {
          await tx.clubManagerTransfer.deleteMany({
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

          await tx.clubJoinRequest.deleteMany({
            where: {
              OR: [
                ...(clubIds.length > 0 ? [{ clubId: { in: clubIds } }] : []),
                ...(userIds.length > 0
                  ? [
                      { userId: { in: userIds } },
                      { reviewedBy: { in: userIds } },
                    ]
                  : []),
              ],
            },
          });

          await tx.clubInvitation.deleteMany({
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

          await tx.clubMembership.deleteMany({
            where: {
              OR: [
                ...(clubIds.length > 0 ? [{ clubId: { in: clubIds } }] : []),
                ...(userIds.length > 0
                  ? [
                      { userId: { in: userIds } },
                      { removedBy: { in: userIds } },
                    ]
                  : []),
              ],
            },
          });

          await tx.managerApplication.deleteMany({
            where: {
              OR: [
                ...(clubIds.length > 0 ? [{ clubId: { in: clubIds } }] : []),
                ...(userIds.length > 0
                  ? [
                      { userId: { in: userIds } },
                      { reviewedBy: { in: userIds } },
                    ]
                  : []),
              ],
            },
          });
        }

        if (clubIds.length > 0) {
          await tx.club.deleteMany({
            where: { id: { in: clubIds } },
          });
        }

        if (userIds.length > 0) {
          await tx.club.deleteMany({
            where: { createdBy: { in: userIds } },
          });
          await tx.userProfile.deleteMany({
            where: { userId: { in: userIds } },
          });
          await tx.user.deleteMany({
            where: { id: { in: userIds } },
          });
        }
      });
    } finally {
      createdClubIds.clear();
      createdUserIds.clear();
    }
  });

  afterAll(async () => {
    await prismaService.onModuleDestroy();
  });

  describe("0. PostgreSQL Schema Catalog Verification", () => {
    it("verifies all Module 3 tables, enums, partial unique indexes, and CHECK constraints exist", async () => {
      const tables = await prismaService.$queryRaw<PgNameRow[]>`
        SELECT tablename::text AS name
        FROM pg_tables
        WHERE schemaname = 'public'
          AND tablename IN (
            'manager_applications',
            'clubs',
            'club_memberships',
            'club_invitations',
            'club_join_requests',
            'club_manager_transfers'
          )
      `;
      expect(tables.map((row) => row.name).sort()).toEqual([
        "club_invitations",
        "club_join_requests",
        "club_manager_transfers",
        "club_memberships",
        "clubs",
        "manager_applications",
      ]);

      const enums = await prismaService.$queryRaw<PgNameRow[]>`
        SELECT typname::text AS name
        FROM pg_type
        WHERE typtype = 'e'
          AND typname IN (
            'ManagerApplicationStatus',
            'ClubStatus',
            'ClubMembershipRole',
            'ClubMembershipStatus',
            'ClubInvitationStatus',
            'ClubJoinRequestStatus',
            'ClubManagerTransferStatus'
          )
      `;
      expect(enums.map((row) => row.name).sort()).toEqual([
        "ClubInvitationStatus",
        "ClubJoinRequestStatus",
        "ClubManagerTransferStatus",
        "ClubMembershipRole",
        "ClubMembershipStatus",
        "ClubStatus",
        "ManagerApplicationStatus",
      ]);

      const partialIndexes = await prismaService.$queryRaw<PgIndexRow[]>`
        SELECT indexname::text AS indexname, indexdef::text AS indexdef
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND indexname IN (
            'club_memberships_one_active_per_user_idx',
            'club_memberships_one_active_manager_per_club_idx',
            'manager_applications_one_pending_per_user_idx',
            'manager_applications_one_club_per_application_idx',
            'club_invitations_one_pending_per_club_user_idx',
            'club_join_requests_one_pending_per_club_user_idx',
            'club_manager_transfers_one_pending_per_club_idx'
          )
      `;
      expect(partialIndexes).toHaveLength(7);
      for (const index of partialIndexes) {
        expect(index.indexdef).toContain("CREATE UNIQUE INDEX");
        expect(index.indexdef).toContain("WHERE");
      }

      const checks = await prismaService.$queryRaw<PgNameRow[]>`
        SELECT conname::text AS name
        FROM pg_constraint
        WHERE contype = 'c'
          AND conname IN (
            'club_invitations_no_self_invite_chk',
            'club_invitations_expires_after_created_chk',
            'club_manager_transfers_no_self_transfer_chk',
            'club_manager_transfers_expires_after_requested_chk'
          )
      `;
      expect(checks.map((row) => row.name).sort()).toEqual([
        "club_invitations_expires_after_created_chk",
        "club_invitations_no_self_invite_chk",
        "club_manager_transfers_expires_after_requested_chk",
        "club_manager_transfers_no_self_transfer_chk",
      ]);
    });
  });

  describe("1 & 2. Club Creation & (name, district) Composite Uniqueness", () => {
    it("creates a club with manager application link and enforces (name, district) uniqueness even when INACTIVE", async () => {
      const applicant = await createTestUser("club-creator");
      const admin = await createTestUser("club-admin", PrismaUserRole.ADMIN);

      const app = await prismaService.managerApplication.create({
        data: {
          userId: applicant.userId,
          proofDocumentUrl: "private/manager-proofs/test/doc.pdf",
          proposedClubName: "Malabar Strikers FC",
          proposedLocation: "Beach Road",
          proposedDistrict: "Kozhikode",
          status: ManagerApplicationStatus.APPROVED,
          reviewedBy: admin.userId,
          reviewedAt: new Date(),
        },
      });

      const club = await createTestClub(applicant.userId, {
        name: "Malabar Strikers FC",
        district: "Kozhikode",
      });
      expect(club.status).toBe(ClubStatus.ACTIVE);

      const linked = await prismaService.managerApplication.update({
        where: { id: app.id },
        data: { clubId: club.id },
      });
      expect(linked.clubId).toBe(club.id);

      // Same name in a different district succeeds
      const secondDistrictClub = await createTestClub(applicant.userId, {
        name: "Malabar Strikers FC",
        district: "Ernakulam",
      });
      expect(secondDistrictClub.district).toBe("Ernakulam");

      // Duplicate (name, district) fails even when original club becomes INACTIVE
      await prismaService.club.update({
        where: { id: club.id },
        data: { status: ClubStatus.INACTIVE },
      });

      await expect(
        prismaService.club.create({
          data: {
            name: "Malabar Strikers FC",
            district: "Kozhikode",
            location: "Another Street",
            createdBy: applicant.userId,
          },
        }),
      ).rejects.toThrow();
    });
  });

  describe("3 & 4. ClubMembership Partial Unique Constraints & Concurrency", () => {
    it("enforces at most one ACTIVE membership per user across clubs, including concurrent inserts", async () => {
      const creator = await createTestUser("mship-creator");
      const player = await createTestUser("mship-player");
      const clubA = await createTestClub(creator.userId, {
        name: uniqueToken("club_a"),
        district: "Kozhikode",
      });
      const clubB = await createTestClub(creator.userId, {
        name: uniqueToken("club_b"),
        district: "Thrissur",
      });

      const firstMembership = await prismaService.clubMembership.create({
        data: {
          clubId: clubA.id,
          userId: player.userId,
          role: ClubMembershipRole.PLAYER,
          status: ClubMembershipStatus.ACTIVE,
        },
      });
      expect(firstMembership.status).toBe(ClubMembershipStatus.ACTIVE);

      // Sequential second ACTIVE membership fails via partial unique index
      let duplicateErr: unknown;
      try {
        await prismaService.clubMembership.create({
          data: {
            clubId: clubB.id,
            userId: player.userId,
            role: ClubMembershipRole.PLAYER,
            status: ClubMembershipStatus.ACTIVE,
          },
        });
      } catch (error) {
        duplicateErr = error;
      }
      expect(duplicateErr).toBeDefined();
      expect((duplicateErr as { code?: string }).code).toBe("P2002");
      expect(extractPgErrorMessage(duplicateErr)).toContain("user_id");

      // Marking previous membership LEFT allows joining clubB
      await prismaService.clubMembership.update({
        where: { id: firstMembership.id },
        data: {
          status: ClubMembershipStatus.LEFT,
          leftAt: new Date(),
        },
      });

      const concurrentUser = await createTestUser("mship-race");
      const results = await Promise.allSettled([
        prismaService.clubMembership.create({
          data: {
            clubId: clubA.id,
            userId: concurrentUser.userId,
            role: ClubMembershipRole.PLAYER,
            status: ClubMembershipStatus.ACTIVE,
          },
        }),
        prismaService.clubMembership.create({
          data: {
            clubId: clubB.id,
            userId: concurrentUser.userId,
            role: ClubMembershipRole.PLAYER,
            status: ClubMembershipStatus.ACTIVE,
          },
        }),
      ]);
      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
    });

    it("enforces at most one ACTIVE MANAGER per club while allowing multiple ACTIVE PLAYERs and concurrent guards", async () => {
      const manager1 = await createTestUser("mgr-1");
      const manager2 = await createTestUser("mgr-2");
      const player1 = await createTestUser("plr-1");
      const player2 = await createTestUser("plr-2");
      const club = await createTestClub(manager1.userId, {
        name: uniqueToken("mgr_club"),
        district: "Ernakulam",
      });

      const results = await Promise.allSettled([
        prismaService.clubMembership.create({
          data: {
            clubId: club.id,
            userId: manager1.userId,
            role: ClubMembershipRole.MANAGER,
            status: ClubMembershipStatus.ACTIVE,
          },
        }),
        prismaService.clubMembership.create({
          data: {
            clubId: club.id,
            userId: manager2.userId,
            role: ClubMembershipRole.MANAGER,
            status: ClubMembershipStatus.ACTIVE,
          },
        }),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);

      // Multiple ACTIVE PLAYER memberships in the same club succeed
      await prismaService.clubMembership.create({
        data: {
          clubId: club.id,
          userId: player1.userId,
          role: ClubMembershipRole.PLAYER,
          status: ClubMembershipStatus.ACTIVE,
        },
      });
      await prismaService.clubMembership.create({
        data: {
          clubId: club.id,
          userId: player2.userId,
          role: ClubMembershipRole.PLAYER,
          status: ClubMembershipStatus.ACTIVE,
        },
      });

      const activePlayers = await prismaService.clubMembership.count({
        where: {
          clubId: club.id,
          role: ClubMembershipRole.PLAYER,
          status: ClubMembershipStatus.ACTIVE,
        },
      });
      expect(activePlayers).toBe(2);
    });
  });

  describe("5. ManagerApplication Partial Unique Constraints", () => {
    it("enforces max one PENDING application per user and max one application per linked clubId", async () => {
      const applicant = await createTestUser("app-user");
      const otherApplicant = await createTestUser("app-other");

      const race = await Promise.allSettled([
        prismaService.managerApplication.create({
          data: {
            userId: applicant.userId,
            proofDocumentUrl: "private/manager-proofs/u1/a.pdf",
            proposedClubName: "Club One",
            proposedLocation: "Kochi",
            proposedDistrict: "Ernakulam",
            status: ManagerApplicationStatus.PENDING,
          },
        }),
        prismaService.managerApplication.create({
          data: {
            userId: applicant.userId,
            proofDocumentUrl: "private/manager-proofs/u1/b.pdf",
            proposedClubName: "Club Two",
            proposedLocation: "Calicut",
            proposedDistrict: "Kozhikode",
            status: ManagerApplicationStatus.PENDING,
          },
        }),
      ]);
      expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(race.filter((r) => r.status === "rejected")).toHaveLength(1);

      const pendingApp = (
        race.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<{
          id: string;
        }>
      ).value;

      // Once REJECTED, user can submit another PENDING application
      await prismaService.managerApplication.update({
        where: { id: pendingApp.id },
        data: {
          status: ManagerApplicationStatus.REJECTED,
          reviewedAt: new Date(),
          rejectionReason: "Incomplete document",
        },
      });

      const approvedApp = await prismaService.managerApplication.create({
        data: {
          userId: applicant.userId,
          proofDocumentUrl: "private/manager-proofs/u1/c.pdf",
          proposedClubName: "Club Three",
          proposedLocation: "Kochi",
          proposedDistrict: "Ernakulam",
          status: ManagerApplicationStatus.APPROVED,
        },
      });

      // Multiple unlinked (clubId = null) applications allowed, but linking two apps to same clubId fails
      const club = await createTestClub(applicant.userId, {
        name: uniqueToken("app_club"),
        district: "Ernakulam",
      });

      await prismaService.managerApplication.update({
        where: { id: approvedApp.id },
        data: { clubId: club.id },
      });

      let duplicateClubLinkErr: unknown;
      try {
        await prismaService.managerApplication.create({
          data: {
            userId: otherApplicant.userId,
            proofDocumentUrl: "private/manager-proofs/u2/a.pdf",
            proposedClubName: "Other Club",
            proposedLocation: "Kollam",
            proposedDistrict: "Kollam",
            status: ManagerApplicationStatus.APPROVED,
            clubId: club.id,
          },
        });
      } catch (error) {
        duplicateClubLinkErr = error;
      }
      expect(duplicateClubLinkErr).toBeDefined();
      expect((duplicateClubLinkErr as { code?: string }).code).toBe("P2002");
      expect(extractPgErrorMessage(duplicateClubLinkErr)).toContain("club_id");
    });
  });

  describe("6. ClubInvitation Partial Unique & CHECK Constraints", () => {
    it("enforces max one PENDING invitation per (club, user), allows re-invite after resolution, and blocks self-invites", async () => {
      const manager = await createTestUser("inv-mgr");
      const target = await createTestUser("inv-target");
      const club = await createTestClub(manager.userId);
      const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      const race = await Promise.allSettled([
        prismaService.clubInvitation.create({
          data: {
            clubId: club.id,
            invitedUserId: target.userId,
            invitedBy: manager.userId,
            expiresAt: future,
          },
        }),
        prismaService.clubInvitation.create({
          data: {
            clubId: club.id,
            invitedUserId: target.userId,
            invitedBy: manager.userId,
            expiresAt: future,
          },
        }),
      ]);
      expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(race.filter((r) => r.status === "rejected")).toHaveLength(1);

      const inv = (
        race.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<{
          id: string;
        }>
      ).value;

      await prismaService.clubInvitation.update({
        where: { id: inv.id },
        data: {
          status: ClubInvitationStatus.DECLINED,
          respondedAt: new Date(),
        },
      });

      const reinvite = await prismaService.clubInvitation.create({
        data: {
          clubId: club.id,
          invitedUserId: target.userId,
          invitedBy: manager.userId,
          expiresAt: future,
        },
      });
      expect(reinvite.status).toBe(ClubInvitationStatus.PENDING);

      // Self-invite rejected by CHECK constraint
      let selfInviteErr: unknown;
      try {
        await prismaService.clubInvitation.create({
          data: {
            clubId: club.id,
            invitedUserId: manager.userId,
            invitedBy: manager.userId,
            expiresAt: future,
          },
        });
      } catch (error) {
        selfInviteErr = error;
      }
      expect(selfInviteErr).toBeDefined();
      expect(extractPgErrorMessage(selfInviteErr)).toContain(
        "club_invitations_no_self_invite_chk",
      );
    });
  });

  describe("7. ClubJoinRequest Partial Unique Constraint", () => {
    it("enforces max one PENDING join request per (club, user) and allows re-request after REJECTED or CANCELLED", async () => {
      const manager = await createTestUser("jr-mgr");
      const requester = await createTestUser("jr-user");
      const club = await createTestClub(manager.userId);

      const race = await Promise.allSettled([
        prismaService.clubJoinRequest.create({
          data: {
            clubId: club.id,
            userId: requester.userId,
          },
        }),
        prismaService.clubJoinRequest.create({
          data: {
            clubId: club.id,
            userId: requester.userId,
          },
        }),
      ]);
      expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(race.filter((r) => r.status === "rejected")).toHaveLength(1);

      const req = (
        race.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<{
          id: string;
        }>
      ).value;

      await prismaService.clubJoinRequest.update({
        where: { id: req.id },
        data: { status: ClubJoinRequestStatus.CANCELLED },
      });

      const secondReq = await prismaService.clubJoinRequest.create({
        data: {
          clubId: club.id,
          userId: requester.userId,
        },
      });
      expect(secondReq.status).toBe(ClubJoinRequestStatus.PENDING);
    });
  });

  describe("8. ClubManagerTransfer Partial Unique & CHECK Constraints", () => {
    it("enforces max one PENDING transfer per club, allows another after resolution, and blocks self-transfer", async () => {
      const manager = await createTestUser("tr-mgr");
      const player1 = await createTestUser("tr-p1");
      const player2 = await createTestUser("tr-p2");
      const club = await createTestClub(manager.userId);
      const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      const race = await Promise.allSettled([
        prismaService.clubManagerTransfer.create({
          data: {
            clubId: club.id,
            currentManagerId: manager.userId,
            newManagerId: player1.userId,
            expiresAt: future,
          },
        }),
        prismaService.clubManagerTransfer.create({
          data: {
            clubId: club.id,
            currentManagerId: manager.userId,
            newManagerId: player2.userId,
            expiresAt: future,
          },
        }),
      ]);
      expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(race.filter((r) => r.status === "rejected")).toHaveLength(1);

      const transfer = (
        race.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<{
          id: string;
        }>
      ).value;

      await prismaService.clubManagerTransfer.update({
        where: { id: transfer.id },
        data: { status: ClubManagerTransferStatus.CANCELLED },
      });

      const nextTransfer = await prismaService.clubManagerTransfer.create({
        data: {
          clubId: club.id,
          currentManagerId: manager.userId,
          newManagerId: player2.userId,
          expiresAt: future,
        },
      });
      expect(nextTransfer.status).toBe(ClubManagerTransferStatus.PENDING);

      let selfTransferErr: unknown;
      try {
        await prismaService.clubManagerTransfer.create({
          data: {
            clubId: club.id,
            currentManagerId: manager.userId,
            newManagerId: manager.userId,
            status: ClubManagerTransferStatus.REJECTED,
            expiresAt: future,
          },
        });
      } catch (error) {
        selfTransferErr = error;
      }
      expect(selfTransferErr).toBeDefined();
      expect(extractPgErrorMessage(selfTransferErr)).toContain(
        "club_manager_transfers_no_self_transfer_chk",
      );
    });
  });

  describe("9 & 10. Historical Membership Retention & Referential Integrity", () => {
    it("retains LEFT/REMOVED membership history across rejoins and enforces onDelete Restrict / SetNull", async () => {
      const manager = await createTestUser("hist-mgr");
      const player = await createTestUser("hist-plr");
      const club = await createTestClub(manager.userId);

      // 1. Join -> LEFT -> Rejoin -> REMOVED -> Rejoin creates 3 preserved rows
      const m1 = await prismaService.clubMembership.create({
        data: {
          clubId: club.id,
          userId: player.userId,
          role: ClubMembershipRole.PLAYER,
          status: ClubMembershipStatus.ACTIVE,
        },
      });
      await prismaService.clubMembership.update({
        where: { id: m1.id },
        data: { status: ClubMembershipStatus.LEFT, leftAt: new Date() },
      });

      const m2 = await prismaService.clubMembership.create({
        data: {
          clubId: club.id,
          userId: player.userId,
          role: ClubMembershipRole.PLAYER,
          status: ClubMembershipStatus.ACTIVE,
        },
      });
      await prismaService.clubMembership.update({
        where: { id: m2.id },
        data: {
          status: ClubMembershipStatus.REMOVED,
          leftAt: new Date(),
          removedBy: manager.userId,
          removalReason: "Disciplinary rule breach",
        },
      });

      const m3 = await prismaService.clubMembership.create({
        data: {
          clubId: club.id,
          userId: player.userId,
          role: ClubMembershipRole.PLAYER,
          status: ClubMembershipStatus.ACTIVE,
        },
      });

      const history = await prismaService.clubMembership.findMany({
        where: { clubId: club.id, userId: player.userId },
        orderBy: { createdAt: "asc" },
      });
      expect(history).toHaveLength(3);
      expect(history.map((h) => h.status)).toEqual([
        ClubMembershipStatus.LEFT,
        ClubMembershipStatus.REMOVED,
        ClubMembershipStatus.ACTIVE,
      ]);
      expect(history[1]?.removedBy).toBe(manager.userId);
      expect(history[1]?.removalReason).toBe("Disciplinary rule breach");
      expect(history[2]?.id).toBe(m3.id);

      // Deleting a club with membership history is blocked by ON DELETE RESTRICT
      let deleteClubErr: unknown;
      try {
        await prismaService.club.delete({ where: { id: club.id } });
      } catch (error) {
        deleteClubErr = error;
      }
      expect(deleteClubErr).toBeDefined();
      expect(extractPgErrorMessage(deleteClubErr)).toMatch(/foreign key|23503/i);

      // Deleting a user with club history is blocked by ON DELETE RESTRICT
      let deleteUserErr: unknown;
      try {
        await prismaService.user.delete({ where: { id: player.userId } });
      } catch (error) {
        deleteUserErr = error;
      }
      expect(deleteUserErr).toBeDefined();
      expect(extractPgErrorMessage(deleteUserErr)).toMatch(/foreign key|23503/i);

      // Nullable remover/reviewer FK uses ON DELETE SET NULL when unblocked user is deleted
      const tempReviewer = await createTestUser("temp-reviewer");
      const req = await prismaService.clubJoinRequest.create({
        data: {
          clubId: club.id,
          userId: player.userId,
          status: ClubJoinRequestStatus.REJECTED,
          reviewedBy: tempReviewer.userId,
          reviewedAt: new Date(),
        },
      });
      await prismaService.userProfile.delete({
        where: { userId: tempReviewer.userId },
      });
      await prismaService.user.delete({ where: { id: tempReviewer.userId } });
      createdUserIds.delete(tempReviewer.userId);

      const refreshedReq = await prismaService.clubJoinRequest.findUnique({
        where: { id: req.id },
      });
      expect(refreshedReq?.reviewedBy).toBeNull();
    });
  });
});
