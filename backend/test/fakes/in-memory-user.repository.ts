import { randomUUID } from "node:crypto";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { AuthProvider } from "../../src/domain/enums/auth-provider.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import {
  AccountSuspendedException,
  GoogleIdentityAlreadyLinkedException,
} from "../../src/domain/exceptions/domain.exception";
import type {
  CreateGoogleUserInput,
  CreateGoogleUserResult,
  GoogleAuthUserRecord,
  IGoogleAuthRepository,
  LinkExternalIdentityInput,
  LinkExternalIdentityResult,
} from "../../src/domain/repositories/google-auth.repository.interface";
import type {
  ActivatePendingUserOutcome,
  CreatedPendingUser,
  CreatePendingUserInput,
  IUserRepository,
  LoginUserRecord,
  PasswordResetUserRecord,
  SessionUserRecord,
  VerificationUserRecord,
} from "../../src/domain/repositories/user.repository.interface";
import {
  buildStoredUser,
  type InMemoryStoredUser,
} from "../factories/user.factory";

export class InMemoryUserRepository
  implements jest.Mocked<IUserRepository>, jest.Mocked<IGoogleAuthRepository>
{
  readonly usersById = new Map<string, InMemoryStoredUser>();

  seed(user: InMemoryStoredUser): InMemoryStoredUser {
    this.usersById.set(user.id, user);
    return user;
  }

  getById(id: string): InMemoryStoredUser | undefined {
    return this.usersById.get(id);
  }

  getByEmail(email: string): InMemoryStoredUser | undefined {
    const normalized = email.trim().toLowerCase();
    for (const user of this.usersById.values()) {
      if (user.email === normalized) {
        return user;
      }
    }
    return undefined;
  }

  reset(): void {
    this.usersById.clear();
  }

  private toGoogleRecord(user: InMemoryStoredUser): GoogleAuthUserRecord {
    return {
      userId: user.id,
      email: user.email,
      role: user.role,
      status: user.status,
      emailVerifiedAt: user.emailVerifiedAt,
      erasureRequestedAt: user.erasureRequestedAt,
      erasureScheduledAt: user.erasureScheduledAt,
      erasureCompletedAt: user.erasureCompletedAt,
      userName: user.profile?.userName ?? "",
      displayName: user.profile?.displayName ?? "",
      linkedProviderUserId: user.linkedGoogleSub,
    };
  }

  private toVerificationRecord(
    user: InMemoryStoredUser,
  ): VerificationUserRecord {
    return {
      userId: user.id,
      email: user.email,
      ...(user.profile?.displayName !== undefined
        ? { displayName: user.profile.displayName }
        : {}),
      status: user.status,
      emailVerifiedAt: user.emailVerifiedAt,
    };
  }

  findById: jest.MockedFunction<IUserRepository["findById"]> = jest.fn(
    (id: string) => Promise.resolve(this.usersById.get(id) ?? null),
  );

  existsByEmail: jest.MockedFunction<IUserRepository["existsByEmail"]> =
    jest.fn((email: string) =>
      Promise.resolve(this.getByEmail(email) !== undefined),
    );

  existsByUserName: jest.MockedFunction<IUserRepository["existsByUserName"]> =
    jest.fn((userName: string) =>
      Promise.resolve(
        Array.from(this.usersById.values()).some(
          (user) => user.profile?.userName === userName,
        ),
      ),
    );

  createPendingUserWithProfile: jest.MockedFunction<
    IUserRepository["createPendingUserWithProfile"]
  > = jest.fn(
    (input: CreatePendingUserInput): Promise<CreatedPendingUser> => {
      const created = buildStoredUser({
        id: randomUUID(),
        email: input.email,
        passwordHash: input.passwordHash,
        role: UserRole.USER,
        status: AccountStatus.PENDING_VERIFICATION,
        emailVerifiedAt: null,
        userName: input.userName,
        displayName: input.displayName,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      this.usersById.set(created.id, created);

      return Promise.resolve({
        userId: created.id,
        email: created.email,
        role: created.role,
        status: created.status,
        userName: input.userName,
        displayName: input.displayName,
      });
    },
  );

  findForVerificationByEmail: jest.MockedFunction<
    IUserRepository["findForVerificationByEmail"]
  > = jest.fn((email: string) => {
    const user = this.getByEmail(email);
    return Promise.resolve(user ? this.toVerificationRecord(user) : null);
  });

  findForVerificationById: jest.MockedFunction<
    IUserRepository["findForVerificationById"]
  > = jest.fn((userId: string) => {
    const user = this.usersById.get(userId);
    return Promise.resolve(user ? this.toVerificationRecord(user) : null);
  });

  findForLoginByEmail: jest.MockedFunction<
    IUserRepository["findForLoginByEmail"]
  > = jest.fn((email: string): Promise<LoginUserRecord | null> => {
    const user = this.getByEmail(email);
    if (!user || !user.profile) {
      return Promise.resolve(null);
    }

    return Promise.resolve({
      userId: user.id,
      email: user.email,
      passwordHash: user.passwordHash,
      role: user.role,
      status: user.status,
      emailVerifiedAt: user.emailVerifiedAt,
      erasureRequestedAt: user.erasureRequestedAt,
      erasureScheduledAt: user.erasureScheduledAt,
      erasureCompletedAt: user.erasureCompletedAt,
      userName: user.profile.userName,
      displayName: user.profile.displayName,
    });
  });

  findForSessionById: jest.MockedFunction<
    IUserRepository["findForSessionById"]
  > = jest.fn((userId: string): Promise<SessionUserRecord | null> => {
    const user = this.usersById.get(userId);
    if (!user) {
      return Promise.resolve(null);
    }

    return Promise.resolve({
      userId: user.id,
      email: user.email,
      role: user.role,
      status: user.status,
      emailVerifiedAt: user.emailVerifiedAt,
    });
  });

  findForPasswordResetByEmail: jest.MockedFunction<
    IUserRepository["findForPasswordResetByEmail"]
  > = jest.fn((email: string): Promise<PasswordResetUserRecord | null> => {
    const user = this.getByEmail(email);
    return Promise.resolve(user ? this.toVerificationRecord(user) : null);
  });

  findForPasswordResetById: jest.MockedFunction<
    IUserRepository["findForPasswordResetById"]
  > = jest.fn((userId: string): Promise<PasswordResetUserRecord | null> => {
    const user = this.usersById.get(userId);
    return Promise.resolve(user ? this.toVerificationRecord(user) : null);
  });

  updatePasswordHash: jest.MockedFunction<
    IUserRepository["updatePasswordHash"]
  > = jest.fn((userId: string, passwordHash: string) => {
    const user = this.usersById.get(userId);
    if (!user || user.status !== AccountStatus.ACTIVE) {
      return Promise.resolve(false);
    }
    user.passwordHash = passwordHash;
    return Promise.resolve(true);
  });

  activatePendingUser: jest.MockedFunction<
    IUserRepository["activatePendingUser"]
  > = jest.fn(
    (
      userId: string,
      emailVerifiedAt: Date,
    ): Promise<ActivatePendingUserOutcome> => {
      const user = this.usersById.get(userId);
      if (!user) {
        return Promise.resolve({ status: "NOT_FOUND" });
      }
      if (user.status === AccountStatus.ACTIVE) {
        return Promise.resolve({
          status: "ALREADY_ACTIVE",
          user: this.toVerificationRecord(user),
        });
      }
      if (user.status === AccountStatus.BLOCKED) {
        return Promise.resolve({
          status: "BLOCKED",
          user: this.toVerificationRecord(user),
        });
      }
      if (user.status === AccountStatus.INACTIVE) {
        return Promise.resolve({
          status: "INACTIVE",
          user: this.toVerificationRecord(user),
        });
      }

      user.status = AccountStatus.ACTIVE;
      user.emailVerifiedAt = emailVerifiedAt;
      return Promise.resolve({
        status: "ACTIVATED",
        user: this.toVerificationRecord(user),
      });
    },
  );

  findByExternalIdentity: jest.MockedFunction<
    IGoogleAuthRepository["findByExternalIdentity"]
  > = jest.fn((_provider: AuthProvider, providerUserId: string) => {
    const user = Array.from(this.usersById.values()).find(
      (candidate) => candidate.linkedGoogleSub === providerUserId,
    );
    return Promise.resolve(user ? this.toGoogleRecord(user) : null);
  });

  findForGoogleAuthByEmail: jest.MockedFunction<
    IGoogleAuthRepository["findForGoogleAuthByEmail"]
  > = jest.fn((_provider: AuthProvider, email: string) => {
    const user = this.getByEmail(email);
    return Promise.resolve(user ? this.toGoogleRecord(user) : null);
  });

  createGoogleUserWithProfile: jest.MockedFunction<
    IGoogleAuthRepository["createGoogleUserWithProfile"]
  > = jest.fn(
    (input: CreateGoogleUserInput): Promise<CreateGoogleUserResult> => {
      const takenNames = new Set(
        Array.from(this.usersById.values()).map(
          (candidate) => candidate.profile?.userName ?? "",
        ),
      );
      const chosenUserName =
        input.userNameCandidates.find((c) => !takenNames.has(c)) ??
        `player_${randomUUID().slice(0, 6)}`;

      const created = buildStoredUser({
        id: randomUUID(),
        email: input.email,
        passwordHash: null,
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: input.emailVerifiedAt,
        userName: chosenUserName,
        displayName: input.displayName,
        linkedGoogleSub: input.providerUserId,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      this.usersById.set(created.id, created);

      return Promise.resolve({
        user: this.toGoogleRecord(created),
        createdNewUser: true,
        promotedFromPending: false,
      });
    },
  );

  linkExternalIdentity: jest.MockedFunction<
    IGoogleAuthRepository["linkExternalIdentity"]
  > = jest.fn(
    (input: LinkExternalIdentityInput): Promise<LinkExternalIdentityResult> => {
      const user = this.usersById.get(input.userId);
      if (!user) {
        return Promise.reject(new Error("User missing"));
      }
      if (user.status === AccountStatus.BLOCKED) {
        return Promise.reject(new AccountSuspendedException());
      }
      if (
        user.linkedGoogleSub &&
        user.linkedGoogleSub !== input.providerUserId
      ) {
        return Promise.reject(new GoogleIdentityAlreadyLinkedException());
      }

      const alreadySubOwner = Array.from(this.usersById.values()).find(
        (candidate) =>
          candidate.linkedGoogleSub === input.providerUserId &&
          candidate.id !== input.userId,
      );
      if (alreadySubOwner) {
        return Promise.reject(new GoogleIdentityAlreadyLinkedException());
      }

      let promotedFromPending = false;
      if (user.status === AccountStatus.PENDING_VERIFICATION) {
        user.status = AccountStatus.ACTIVE;
        user.emailVerifiedAt = input.emailVerifiedAt;
        user.passwordHash = null;
        promotedFromPending = true;
      }
      user.linkedGoogleSub = input.providerUserId;

      return Promise.resolve({
        user: this.toGoogleRecord(user),
        promotedFromPending,
      });
    },
  );
}
