import {
  AccountStatus as PrismaAccountStatus,
  AuthProvider as PrismaAuthProvider,
  Prisma,
  UserRole as PrismaUserRole,
} from "../../../generated/prisma/client";
import { AuthProvider } from "../../domain/enums/auth-provider.enum";
import { AccountStatus } from "../../domain/enums/account-status.enum";
import {
  AccountSuspendedException,
  GoogleIdentityAlreadyLinkedException,
} from "../../domain/exceptions/domain.exception";
import { PrismaService } from "../database/prisma/prisma.service";
import { PrismaUserRepository } from "./prisma-user.repository";

describe("PrismaUserRepository (Google OAuth)", () => {
  const makeNeonP2002Error = (fields: string[], table: string): Error =>
    new Prisma.PrismaClientKnownRequestError("Database request failed", {
      code: "P2002",
      clientVersion: "7.10.1",
      meta: {
        driverAdapterError: {
          name: "DriverAdapterError",
          cause: {
            originalCode: "23505",
            kind: "UniqueConstraintViolation",
            constraint: { fields },
            table,
          },
        },
      },
    });

  it("retries generated username candidates when user_name collides under Neon P2002", async () => {
    const txUserCreate = jest
      .fn()
      .mockRejectedValueOnce(makeNeonP2002Error(["user_name"], "user_profile"))
      .mockResolvedValueOnce({
        id: "user-1",
        email: "rahul@example.com",
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-15T00:00:00.000Z"),
        erasureRequestedAt: null,
        erasureScheduledAt: null,
        erasureCompletedAt: null,
        profile: {
          userName: "rahul02",
          displayName: "Rahul Menon",
        },
        externalAuthIdentities: [{ providerUserId: "google-sub-1" }],
      });

    const prismaMock = {
      userProfile: {
        findMany: jest.fn().mockResolvedValue([{ userName: "rahul" }]),
      },
      $transaction: jest.fn(
        async (
          cb: (tx: { user: { create: typeof txUserCreate } }) => Promise<unknown>,
        ) => cb({ user: { create: txUserCreate } }),
      ),
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);
    const result = await repo.createGoogleUserWithProfile({
      email: "rahul@example.com",
      provider: AuthProvider.GOOGLE,
      providerUserId: "google-sub-1",
      userNameCandidates: ["rahul", "rahul01", "rahul02"],
      displayName: "Rahul Menon",
      emailVerifiedAt: new Date("2026-12-15T00:00:00.000Z"),
    });

    expect(txUserCreate).toHaveBeenCalledTimes(2);
    expect(result.createdNewUser).toBe(true);
    expect(result.user.userName).toBe("rahul02");
  });

  it("safely promotes PENDING_VERIFICATION and clears passwordHash only when not already activated", async () => {
    const txUserFindUnique = jest
      .fn()
      .mockResolvedValueOnce({
        id: "user-1",
        email: "rahul@example.com",
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.PENDING_VERIFICATION,
        emailVerifiedAt: null,
        erasureRequestedAt: null,
        erasureScheduledAt: null,
        erasureCompletedAt: null,
        profile: { userName: "rahul", displayName: "Rahul" },
        externalAuthIdentities: [],
      })
      .mockResolvedValueOnce({
        id: "user-1",
        email: "rahul@example.com",
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-15T00:00:00.000Z"),
        erasureRequestedAt: null,
        erasureScheduledAt: null,
        erasureCompletedAt: null,
        profile: { userName: "rahul", displayName: "Rahul" },
        externalAuthIdentities: [{ providerUserId: "google-sub-1" }],
      });

    const txUserUpdateMany = jest
      .fn<
        Promise<{ count: number }>,
        [
          {
            where: { id: string; status: PrismaAccountStatus };
            data: { status: PrismaAccountStatus; passwordHash: null };
          },
        ]
      >()
      .mockResolvedValue({ count: 1 });
    const txIdentityCreate = jest.fn().mockResolvedValue({});

    const prismaMock = {
      $transaction: jest.fn(
        async (
          cb: (tx: {
            user: {
              findUnique: typeof txUserFindUnique;
              updateMany: typeof txUserUpdateMany;
            };
            externalAuthIdentity: { create: typeof txIdentityCreate };
          }) => Promise<unknown>,
        ) =>
          cb({
            user: {
              findUnique: txUserFindUnique,
              updateMany: txUserUpdateMany,
            },
            externalAuthIdentity: { create: txIdentityCreate },
          }),
      ),
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);
    const result = await repo.linkExternalIdentity({
      userId: "user-1",
      provider: AuthProvider.GOOGLE,
      providerUserId: "google-sub-1",
      emailVerifiedAt: new Date("2026-12-15T00:00:00.000Z"),
    });

    expect(txUserUpdateMany).toHaveBeenCalledTimes(1);
    const updateArgs = txUserUpdateMany.mock.calls[0]?.[0];
    expect(updateArgs?.where).toEqual({
      id: "user-1",
      status: PrismaAccountStatus.PENDING_VERIFICATION,
    });
    expect(updateArgs?.data.status).toBe(PrismaAccountStatus.ACTIVE);
    expect(updateArgs?.data.passwordHash).toBeNull();
    expect(txIdentityCreate).toHaveBeenCalledWith({
      data: {
        userId: "user-1",
        provider: PrismaAuthProvider.GOOGLE,
        providerUserId: "google-sub-1",
      },
    });
    expect(result.promotedFromPending).toBe(true);
    expect(result.user.status).toBe(AccountStatus.ACTIVE);
  });

  it("rejects BLOCKED account inside linkExternalIdentity without inserting link", async () => {
    const prismaMock = {
      $transaction: jest.fn(
        async (
          cb: (tx: {
            user: { findUnique: jest.Mock };
          }) => Promise<unknown>,
        ) =>
          cb({
            user: {
              findUnique: jest.fn().mockResolvedValue({
                id: "user-1",
                email: "rahul@example.com",
                role: PrismaUserRole.USER,
                status: PrismaAccountStatus.BLOCKED,
                emailVerifiedAt: new Date(),
                erasureRequestedAt: null,
                erasureScheduledAt: null,
                erasureCompletedAt: null,
                profile: { userName: "rahul", displayName: "Rahul" },
                externalAuthIdentities: [],
              }),
            },
          }),
      ),
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);
    await expect(
      repo.linkExternalIdentity({
        userId: "user-1",
        provider: AuthProvider.GOOGLE,
        providerUserId: "google-sub-1",
        emailVerifiedAt: new Date(),
      }),
    ).rejects.toThrow(AccountSuspendedException);
  });

  it("translates external identity P2002 race for a different user into GoogleIdentityAlreadyLinkedException", async () => {
    const prismaMock = {
      $transaction: jest.fn().mockRejectedValue(
        makeNeonP2002Error(
          ["provider", "provider_user_id"],
          "external_auth_identities",
        ),
      ),
      externalAuthIdentity: {
        findUnique: jest.fn().mockResolvedValue({
          providerUserId: "google-sub-1",
          user: {
            id: "other-user-2",
            email: "other@example.com",
            role: PrismaUserRole.USER,
            status: PrismaAccountStatus.ACTIVE,
            emailVerifiedAt: new Date(),
            erasureRequestedAt: null,
            erasureScheduledAt: null,
            erasureCompletedAt: null,
            profile: { userName: "other", displayName: "Other" },
            externalAuthIdentities: [{ providerUserId: "google-sub-1" }],
          },
        }),
      },
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);
    await expect(
      repo.linkExternalIdentity({
        userId: "user-1",
        provider: AuthProvider.GOOGLE,
        providerUserId: "google-sub-1",
        emailVerifiedAt: new Date(),
      }),
    ).rejects.toThrow(GoogleIdentityAlreadyLinkedException);
  });
});
