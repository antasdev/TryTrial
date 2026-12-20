import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import {
  AccountStatus as PrismaAccountStatus,
  UserRole as PrismaUserRole,
} from "../../generated/prisma/client";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { AuthProvider } from "../../src/domain/enums/auth-provider.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import {
  AccountSuspendedException,
  EmailAlreadyRegisteredException,
  GoogleIdentityAlreadyLinkedException,
  UsernameTakenException,
} from "../../src/domain/exceptions/domain.exception";
import { PrismaService } from "../../src/infrastructure/database/prisma/prisma.service";
import { PrismaUserRepository } from "../../src/infrastructure/repositories/prisma-user.repository";
import { resolveSafePgTestEnv } from "../helpers/pg-test-env";

jest.setTimeout(30_000);

describe("PrismaUserRepository (Real PostgreSQL Integration)", () => {
  let prismaService: PrismaService;
  let repository: PrismaUserRepository;
  const createdUserIds = new Set<string>();
  const createdEmails = new Set<string>();
  const createdUserNames = new Set<string>();

  const uniqueEmail = (prefix: string): string => {
    const email = `pg-int-${prefix}-${randomUUID()}@example.com`.toLowerCase();
    createdEmails.add(email);
    return email;
  };

  const uniqueUserName = (prefix: string): string => {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
    const userName = `pg_${prefix}_${suffix}`.toLowerCase();
    createdUserNames.add(userName);
    return userName;
  };

  const trackUserId = (userId: string): string => {
    createdUserIds.add(userId);
    return userId;
  };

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
    repository = new PrismaUserRepository(prismaService);
  });

  afterEach(async () => {
    const emailList = Array.from(createdEmails);
    const userNameList = Array.from(createdUserNames);
    const idList = Array.from(createdUserIds);

    if (
      idList.length === 0 &&
      emailList.length === 0 &&
      userNameList.length === 0
    ) {
      return;
    }

    try {
      await prismaService.$transaction(async (tx) => {
        const matchedUsers = await tx.user.findMany({
          where: {
            OR: [
              ...(idList.length > 0 ? [{ id: { in: idList } }] : []),
              ...(emailList.length > 0 ? [{ email: { in: emailList } }] : []),
              ...(userNameList.length > 0
                ? [{ profile: { userName: { in: userNameList } } }]
                : []),
            ],
          },
          select: { id: true },
        });

        const targetIds = matchedUsers.map((row) => row.id);
        if (targetIds.length === 0) {
          return;
        }

        await tx.externalAuthIdentity.deleteMany({
          where: { userId: { in: targetIds } },
        });
        await tx.userProfile.deleteMany({
          where: { userId: { in: targetIds } },
        });
        await tx.user.deleteMany({
          where: { id: { in: targetIds } },
        });
      });
    } finally {
      createdUserIds.clear();
      createdEmails.clear();
      createdUserNames.clear();
    }
  });

  afterAll(async () => {
    if (prismaService) {
      await prismaService.onModuleDestroy();
    }
  });

  describe("1. Basic persistence", () => {
    it("creates pending user with profile, checks existence, maps sanitized UserEntity, and handles missing records", async () => {
      const email = uniqueEmail("basic");
      const userName = uniqueUserName("basic");
      const passwordHash = "$argon2id$v=19$m=65536,t=3,p=4$test$persistedhash";

      const created = await repository.createPendingUserWithProfile({
        email,
        passwordHash,
        userName,
        displayName: "Rahul Menon",
      });
      trackUserId(created.userId);

      expect(created).toEqual({
        userId: expect.any(String) as string,
        email,
        role: UserRole.USER,
        status: AccountStatus.PENDING_VERIFICATION,
        userName,
        displayName: "Rahul Menon",
      });

      await expect(repository.existsById(created.userId)).resolves.toBe(true);
      await expect(repository.existsByEmail(email)).resolves.toBe(true);
      await expect(repository.existsByUserName(userName)).resolves.toBe(true);

      const entity = await repository.findById(created.userId);
      expect(entity).not.toBeNull();
      expect(entity).toMatchObject({
        id: created.userId,
        email,
        role: UserRole.USER,
        status: AccountStatus.PENDING_VERIFICATION,
        emailVerifiedAt: null,
        blockedAt: null,
        profile: {
          userId: created.userId,
          userName,
          displayName: "Rahul Menon",
          showOnlineStatus: true,
        },
      });
      expect(entity && "passwordHash" in entity).toBe(false);
      expect(entity && "blockedBy" in entity).toBe(false);

      // Verify raw persisted row includes passwordHash in PostgreSQL
      const rawUser = await prismaService.user.findUnique({
        where: { id: created.userId },
      });
      expect(rawUser?.passwordHash).toBe(passwordHash);

      const missingId = randomUUID();
      await expect(repository.findById(missingId)).resolves.toBeNull();
      await expect(repository.existsById(missingId)).resolves.toBe(false);
      await expect(
        repository.existsByEmail(`missing-${randomUUID()}@example.com`),
      ).resolves.toBe(false);
      await expect(
        repository.existsByUserName(`missing_${randomUUID().slice(0, 8)}`),
      ).resolves.toBe(false);
    });
  });

  describe("2. Unique constraints and transaction rollback", () => {
    it("maps duplicate email P2002 to EmailAlreadyRegisteredException and rolls back profile creation", async () => {
      const existingEmail = uniqueEmail("dup-email");
      const existingUserName = uniqueUserName("dup_email_1");
      const unusedUserName = uniqueUserName("dup_email_orphan_check");

      const first = await repository.createPendingUserWithProfile({
        email: existingEmail,
        passwordHash: "$argon2id$hash1",
        userName: existingUserName,
        displayName: "First User",
      });
      trackUserId(first.userId);

      await expect(
        repository.createPendingUserWithProfile({
          email: existingEmail,
          passwordHash: "$argon2id$hash2",
          userName: unusedUserName,
          displayName: "Duplicate Email User",
        }),
      ).rejects.toBeInstanceOf(EmailAlreadyRegisteredException);

      // Transaction rollback ensured no orphaned profile was committed
      await expect(repository.existsByUserName(unusedUserName)).resolves.toBe(
        false,
      );
    });

    it("maps duplicate username P2002 to UsernameTakenException and rolls back user creation", async () => {
      const existingEmail = uniqueEmail("dup-uname-1");
      const unusedEmail = uniqueEmail("dup-uname-orphan-check");
      const existingUserName = uniqueUserName("dup_uname");

      const first = await repository.createPendingUserWithProfile({
        email: existingEmail,
        passwordHash: "$argon2id$hash1",
        userName: existingUserName,
        displayName: "First User",
      });
      trackUserId(first.userId);

      await expect(
        repository.createPendingUserWithProfile({
          email: unusedEmail,
          passwordHash: "$argon2id$hash2",
          userName: existingUserName,
          displayName: "Duplicate Username User",
        }),
      ).rejects.toBeInstanceOf(UsernameTakenException);

      // Transaction rollback ensured no orphaned user row was committed
      await expect(repository.existsByEmail(unusedEmail)).resolves.toBe(false);
    });
  });

  describe("3. User projections", () => {
    it("returns exact verification, login, session, and password-reset projections for password and Google users", async () => {
      const email = uniqueEmail("proj-pw");
      const userName = uniqueUserName("proj_pw");
      const passwordHash = "$argon2id$v=19$m=65536,t=3,p=4$proj$hash";

      const created = await repository.createPendingUserWithProfile({
        email,
        passwordHash,
        userName,
        displayName: "Projection Player",
      });
      trackUserId(created.userId);

      const verifiedAt = new Date("2026-12-15T10:00:00.000Z");
      await prismaService.user.update({
        where: { id: created.userId },
        data: {
          role: PrismaUserRole.ADMIN,
          status: PrismaAccountStatus.ACTIVE,
          emailVerifiedAt: verifiedAt,
        },
      });

      await expect(repository.findForVerificationByEmail(email)).resolves.toEqual(
        {
          userId: created.userId,
          email,
          displayName: "Projection Player",
          status: AccountStatus.ACTIVE,
          emailVerifiedAt: verifiedAt,
        },
      );
      await expect(
        repository.findForVerificationById(created.userId),
      ).resolves.toEqual({
        userId: created.userId,
        email,
        displayName: "Projection Player",
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: verifiedAt,
      });

      await expect(repository.findForLoginByEmail(email)).resolves.toEqual({
        userId: created.userId,
        email,
        passwordHash,
        role: UserRole.ADMIN,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: verifiedAt,
        erasureRequestedAt: null,
        erasureScheduledAt: null,
        erasureCompletedAt: null,
        userName,
        displayName: "Projection Player",
      });

      await expect(
        repository.findForSessionById(created.userId),
      ).resolves.toEqual({
        userId: created.userId,
        email,
        role: UserRole.ADMIN,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: verifiedAt,
      });

      await expect(
        repository.findForPasswordResetByEmail(email),
      ).resolves.toEqual({
        userId: created.userId,
        email,
        displayName: "Projection Player",
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: verifiedAt,
      });
      await expect(
        repository.findForPasswordResetById(created.userId),
      ).resolves.toEqual({
        userId: created.userId,
        email,
        displayName: "Projection Player",
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: verifiedAt,
      });

      // Google-only passwordless user returns passwordHash: null in findForLoginByEmail
      const googleEmail = uniqueEmail("proj-google");
      const googleUserName = uniqueUserName("proj_google");
      const googleResult = await repository.createGoogleUserWithProfile({
        email: googleEmail,
        provider: AuthProvider.GOOGLE,
        providerUserId: `google-sub-${randomUUID()}`,
        userNameCandidates: [googleUserName],
        displayName: "Google Player",
        emailVerifiedAt: verifiedAt,
      });
      trackUserId(googleResult.user.userId);

      const googleLoginRecord =
        await repository.findForLoginByEmail(googleEmail);
      expect(googleLoginRecord).toEqual({
        userId: googleResult.user.userId,
        email: googleEmail,
        passwordHash: null,
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: verifiedAt,
        erasureRequestedAt: null,
        erasureScheduledAt: null,
        erasureCompletedAt: null,
        userName: googleUserName,
        displayName: "Google Player",
      });

      // Missing records return null
      const missingId = randomUUID();
      const missingEmail = `missing-${randomUUID()}@example.com`;
      await expect(
        repository.findForVerificationByEmail(missingEmail),
      ).resolves.toBeNull();
      await expect(
        repository.findForVerificationById(missingId),
      ).resolves.toBeNull();
      await expect(
        repository.findForLoginByEmail(missingEmail),
      ).resolves.toBeNull();
      await expect(repository.findForSessionById(missingId)).resolves.toBeNull();
      await expect(
        repository.findForPasswordResetByEmail(missingEmail),
      ).resolves.toBeNull();
      await expect(
        repository.findForPasswordResetById(missingId),
      ).resolves.toBeNull();
    });
  });

  describe("4. Account activation", () => {
    it("activates pending user once, handles active/blocked/inactive/missing, and enforces atomic concurrency", async () => {
      const pendingEmail = uniqueEmail("act-pending");
      const pending = await repository.createPendingUserWithProfile({
        email: pendingEmail,
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("act_pending"),
        displayName: "Pending User",
      });
      trackUserId(pending.userId);

      const verifiedAt = new Date("2026-12-16T08:00:00.000Z");
      const activated = await repository.activatePendingUser(
        pending.userId,
        verifiedAt,
      );
      expect(activated).toEqual({
        status: "ACTIVATED",
        user: {
          userId: pending.userId,
          email: pendingEmail,
          status: AccountStatus.ACTIVE,
          emailVerifiedAt: verifiedAt,
        },
      });

      const secondOutcome = await repository.activatePendingUser(
        pending.userId,
        new Date("2026-12-16T09:00:00.000Z"),
      );
      expect(secondOutcome).toEqual({
        status: "ALREADY_ACTIVE",
        user: {
          userId: pending.userId,
          email: pendingEmail,
          status: AccountStatus.ACTIVE,
          emailVerifiedAt: verifiedAt,
        },
      });

      // Blocked user
      const blocked = await repository.createPendingUserWithProfile({
        email: uniqueEmail("act-blocked"),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("act_blocked"),
        displayName: "Blocked User",
      });
      trackUserId(blocked.userId);
      await prismaService.user.update({
        where: { id: blocked.userId },
        data: { status: PrismaAccountStatus.BLOCKED },
      });
      const blockedOutcome = await repository.activatePendingUser(
        blocked.userId,
        verifiedAt,
      );
      expect(blockedOutcome.status).toBe("BLOCKED");

      // Inactive user
      const inactive = await repository.createPendingUserWithProfile({
        email: uniqueEmail("act-inactive"),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("act_inactive"),
        displayName: "Inactive User",
      });
      trackUserId(inactive.userId);
      await prismaService.user.update({
        where: { id: inactive.userId },
        data: { status: PrismaAccountStatus.INACTIVE },
      });
      const inactiveOutcome = await repository.activatePendingUser(
        inactive.userId,
        verifiedAt,
      );
      expect(inactiveOutcome.status).toBe("INACTIVE");

      // Missing user
      await expect(
        repository.activatePendingUser(randomUUID(), verifiedAt),
      ).resolves.toEqual({ status: "NOT_FOUND" });

      // Concurrent activation: strictly one ACTIVATED, rest ALREADY_ACTIVE
      const concurrentUser = await repository.createPendingUserWithProfile({
        email: uniqueEmail("act-concurrent"),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("act_conc"),
        displayName: "Concurrent User",
      });
      trackUserId(concurrentUser.userId);

      const [resA, resB] = await Promise.all([
        repository.activatePendingUser(
          concurrentUser.userId,
          new Date("2026-12-16T10:00:00.000Z"),
        ),
        repository.activatePendingUser(
          concurrentUser.userId,
          new Date("2026-12-16T10:00:01.000Z"),
        ),
      ]);
      expect([resA.status, resB.status].sort()).toEqual([
        "ACTIVATED",
        "ALREADY_ACTIVE",
      ]);
    });
  });

  describe("5. Password updates", () => {
    it("updates passwordHash only for ACTIVE accounts and preserves hash on non-active accounts", async () => {
      const initialHash = "$argon2id$initial-hash";
      const newHash = "$argon2id$updated-hash";

      const activeEmail = uniqueEmail("pw-active");
      const activeUser = await repository.createPendingUserWithProfile({
        email: activeEmail,
        passwordHash: initialHash,
        userName: uniqueUserName("pw_active"),
        displayName: "Active PW User",
      });
      trackUserId(activeUser.userId);
      await repository.activatePendingUser(
        activeUser.userId,
        new Date("2026-12-16T08:00:00.000Z"),
      );

      await expect(
        repository.updatePasswordHash(activeUser.userId, newHash),
      ).resolves.toBe(true);
      const updatedLogin = await repository.findForLoginByEmail(activeEmail);
      expect(updatedLogin?.passwordHash).toBe(newHash);

      // Pending user rejected
      const pendingEmail = uniqueEmail("pw-pending");
      const pendingUser = await repository.createPendingUserWithProfile({
        email: pendingEmail,
        passwordHash: initialHash,
        userName: uniqueUserName("pw_pending"),
        displayName: "Pending PW User",
      });
      trackUserId(pendingUser.userId);
      await expect(
        repository.updatePasswordHash(pendingUser.userId, newHash),
      ).resolves.toBe(false);
      expect(
        (await repository.findForLoginByEmail(pendingEmail))?.passwordHash,
      ).toBe(initialHash);

      // Blocked user rejected
      const blockedEmail = uniqueEmail("pw-blocked");
      const blockedUser = await repository.createPendingUserWithProfile({
        email: blockedEmail,
        passwordHash: initialHash,
        userName: uniqueUserName("pw_blocked"),
        displayName: "Blocked PW User",
      });
      trackUserId(blockedUser.userId);
      await prismaService.user.update({
        where: { id: blockedUser.userId },
        data: { status: PrismaAccountStatus.BLOCKED },
      });
      await expect(
        repository.updatePasswordHash(blockedUser.userId, newHash),
      ).resolves.toBe(false);
      expect(
        (await repository.findForLoginByEmail(blockedEmail))?.passwordHash,
      ).toBe(initialHash);

      // Inactive user rejected
      const inactiveEmail = uniqueEmail("pw-inactive");
      const inactiveUser = await repository.createPendingUserWithProfile({
        email: inactiveEmail,
        passwordHash: initialHash,
        userName: uniqueUserName("pw_inactive"),
        displayName: "Inactive PW User",
      });
      trackUserId(inactiveUser.userId);
      await prismaService.user.update({
        where: { id: inactiveUser.userId },
        data: { status: PrismaAccountStatus.INACTIVE },
      });
      await expect(
        repository.updatePasswordHash(inactiveUser.userId, newHash),
      ).resolves.toBe(false);
      expect(
        (await repository.findForLoginByEmail(inactiveEmail))?.passwordHash,
      ).toBe(initialHash);

      // Missing user returns false
      await expect(
        repository.updatePasswordHash(randomUUID(), newHash),
      ).resolves.toBe(false);
    });
  });

  describe("6. Google authentication repository", () => {
    it("creates passwordless Google user, resolves username collisions, and finds by identity/email", async () => {
      const takenName1 = uniqueUserName("g_taken1");
      const takenName2 = uniqueUserName("g_taken2");
      const freeName = uniqueUserName("g_free");

      const blocker1 = await repository.createPendingUserWithProfile({
        email: uniqueEmail("g-blocker1"),
        passwordHash: "$argon2id$h1",
        userName: takenName1,
        displayName: "Blocker One",
      });
      const blocker2 = await repository.createPendingUserWithProfile({
        email: uniqueEmail("g-blocker2"),
        passwordHash: "$argon2id$h2",
        userName: takenName2,
        displayName: "Blocker Two",
      });
      trackUserId(blocker1.userId);
      trackUserId(blocker2.userId);

      const googleEmail = uniqueEmail("g-new");
      const googleSub = `google-sub-${randomUUID()}`;
      const verifiedAt = new Date("2026-12-17T12:00:00.000Z");

      const created = await repository.createGoogleUserWithProfile({
        email: googleEmail,
        provider: AuthProvider.GOOGLE,
        providerUserId: googleSub,
        userNameCandidates: [takenName1, takenName2, freeName],
        displayName: "Google Signup",
        emailVerifiedAt: verifiedAt,
      });
      trackUserId(created.user.userId);

      expect(created.createdNewUser).toBe(true);
      expect(created.promotedFromPending).toBe(false);
      expect(created.user).toEqual({
        userId: created.user.userId,
        email: googleEmail,
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: verifiedAt,
        erasureRequestedAt: null,
        erasureScheduledAt: null,
        erasureCompletedAt: null,
        userName: freeName,
        displayName: "Google Signup",
        linkedProviderUserId: googleSub,
      });

      const dbRow = await prismaService.user.findUnique({
        where: { id: created.user.userId },
        include: { externalAuthIdentities: true },
      });
      expect(dbRow?.passwordHash).toBeNull();
      expect(dbRow?.externalAuthIdentities).toHaveLength(1);
      expect(dbRow?.externalAuthIdentities[0]?.providerUserId).toBe(googleSub);

      await expect(
        repository.findByExternalIdentity(AuthProvider.GOOGLE, googleSub),
      ).resolves.toEqual(created.user);
      await expect(
        repository.findForGoogleAuthByEmail(AuthProvider.GOOGLE, googleEmail),
      ).resolves.toEqual(created.user);
      await expect(
        repository.findByExternalIdentity(
          AuthProvider.GOOGLE,
          `missing-${randomUUID()}`,
        ),
      ).resolves.toBeNull();
    });

    it("promotes pending user on linkExternalIdentity, clears passwordHash, preserves idempotency, and rejects conflicts/blocked", async () => {
      const pendingEmail = uniqueEmail("g-link-pending");
      const pendingUser = await repository.createPendingUserWithProfile({
        email: pendingEmail,
        passwordHash: "$argon2id$untrusted-pre-reg-hash",
        userName: uniqueUserName("g_link"),
        displayName: "Pending Link User",
      });
      trackUserId(pendingUser.userId);

      const googleSub = `google-sub-${randomUUID()}`;
      const verifiedAt = new Date("2026-12-17T13:00:00.000Z");

      const linked = await repository.linkExternalIdentity({
        userId: pendingUser.userId,
        provider: AuthProvider.GOOGLE,
        providerUserId: googleSub,
        emailVerifiedAt: verifiedAt,
      });

      expect(linked.promotedFromPending).toBe(true);
      expect(linked.user.status).toBe(AccountStatus.ACTIVE);
      expect(linked.user.emailVerifiedAt).toEqual(verifiedAt);
      expect(linked.user.linkedProviderUserId).toBe(googleSub);

      const postLinkLogin =
        await repository.findForLoginByEmail(pendingEmail);
      expect(postLinkLogin?.passwordHash).toBeNull();

      // Idempotent re-link with identical providerUserId succeeds
      const idempotent = await repository.linkExternalIdentity({
        userId: pendingUser.userId,
        provider: AuthProvider.GOOGLE,
        providerUserId: googleSub,
        emailVerifiedAt: new Date("2026-12-17T14:00:00.000Z"),
      });
      expect(idempotent.promotedFromPending).toBe(false);
      expect(idempotent.user.linkedProviderUserId).toBe(googleSub);

      // Conflicting providerUserId on same user fails safely
      await expect(
        repository.linkExternalIdentity({
          userId: pendingUser.userId,
          provider: AuthProvider.GOOGLE,
          providerUserId: `different-sub-${randomUUID()}`,
          emailVerifiedAt: verifiedAt,
        }),
      ).rejects.toBeInstanceOf(GoogleIdentityAlreadyLinkedException);

      // Blocked account cannot link external identity
      const blockedUser = await repository.createPendingUserWithProfile({
        email: uniqueEmail("g-blocked"),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("g_blocked"),
        displayName: "Blocked Google User",
      });
      trackUserId(blockedUser.userId);
      await prismaService.user.update({
        where: { id: blockedUser.userId },
        data: { status: PrismaAccountStatus.BLOCKED },
      });

      await expect(
        repository.linkExternalIdentity({
          userId: blockedUser.userId,
          provider: AuthProvider.GOOGLE,
          providerUserId: `blocked-sub-${randomUUID()}`,
          emailVerifiedAt: verifiedAt,
        }),
      ).rejects.toBeInstanceOf(AccountSuspendedException);

      const blockedIdentities =
        await prismaService.externalAuthIdentity.findMany({
          where: { userId: blockedUser.userId },
        });
      expect(blockedIdentities).toHaveLength(0);
    });
  });
});
