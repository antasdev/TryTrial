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
  AccessTokenUnauthorizedException,
  AccountErasurePendingException,
  AccountInactiveException,
  AccountNotVerifiedException,
  AccountSuspendedException,
  EmailAlreadyRegisteredException,
  ErasureCancellationExpiredException,
  ForbiddenActionException,
  GoogleIdentityAlreadyLinkedException,
  InvalidAccountStateException,
  ResourceNotFoundException,
  UsernameTakenException,
  VerificationTokenInvalidException,
} from "../../src/domain/exceptions/domain.exception";
import { PrismaService } from "../../src/infrastructure/database/prisma/prisma.service";
import { PrismaAdminUserRepository } from "../../src/infrastructure/repositories/prisma-admin-user.repository";
import { PrismaUserRepository } from "../../src/infrastructure/repositories/prisma-user.repository";
import { resolveSafePgTestEnv } from "../helpers/pg-test-env";

jest.setTimeout(30_000);

describe("PrismaUserRepository (Real PostgreSQL Integration)", () => {
  let prismaService: PrismaService;
  let repository: PrismaUserRepository;
  let adminUserRepository: PrismaAdminUserRepository;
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
    adminUserRepository = new PrismaAdminUserRepository(prismaService);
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
        await tx.playerProfile.deleteMany({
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
        hasPlayerProfile: false,
        activeClubMembership: null,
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
        hasPlayerProfile: false,
        activeClubMembership: null,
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

  describe("findOwnProfileByUserId", () => {
    it("reads populated and nullable own profile fields cleanly from PostgreSQL", async () => {
      const userName = uniqueUserName("own_prof");
      const created = await repository.createPendingUserWithProfile({
        email: uniqueEmail("own-prof"),
        passwordHash: "$argon2id$hash",
        userName,
        displayName: "Own Profile User",
      });
      trackUserId(created.userId);

      const initial = await repository.findOwnProfileByUserId(created.userId);
      expect(initial).toMatchObject({
        userId: created.userId,
        userName,
        displayName: "Own Profile User",
        phoneNo: null,
        dateOfBirth: null,
        profileImage: null,
        bio: null,
        location: null,
        showOnlineStatus: true,
        lastSeenAt: null,
      });

      const dob = new Date("2002-07-19T00:00:00.000Z");
      const lastSeenAt = new Date("2026-12-20T10:15:00.000Z");
      await prismaService.userProfile.update({
        where: { userId: created.userId },
        data: {
          phoneNo: "+919876543210",
          dateOfBirth: dob,
          bio: "Wingback",
          location: "Thrissur, Kerala",
          showOnlineStatus: false,
          lastSeenAt,
        },
      });

      const updated = await repository.findOwnProfileByUserId(created.userId);
      expect(updated).toMatchObject({
        userId: created.userId,
        userName,
        displayName: "Own Profile User",
        phoneNo: "+919876543210",
        dateOfBirth: dob,
        bio: "Wingback",
        location: "Thrissur, Kerala",
        showOnlineStatus: false,
        lastSeenAt,
      });

      await expect(
        repository.findOwnProfileByUserId(randomUUID()),
      ).resolves.toBeNull();
    });
  });

  describe("updateOwnProfileByUserId", () => {
    it("updates partial fields, clears nullables, keeps unchanged username, and rejects conflicts in PostgreSQL", async () => {
      const userNameA = uniqueUserName("upd_a");
      const userNameB = uniqueUserName("upd_b");

      const userA = await repository.createPendingUserWithProfile({
        email: uniqueEmail("upd-a"),
        passwordHash: "$argon2id$hash",
        userName: userNameA,
        displayName: "User A",
      });
      trackUserId(userA.userId);

      const userB = await repository.createPendingUserWithProfile({
        email: uniqueEmail("upd-b"),
        passwordHash: "$argon2id$hash",
        userName: userNameB,
        displayName: "User B",
      });
      trackUserId(userB.userId);

      const dob = new Date("2001-05-14T00:00:00.000Z");
      const updated = await repository.updateOwnProfileByUserId(userA.userId, {
        displayName: "User A Updated",
        phoneNo: "+919876543210",
        dateOfBirth: dob,
        bio: "Center back",
        location: "Kochi",
        showOnlineStatus: false,
      });

      expect(updated).toMatchObject({
        userId: userA.userId,
        userName: userNameA,
        displayName: "User A Updated",
        phoneNo: "+919876543210",
        dateOfBirth: dob,
        bio: "Center back",
        location: "Kochi",
        showOnlineStatus: false,
      });

      // Unchanged own username + partial clear preserves untouched fields
      const cleared = await repository.updateOwnProfileByUserId(userA.userId, {
        userName: userNameA,
        bio: null,
        dateOfBirth: null,
      });
      expect(cleared).toMatchObject({
        userName: userNameA,
        displayName: "User A Updated",
        phoneNo: "+919876543210",
        dateOfBirth: null,
        bio: null,
        location: "Kochi",
        showOnlineStatus: false,
      });

      await expect(
        repository.updateOwnProfileByUserId(userA.userId, {
          userName: userNameB,
        }),
      ).rejects.toBeInstanceOf(UsernameTakenException);

      await expect(
        repository.updateOwnProfileByUserId(randomUUID(), { bio: "Missing" }),
      ).resolves.toBeNull();
    });
  });

  describe("updateOwnProfileImageByUserId", () => {
    it("atomically stores new profileImage key, returns previous value on replacement, and returns null for missing user", async () => {
      const user = await repository.createPendingUserWithProfile({
        email: uniqueEmail("img"),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("img"),
        displayName: "Image User",
      });
      trackUserId(user.userId);

      const firstKey = `public/users/${user.userId}/first-avatar.webp`;
      const secondKey = `public/users/${user.userId}/second-avatar.png`;

      const initialResult = await repository.updateOwnProfileImageByUserId(
        user.userId,
        firstKey,
      );
      expect(initialResult).not.toBeNull();
      expect(initialResult?.previousProfileImage).toBeNull();
      expect(initialResult?.profile.profileImage).toBe(firstKey);

      const replacedResult = await repository.updateOwnProfileImageByUserId(
        user.userId,
        secondKey,
      );
      expect(replacedResult).not.toBeNull();
      expect(replacedResult?.previousProfileImage).toBe(firstKey);
      expect(replacedResult?.profile.profileImage).toBe(secondKey);

      const persisted = await repository.findOwnProfileByUserId(user.userId);
      expect(persisted?.profileImage).toBe(secondKey);

      await expect(
        repository.updateOwnProfileImageByUserId(randomUUID(), firstKey),
      ).resolves.toBeNull();

      const keyA = `public/users/${user.userId}/concurrent-a.webp`;
      const keyB = `public/users/${user.userId}/concurrent-b.webp`;
      const [resA, resB] = await Promise.all([
        repository.updateOwnProfileImageByUserId(user.userId, keyA),
        repository.updateOwnProfileImageByUserId(user.userId, keyB),
      ]);
      const finalProfile = await repository.findOwnProfileByUserId(user.userId);
      expect([keyA, keyB]).toContain(finalProfile?.profileImage);
      const returnedPrevious = [
        resA?.previousProfileImage,
        resB?.previousProfileImage,
      ].sort();
      const nonFinalKey = finalProfile?.profileImage === keyA ? keyB : keyA;
      expect(returnedPrevious).toEqual([nonFinalKey, secondKey].sort());
    });
  });

  describe("deactivateOwnAccount", () => {
    it("transitions verified ACTIVE user to INACTIVE while preserving audit fields and enforces status & concurrency guards", async () => {
      const verifiedAt = new Date("2026-12-10T08:05:00.000Z");
      const activeUser = await repository.createPendingUserWithProfile({
        email: uniqueEmail("deact-active"),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("deact_active"),
        displayName: "Active User",
      });
      trackUserId(activeUser.userId);
      await repository.activatePendingUser(activeUser.userId, verifiedAt);

      // Concurrent deactivation: strictly one succeeds and one rejects with AccountInactiveException
      const [attempt1, attempt2] = await Promise.allSettled([
        repository.deactivateOwnAccount(activeUser.userId),
        repository.deactivateOwnAccount(activeUser.userId),
      ]);

      const fulfilled = [attempt1, attempt2].filter(
        (r) => r.status === "fulfilled",
      );
      const rejected = [attempt1, attempt2].filter(
        (r): r is PromiseRejectedResult => r.status === "rejected",
      );

      expect(fulfilled).toHaveLength(1);
      expect(fulfilled[0]?.value).toEqual({
        userId: activeUser.userId,
        status: AccountStatus.INACTIVE,
      });
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.reason).toBeInstanceOf(AccountInactiveException);

      // Preserves emailVerifiedAt and persists INACTIVE status
      const reloaded = await repository.findById(activeUser.userId);
      expect(reloaded?.status).toBe(AccountStatus.INACTIVE);
      expect(reloaded?.emailVerifiedAt).toEqual(verifiedAt);

      // Repeated deactivation stays rejected
      await expect(
        repository.deactivateOwnAccount(activeUser.userId),
      ).rejects.toBeInstanceOf(AccountInactiveException);

      // Pending verification rejected
      const pendingUser = await repository.createPendingUserWithProfile({
        email: uniqueEmail("deact-pend"),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("deact_pend"),
        displayName: "Pending User",
      });
      trackUserId(pendingUser.userId);
      await expect(
        repository.deactivateOwnAccount(pendingUser.userId),
      ).rejects.toBeInstanceOf(AccountNotVerifiedException);

      // Blocked account rejected
      await repository.activatePendingUser(pendingUser.userId, verifiedAt);
      await prismaService.user.update({
        where: { id: pendingUser.userId },
        data: {
          status: PrismaAccountStatus.BLOCKED,
          blockedAt: new Date("2026-12-12T00:00:00.000Z"),
        },
      });
      await expect(
        repository.deactivateOwnAccount(pendingUser.userId),
      ).rejects.toBeInstanceOf(AccountSuspendedException);

      // Pending erasure account rejected with AccountErasurePendingException
      await prismaService.user.update({
        where: { id: pendingUser.userId },
        data: {
          status: PrismaAccountStatus.INACTIVE,
          erasureRequestedAt: new Date(),
          erasureScheduledAt: new Date(Date.now() + 30 * 86_400_000),
          erasureCompletedAt: null,
        },
      });
      await expect(
        repository.deactivateOwnAccount(pendingUser.userId),
      ).rejects.toBeInstanceOf(AccountErasurePendingException);

      // Non-existent user rejected cleanly
      await expect(
        repository.deactivateOwnAccount(randomUUID()),
      ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
    });
  });

  describe("requestAccountErasure", () => {
    it("initiates 30-day erasure schedule atomically, preserves verifiedAt, and blocks concurrent/invalid requests", async () => {
      const verifiedAt = new Date("2026-12-10T08:05:00.000Z");
      const requestedAt = new Date("2026-12-28T04:30:00.000Z");
      const scheduledAt = new Date("2027-01-27T04:30:00.000Z");

      const activeUser = await repository.createPendingUserWithProfile({
        email: uniqueEmail("erase-active"),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("erase_active"),
        displayName: "Erasure User",
      });
      trackUserId(activeUser.userId);
      await repository.activatePendingUser(activeUser.userId, verifiedAt);

      // Concurrent erasure requests: strictly one succeeds and one rejects with AccountErasurePendingException
      const [attempt1, attempt2] = await Promise.allSettled([
        repository.requestAccountErasure({
          userId: activeUser.userId,
          requestedAt,
          scheduledAt,
        }),
        repository.requestAccountErasure({
          userId: activeUser.userId,
          requestedAt,
          scheduledAt,
        }),
      ]);

      const fulfilled = [attempt1, attempt2].filter(
        (r) => r.status === "fulfilled",
      );
      const rejected = [attempt1, attempt2].filter(
        (r): r is PromiseRejectedResult => r.status === "rejected",
      );

      expect(fulfilled).toHaveLength(1);
      expect(fulfilled[0]?.value).toEqual({
        userId: activeUser.userId,
        status: AccountStatus.INACTIVE,
        erasureRequestedAt: requestedAt,
        erasureScheduledAt: scheduledAt,
      });
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.reason).toBeInstanceOf(
        AccountErasurePendingException,
      );

      const reloaded = await repository.findById(activeUser.userId);
      expect(reloaded?.status).toBe(AccountStatus.INACTIVE);
      expect(reloaded?.emailVerifiedAt).toEqual(verifiedAt);
      expect(reloaded?.erasureRequestedAt).toEqual(requestedAt);
      expect(reloaded?.erasureScheduledAt).toEqual(scheduledAt);
      expect(reloaded?.erasureCancelledAt).toBeNull();
      expect(reloaded?.erasureCompletedAt).toBeNull();

      // Already INACTIVE user (no pending erasure) rejected
      const inactiveUser = await repository.createPendingUserWithProfile({
        email: uniqueEmail("erase-inact"),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("erase_inact"),
        displayName: "Inactive User",
      });
      trackUserId(inactiveUser.userId);
      await repository.activatePendingUser(inactiveUser.userId, verifiedAt);
      await repository.deactivateOwnAccount(inactiveUser.userId);
      await expect(
        repository.requestAccountErasure({
          userId: inactiveUser.userId,
          requestedAt,
          scheduledAt,
        }),
      ).rejects.toBeInstanceOf(AccountInactiveException);

      // BLOCKED user rejected
      await prismaService.user.update({
        where: { id: inactiveUser.userId },
        data: {
          status: PrismaAccountStatus.BLOCKED,
          blockedAt: new Date("2026-12-12T00:00:00.000Z"),
        },
      });
      await expect(
        repository.requestAccountErasure({
          userId: inactiveUser.userId,
          requestedAt,
          scheduledAt,
        }),
      ).rejects.toBeInstanceOf(AccountSuspendedException);

      // Unverified user rejected
      const pendingUser = await repository.createPendingUserWithProfile({
        email: uniqueEmail("erase-pend"),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("erase_pend"),
        displayName: "Pending User",
      });
      trackUserId(pendingUser.userId);
      await expect(
        repository.requestAccountErasure({
          userId: pendingUser.userId,
          requestedAt,
          scheduledAt,
        }),
      ).rejects.toBeInstanceOf(AccountNotVerifiedException);

      // Missing user rejected
      await expect(
        repository.requestAccountErasure({
          userId: randomUUID(),
          requestedAt,
          scheduledAt,
        }),
      ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
    });
  });

  describe("findErasureStatusByUserId", () => {
    it("reads exact erasure timestamps across PENDING, CANCELLED, and COMPLETED states and returns null when missing", async () => {
      const verifiedAt = new Date("2026-12-10T08:05:00.000Z");
      const requestedAt = new Date("2026-12-15T10:00:00.000Z");
      const scheduledAt = new Date("2027-01-14T10:00:00.000Z");
      const cancelledAt = new Date("2026-12-16T11:00:00.000Z");
      const completedAt = new Date("2027-01-15T00:00:00.000Z");

      const created = await repository.createPendingUserWithProfile({
        email: uniqueEmail("erase-status"),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("erase_status"),
        displayName: "Status User",
      });
      trackUserId(created.userId);
      await repository.activatePendingUser(created.userId, verifiedAt);
      await repository.requestAccountErasure({
        userId: created.userId,
        requestedAt,
        scheduledAt,
      });

      await expect(
        repository.findErasureStatusByUserId(created.userId),
      ).resolves.toEqual({
        erasureRequestedAt: requestedAt,
        erasureScheduledAt: scheduledAt,
        erasureCancelledAt: null,
        erasureCompletedAt: null,
      });

      await prismaService.user.update({
        where: { id: created.userId },
        data: {
          status: PrismaAccountStatus.ACTIVE,
          erasureScheduledAt: null,
          erasureCancelledAt: cancelledAt,
        },
      });
      await expect(
        repository.findErasureStatusByUserId(created.userId),
      ).resolves.toEqual({
        erasureRequestedAt: requestedAt,
        erasureScheduledAt: null,
        erasureCancelledAt: cancelledAt,
        erasureCompletedAt: null,
      });

      await prismaService.user.update({
        where: { id: created.userId },
        data: {
          status: PrismaAccountStatus.INACTIVE,
          erasureScheduledAt: scheduledAt,
          erasureCancelledAt: null,
          erasureCompletedAt: completedAt,
        },
      });
      await expect(
        repository.findErasureStatusByUserId(created.userId),
      ).resolves.toEqual({
        erasureRequestedAt: requestedAt,
        erasureScheduledAt: scheduledAt,
        erasureCancelledAt: null,
        erasureCompletedAt: completedAt,
      });

      await expect(
        repository.findErasureStatusByUserId(randomUUID()),
      ).resolves.toBeNull();
    });
  });

  describe("cancelAccountErasure", () => {
    it("restores ACTIVE cleanly, preserves BLOCKED status & audit fields, and enforces grace-period & concurrency checks", async () => {
      const verifiedAt = new Date("2026-12-10T08:05:00.000Z");
      const requestedAt = new Date("2026-12-15T10:00:00.000Z");
      const scheduledAt = new Date("2027-01-14T10:00:00.000Z");
      const cancelledAt = new Date("2026-12-20T12:00:00.000Z");

      const activeUser = await repository.createPendingUserWithProfile({
        email: uniqueEmail("cancel-ok"),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("cancel_ok"),
        displayName: "Cancel User",
      });
      trackUserId(activeUser.userId);
      await repository.activatePendingUser(activeUser.userId, verifiedAt);
      await repository.requestAccountErasure({
        userId: activeUser.userId,
        requestedAt,
        scheduledAt,
      });

      // Concurrent cancellation attempts: strictly one succeeds and one rejects with 409 ERASURE_CANCELLATION_EXPIRED
      const [c1, c2] = await Promise.allSettled([
        repository.cancelAccountErasure({
          userId: activeUser.userId,
          cancelledAt,
        }),
        repository.cancelAccountErasure({
          userId: activeUser.userId,
          cancelledAt,
        }),
      ]);

      const fulfilled = [c1, c2].filter((r) => r.status === "fulfilled");
      const rejected = [c1, c2].filter(
        (r): r is PromiseRejectedResult => r.status === "rejected",
      );

      expect(fulfilled).toHaveLength(1);
      expect(fulfilled[0]?.value).toEqual({
        userId: activeUser.userId,
        accountStatus: AccountStatus.ACTIVE,
        erasureCancelledAt: cancelledAt,
      });
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.reason).toBeInstanceOf(
        ErasureCancellationExpiredException,
      );

      const reloadedActive = await repository.findById(activeUser.userId);
      expect(reloadedActive?.status).toBe(AccountStatus.ACTIVE);
      expect(reloadedActive?.emailVerifiedAt).toEqual(verifiedAt);
      expect(reloadedActive?.erasureRequestedAt).toEqual(requestedAt);
      expect(reloadedActive?.erasureScheduledAt).toBeNull();
      expect(reloadedActive?.erasureCancelledAt).toEqual(cancelledAt);
      expect(reloadedActive?.erasureCompletedAt).toBeNull();

      // Administratively BLOCKED user cancels erasure but stays BLOCKED with moderation fields preserved
      const blockedUser = await repository.createPendingUserWithProfile({
        email: uniqueEmail("cancel-blk"),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("cancel_blk"),
        displayName: "Blocked Cancel User",
      });
      trackUserId(blockedUser.userId);
      await repository.activatePendingUser(blockedUser.userId, verifiedAt);
      await repository.requestAccountErasure({
        userId: blockedUser.userId,
        requestedAt,
        scheduledAt,
      });
      const blockedAt = new Date("2026-12-16T00:00:00.000Z");
      await prismaService.user.update({
        where: { id: blockedUser.userId },
        data: {
          status: PrismaAccountStatus.BLOCKED,
          blockedAt,
        },
      });

      await expect(
        repository.cancelAccountErasure({
          userId: blockedUser.userId,
          cancelledAt,
        }),
      ).resolves.toEqual({
        userId: blockedUser.userId,
        accountStatus: AccountStatus.BLOCKED,
        erasureCancelledAt: cancelledAt,
      });

      const reloadedBlocked = await repository.findById(blockedUser.userId);
      expect(reloadedBlocked?.status).toBe(AccountStatus.BLOCKED);
      expect(reloadedBlocked?.blockedAt).toEqual(blockedAt);
      expect(reloadedBlocked?.erasureCancelledAt).toEqual(cancelledAt);
      expect(reloadedBlocked?.erasureScheduledAt).toBeNull();

      // Expired grace period rejected with 409
      await expect(
        repository.cancelAccountErasure({
          userId: blockedUser.userId,
          cancelledAt,
        }),
      ).rejects.toBeInstanceOf(ErasureCancellationExpiredException);

      const expiredUser = await repository.createPendingUserWithProfile({
        email: uniqueEmail("cancel-exp"),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("cancel_exp"),
        displayName: "Expired Cancel User",
      });
      trackUserId(expiredUser.userId);
      await repository.activatePendingUser(expiredUser.userId, verifiedAt);
      await repository.requestAccountErasure({
        userId: expiredUser.userId,
        requestedAt,
        scheduledAt,
      });
      await expect(
        repository.cancelAccountErasure({
          userId: expiredUser.userId,
          cancelledAt: new Date(scheduledAt.getTime() + 1_000),
        }),
      ).rejects.toBeInstanceOf(ErasureCancellationExpiredException);

      // Missing user rejected with 401 VerificationTokenInvalidException
      await expect(
        repository.cancelAccountErasure({
          userId: randomUUID(),
          cancelledAt,
        }),
      ).rejects.toBeInstanceOf(VerificationTokenInvalidException);

      // Failed pre-commit confirmReservation rolls back transaction cleanly without altering PostgreSQL
      const rollbackUser = await repository.createPendingUserWithProfile({
        email: uniqueEmail("cancel-rb"),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("cancel_rb"),
        displayName: "Rollback Cancel User",
      });
      trackUserId(rollbackUser.userId);
      await repository.activatePendingUser(rollbackUser.userId, verifiedAt);
      await repository.requestAccountErasure({
        userId: rollbackUser.userId,
        requestedAt,
        scheduledAt,
      });

      await expect(
        repository.cancelAccountErasure({
          userId: rollbackUser.userId,
          cancelledAt,
          confirmReservation: () => Promise.resolve(false),
        }),
      ).rejects.toBeInstanceOf(VerificationTokenInvalidException);

      const unchanged = await repository.findById(rollbackUser.userId);
      expect(unchanged?.status).toBe(AccountStatus.INACTIVE);
      expect(unchanged?.erasureCancelledAt).toBeNull();
      expect(unchanged?.erasureScheduledAt).toEqual(scheduledAt);

      // Server-side PG idle_in_transaction_session_timeout (4000ms) aborts a stalled transaction before the 15s Redis lease expires
      await expect(
        repository.cancelAccountErasure({
          userId: rollbackUser.userId,
          cancelledAt,
          confirmReservation: () =>
            new Promise((resolve) =>
              setTimeout(() => resolve(true), 4_500),
            ),
        }),
      ).rejects.toThrow();

      const stillUnchanged = await repository.findById(rollbackUser.userId);
      expect(stillUnchanged?.status).toBe(AccountStatus.INACTIVE);
      expect(stillUnchanged?.erasureCancelledAt).toBeNull();
      expect(stillUnchanged?.erasureScheduledAt).toEqual(scheduledAt);
    });
  });

  describe("PrismaAdminUserRepository (Real PostgreSQL Integration)", () => {
    it("lists filtered, searched, sorted, and paginated users safely without exposing sensitive columns", async () => {
      const marker = randomUUID().replace(/-/g, "").slice(0, 8);
      const adminCreated = await repository.createPendingUserWithProfile({
        email: uniqueEmail(`adm-${marker}`),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName(`adm_${marker}`),
        displayName: `Admin ${marker}`,
      });
      trackUserId(adminCreated.userId);
      await prismaService.user.update({
        where: { id: adminCreated.userId },
        data: {
          role: PrismaUserRole.ADMIN,
          status: PrismaAccountStatus.ACTIVE,
          emailVerifiedAt: new Date("2026-12-10T08:00:00.000Z"),
        },
      });

      const userA = await repository.createPendingUserWithProfile({
        email: uniqueEmail(`alpha-${marker}`),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName(`alpha_${marker}`),
        displayName: `Alpha Striker ${marker}`,
      });
      trackUserId(userA.userId);
      await repository.activatePendingUser(
        userA.userId,
        new Date("2026-12-11T08:00:00.000Z"),
      );

      const userB = await repository.createPendingUserWithProfile({
        email: uniqueEmail(`beta-${marker}`),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName(`beta_${marker}`),
        displayName: `Beta Keeper ${marker}`,
      });
      trackUserId(userB.userId);
      await repository.activatePendingUser(
        userB.userId,
        new Date("2026-12-12T08:00:00.000Z"),
      );

      const page1 = await adminUserRepository.listUsers({
        page: 1,
        limit: 2,
        search: marker,
        sortBy: "createdAt",
        sortOrder: "asc",
      });
      expect(page1.totalItems).toBe(3);
      expect(page1.items).toHaveLength(2);
      for (const item of page1.items) {
        expect("passwordHash" in item).toBe(false);
        expect(item.profile).not.toBeNull();
      }

      const filteredUsers = await adminUserRepository.listUsers({
        page: 1,
        limit: 20,
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        search: `keeper ${marker}`,
        sortBy: "status",
        sortOrder: "desc",
      });
      expect(filteredUsers.totalItems).toBe(1);
      expect(filteredUsers.items[0]?.id).toBe(userB.userId);
    });

    it("enforces transactional suspend & reactivate concurrency, guards, and pending-erasure protection", async () => {
      const verifiedAt = new Date("2026-12-10T08:05:00.000Z");
      const adminCreated = await repository.createPendingUserWithProfile({
        email: uniqueEmail("pg-mod-admin"),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("pg_mod_admin"),
        displayName: "PG Mod Admin",
      });
      trackUserId(adminCreated.userId);
      await prismaService.user.update({
        where: { id: adminCreated.userId },
        data: {
          role: PrismaUserRole.ADMIN,
          status: PrismaAccountStatus.ACTIVE,
          emailVerifiedAt: verifiedAt,
        },
      });

      const target = await repository.createPendingUserWithProfile({
        email: uniqueEmail("pg-mod-target"),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("pg_mod_target"),
        displayName: "PG Mod Target",
      });
      trackUserId(target.userId);
      await repository.activatePendingUser(target.userId, verifiedAt);

      const blockedAt = new Date("2026-12-29T06:00:00.000Z");

      // Concurrent suspension: strictly one succeeds and one rejects with InvalidAccountStateException
      const [s1, s2] = await Promise.allSettled([
        adminUserRepository.suspendUser({
          targetUserId: target.userId,
          adminUserId: adminCreated.userId,
          blockedAt,
        }),
        adminUserRepository.suspendUser({
          targetUserId: target.userId,
          adminUserId: adminCreated.userId,
          blockedAt,
        }),
      ]);
      expect(s1.status === "fulfilled" || s2.status === "fulfilled").toBe(true);
      expect(s1.status === "rejected" || s2.status === "rejected").toBe(true);
      const rejectedSuspend: unknown =
        s1.status === "rejected"
          ? s1.reason
          : (s2 as PromiseRejectedResult).reason;
      expect(rejectedSuspend).toBeInstanceOf(InvalidAccountStateException);

      const blockedRow = await prismaService.user.findUnique({
        where: { id: target.userId },
        select: { status: true, blockedAt: true, blockedBy: true },
      });
      expect(blockedRow).toEqual({
        status: PrismaAccountStatus.BLOCKED,
        blockedAt,
        blockedBy: adminCreated.userId,
      });

      // Self-suspension & ADMIN target rejected; missing rejected
      await expect(
        adminUserRepository.suspendUser({
          targetUserId: adminCreated.userId,
          adminUserId: adminCreated.userId,
          blockedAt,
        }),
      ).rejects.toBeInstanceOf(ForbiddenActionException);

      await expect(
        adminUserRepository.suspendUser({
          targetUserId: randomUUID(),
          adminUserId: adminCreated.userId,
          blockedAt,
        }),
      ).rejects.toBeInstanceOf(ResourceNotFoundException);

      // Reactivate clears blockedAt & blockedBy and restores ACTIVE
      await expect(
        adminUserRepository.reactivateUser({ targetUserId: target.userId }),
      ).resolves.toEqual({
        userId: target.userId,
        status: AccountStatus.ACTIVE,
      });

      const reactivatedRow = await prismaService.user.findUnique({
        where: { id: target.userId },
        select: { status: true, blockedAt: true, blockedBy: true },
      });
      expect(reactivatedRow).toEqual({
        status: PrismaAccountStatus.ACTIVE,
        blockedAt: null,
        blockedBy: null,
      });

      // Pending erasure blocks reactivation
      const requestedAt = new Date();
      const scheduledAt = new Date(Date.now() + 30 * 86_400_000);
      await repository.requestAccountErasure({
        userId: target.userId,
        requestedAt,
        scheduledAt,
      });
      await expect(
        adminUserRepository.reactivateUser({ targetUserId: target.userId }),
      ).rejects.toBeInstanceOf(InvalidAccountStateException);

      // Unverified pending account blocks reactivation
      const pending = await repository.createPendingUserWithProfile({
        email: uniqueEmail("pg-mod-pending"),
        passwordHash: "$argon2id$hash",
        userName: uniqueUserName("pg_mod_pending"),
        displayName: "Pending Mod",
      });
      trackUserId(pending.userId);
      await expect(
        adminUserRepository.reactivateUser({ targetUserId: pending.userId }),
      ).rejects.toBeInstanceOf(InvalidAccountStateException);
    });
  });

  describe("findPublicProfileByUserId", () => {
    it("returns active user public profile even when PlayerProfile.isDiscoverable=false, and returns null for non-ACTIVE users", async () => {
      const userName = uniqueUserName("pub_pg");
      const created = await repository.createPendingUserWithProfile({
        email: uniqueEmail("pub-pg"),
        passwordHash: "$argon2id$hash",
        userName,
        displayName: "Public PG User",
      });
      trackUserId(created.userId);

      // Pending verification user must not be exposed
      await expect(
        repository.findPublicProfileByUserId(created.userId),
      ).resolves.toBeNull();

      await repository.activatePendingUser(created.userId, new Date());
      await repository.updateOwnProfileByUserId(created.userId, {
        phoneNo: "+919876500009",
        bio: "Public bio",
        location: "Ernakulam",
        showOnlineStatus: false,
      });

      await prismaService.playerProfile.create({
        data: {
          userId: created.userId,
          isDiscoverable: false,
        },
      });

      const found = await repository.findPublicProfileByUserId(created.userId);
      expect(found).toMatchObject({
        userId: created.userId,
        userName,
        displayName: "Public PG User",
        bio: "Public bio",
        location: "Ernakulam",
        showOnlineStatus: false,
      });
      expect(found && "phoneNo" in found).toBe(false);
      expect(found && "dateOfBirth" in found).toBe(false);
      expect(found && "isDiscoverable" in found).toBe(false);

      // Inactive / deactivated user returns null
      await repository.deactivateOwnAccount(created.userId);
      await expect(
        repository.findPublicProfileByUserId(created.userId),
      ).resolves.toBeNull();
    });
  });
});
