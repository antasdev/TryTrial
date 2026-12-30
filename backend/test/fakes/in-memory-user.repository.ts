import { randomUUID } from "node:crypto";
import type { ActiveClubMembershipSummary } from "../../src/domain/entities/user.entity";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { AuthProvider } from "../../src/domain/enums/auth-provider.enum";
import { ClubMembershipRole } from "../../src/domain/enums/club-membership-role.enum";
import { ClubMembershipStatus } from "../../src/domain/enums/club-membership-status.enum";
import { ClubStatus } from "../../src/domain/enums/club-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import {
  AccessTokenUnauthorizedException,
  AccountSuspendedException,
  ErasureCancellationExpiredException,
  GoogleIdentityAlreadyLinkedException,
  ResourceNotFoundException,
  SoleClubManagerAccountLifecycleException,
  UsernameTakenException,
  VerificationTokenInvalidException,
} from "../../src/domain/exceptions/domain.exception";
import {
  assertAccountCanLogin,
  assertAdminCanReactivateUser,
  assertAdminCanSuspendUser,
} from "../../src/domain/policies/account-lifecycle.policy";
import type {
  AccountErasureStatusRecord,
  CancelAccountErasureInput,
  CancelAccountErasureResult,
  DeactivateOwnAccountResult,
  IAccountLifecycleRepository,
  RequestAccountErasureInput,
  RequestAccountErasureResult,
} from "../../src/domain/repositories/account-lifecycle.repository.interface";
import type {
  AdminListUsersFilter,
  AdminListUsersPageResult,
  AdminReactivateUserInput,
  AdminReactivateUserResult,
  AdminSuspendUserInput,
  AdminSuspendUserResult,
  IAdminUserRepository,
} from "../../src/domain/repositories/admin-user.repository.interface";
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
  UpdateOwnProfileInput,
  VerificationUserRecord,
} from "../../src/domain/repositories/user.repository.interface";
import {
  buildStoredUser,
  type InMemoryStoredUser,
} from "../factories/user.factory";
import type { InMemoryClubRepository } from "./in-memory-club.repository";
import type { InMemoryPlayerProfileRepository } from "./in-memory-player-profile.repository";

export class InMemoryUserRepository
  implements
    jest.Mocked<IUserRepository>,
    jest.Mocked<IGoogleAuthRepository>,
    jest.Mocked<IAccountLifecycleRepository>,
    jest.Mocked<IAdminUserRepository>
{
  readonly usersById = new Map<string, InMemoryStoredUser>();
  private playerProfileRepo?: InMemoryPlayerProfileRepository;
  private clubRepo?: InMemoryClubRepository;

  attachIntegrationRepos(
    playerProfileRepo?: InMemoryPlayerProfileRepository,
    clubRepo?: InMemoryClubRepository,
  ): void {
    this.playerProfileRepo = playerProfileRepo;
    this.clubRepo = clubRepo;
  }

  private getActiveClubMembership(
    userId: string,
  ): ActiveClubMembershipSummary | null {
    if (!this.clubRepo) {
      return null;
    }
    for (const m of this.clubRepo.memberships.values()) {
      if (m.userId === userId && m.status === ClubMembershipStatus.ACTIVE) {
        const club = this.clubRepo.clubs.get(m.clubId);
        if (club && club.status === ClubStatus.ACTIVE) {
          return {
            membershipId: m.id,
            clubId: m.clubId,
            clubName: club.name,
            role: m.role,
            joinedAt: m.joinedAt,
          };
        }
      }
    }
    return null;
  }

  private isSoleActiveClubManager(userId: string): boolean {
    const active = this.getActiveClubMembership(userId);
    return active?.role === ClubMembershipRole.MANAGER;
  }

  seed(user: InMemoryStoredUser): InMemoryStoredUser {
    this.usersById.set(user.id, user);
    return user;
  }

  getById(id: string): InMemoryStoredUser | undefined {
    return this.usersById.get(id);
  }

  getUserIdByUserName(userName: string): string | null {
    const normalized = userName.trim().toLowerCase();
    for (const user of this.usersById.values()) {
      if (user.profile?.userName === normalized) {
        return user.id;
      }
    }
    return null;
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
    (id: string) => {
      const found = this.usersById.get(id);
      if (!found) {
        return Promise.resolve(null);
      }
      return Promise.resolve({
        ...found,
        hasPlayerProfile: Boolean(this.playerProfileRepo?.getByUserId(id)),
        activeClubMembership: this.getActiveClubMembership(id),
      });
    },
  );

  deactivateOwnAccount: jest.MockedFunction<
    IAccountLifecycleRepository["deactivateOwnAccount"]
  > = jest.fn((userId: string): Promise<DeactivateOwnAccountResult> => {
    const user = this.usersById.get(userId);
    if (!user) {
      return Promise.reject(new AccessTokenUnauthorizedException());
    }

    try {
      assertAccountCanLogin({
        status: user.status,
        emailVerifiedAt: user.emailVerifiedAt,
        erasureRequestedAt: user.erasureRequestedAt,
        erasureScheduledAt: user.erasureScheduledAt,
        erasureCompletedAt: user.erasureCompletedAt,
      });
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error("Account deactivation rejected."),
      );
    }

    if (this.isSoleActiveClubManager(userId)) {
      return Promise.reject(new SoleClubManagerAccountLifecycleException());
    }

    user.status = AccountStatus.INACTIVE;
    user.updatedAt = new Date();

    return Promise.resolve({
      userId: user.id,
      status: AccountStatus.INACTIVE,
    });
  });

  requestAccountErasure: jest.MockedFunction<
    IAccountLifecycleRepository["requestAccountErasure"]
  > = jest.fn(
    (input: RequestAccountErasureInput): Promise<RequestAccountErasureResult> => {
      const user = this.usersById.get(input.userId);
      if (!user) {
        return Promise.reject(new AccessTokenUnauthorizedException());
      }

      try {
        assertAccountCanLogin(
          {
            status: user.status,
            emailVerifiedAt: user.emailVerifiedAt,
            erasureRequestedAt: user.erasureRequestedAt,
            erasureScheduledAt: user.erasureScheduledAt,
            erasureCompletedAt: user.erasureCompletedAt,
          },
          input.requestedAt.getTime(),
        );
      } catch (error) {
        return Promise.reject(
          error instanceof Error
            ? error
            : new Error("Account erasure request rejected."),
        );
      }

      if (this.isSoleActiveClubManager(input.userId)) {
        return Promise.reject(new SoleClubManagerAccountLifecycleException());
      }

      user.status = AccountStatus.INACTIVE;
      user.erasureRequestedAt = input.requestedAt;
      user.erasureScheduledAt = input.scheduledAt;
      user.erasureCancelledAt = null;
      user.updatedAt = new Date();

      return Promise.resolve({
        userId: user.id,
        status: AccountStatus.INACTIVE,
        erasureRequestedAt: input.requestedAt,
        erasureScheduledAt: input.scheduledAt,
      });
    },
  );

  findErasureStatusByUserId: jest.MockedFunction<
    IAccountLifecycleRepository["findErasureStatusByUserId"]
  > = jest.fn((userId: string): Promise<AccountErasureStatusRecord | null> => {
    const user = this.usersById.get(userId);
    if (!user) {
      return Promise.resolve(null);
    }

    return Promise.resolve({
      erasureRequestedAt: user.erasureRequestedAt,
      erasureScheduledAt: user.erasureScheduledAt,
      erasureCancelledAt: user.erasureCancelledAt,
      erasureCompletedAt: user.erasureCompletedAt,
    });
  });

  cancelAccountErasure: jest.MockedFunction<
    IAccountLifecycleRepository["cancelAccountErasure"]
  > = jest.fn(
    async (
      input: CancelAccountErasureInput,
    ): Promise<CancelAccountErasureResult> => {
      const user = this.usersById.get(input.userId);
      if (!user) {
        throw new VerificationTokenInvalidException();
      }

      const isPendingErasure =
        (user.status === AccountStatus.INACTIVE ||
          user.status === AccountStatus.BLOCKED) &&
        user.erasureCompletedAt === null &&
        user.erasureCancelledAt === null &&
        user.erasureRequestedAt !== null &&
        user.erasureScheduledAt !== null &&
        input.cancelledAt.getTime() < user.erasureScheduledAt.getTime();

      if (!isPendingErasure) {
        throw new ErasureCancellationExpiredException();
      }

      if (input.confirmReservation) {
        const stillOwned = await input.confirmReservation();
        if (!stillOwned) {
          throw new VerificationTokenInvalidException();
        }
      }

      const nextStatus =
        user.status === AccountStatus.BLOCKED || user.blockedAt !== null
          ? AccountStatus.BLOCKED
          : user.emailVerifiedAt !== null
            ? AccountStatus.ACTIVE
            : user.status;

      user.status = nextStatus;
      user.erasureCancelledAt = input.cancelledAt;
      user.erasureScheduledAt = null;
      user.updatedAt = new Date();

      return {
        userId: user.id,
        accountStatus: nextStatus,
        erasureCancelledAt: input.cancelledAt,
      };
    },
  );

  findOwnProfileByUserId: jest.MockedFunction<
    IUserRepository["findOwnProfileByUserId"]
  > = jest.fn((userId: string) => {
    const user = this.usersById.get(userId);
    return Promise.resolve(user?.profile ? { ...user.profile } : null);
  });

  findPublicProfileByUserId: jest.MockedFunction<
    IUserRepository["findPublicProfileByUserId"]
  > = jest.fn((userId: string) => {
    const user = this.usersById.get(userId);
    if (
      !user ||
      user.status !== AccountStatus.ACTIVE ||
      user.erasureCompletedAt !== null ||
      !user.profile
    ) {
      return Promise.resolve(null);
    }

    return Promise.resolve({
      id: user.profile.id,
      userId: user.profile.userId,
      userName: user.profile.userName,
      displayName: user.profile.displayName,
      profileImage: user.profile.profileImage,
      bio: user.profile.bio,
      location: user.profile.location,
      showOnlineStatus: user.profile.showOnlineStatus,
      lastSeenAt: user.profile.lastSeenAt,
    });
  });

  updateOwnProfileByUserId: jest.MockedFunction<
    IUserRepository["updateOwnProfileByUserId"]
  > = jest.fn((userId: string, input: UpdateOwnProfileInput) => {
    const user = this.usersById.get(userId);
    if (!user || !user.profile) {
      return Promise.resolve(null);
    }

    if (input.userName !== undefined) {
      for (const other of this.usersById.values()) {
        if (other.id !== userId && other.profile?.userName === input.userName) {
          return Promise.reject(new UsernameTakenException());
        }
      }
    }

    const updatedProfile = {
      ...user.profile,
      ...(input.userName !== undefined ? { userName: input.userName } : {}),
      ...(input.displayName !== undefined
        ? { displayName: input.displayName }
        : {}),
      ...(input.phoneNo !== undefined ? { phoneNo: input.phoneNo } : {}),
      ...(input.dateOfBirth !== undefined
        ? {
            dateOfBirth:
              input.dateOfBirth === null
                ? null
                : new Date(
                    Date.UTC(
                      input.dateOfBirth.getUTCFullYear(),
                      input.dateOfBirth.getUTCMonth(),
                      input.dateOfBirth.getUTCDate(),
                    ),
                  ),
          }
        : {}),
      ...(input.bio !== undefined ? { bio: input.bio } : {}),
      ...(input.location !== undefined ? { location: input.location } : {}),
      ...(input.showOnlineStatus !== undefined
        ? { showOnlineStatus: input.showOnlineStatus }
        : {}),
      updatedAt: new Date(),
    };

    user.profile = updatedProfile;
    return Promise.resolve({ ...updatedProfile });
  });

  updateOwnProfileImageByUserId: jest.MockedFunction<
    IUserRepository["updateOwnProfileImageByUserId"]
  > = jest.fn((userId: string, profileImage: string) => {
    const user = this.usersById.get(userId);
    if (!user || !user.profile) {
      return Promise.resolve(null);
    }

    const previousProfileImage = user.profile.profileImage;
    const updatedProfile = {
      ...user.profile,
      profileImage,
      updatedAt: new Date(),
    };
    user.profile = updatedProfile;

    return Promise.resolve({
      profile: { ...updatedProfile },
      previousProfileImage,
    });
  });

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
      hasPlayerProfile: Boolean(this.playerProfileRepo?.getByUserId(user.id)),
      activeClubMembership: this.getActiveClubMembership(user.id),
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

  listUsers: jest.MockedFunction<IAdminUserRepository["listUsers"]> = jest.fn(
    (filter: AdminListUsersFilter): Promise<AdminListUsersPageResult> => {
      const searchLower = filter.search?.toLowerCase();
      const filtered = Array.from(this.usersById.values()).filter((user) => {
        if (filter.role && user.role !== filter.role) {
          return false;
        }
        if (filter.status && user.status !== filter.status) {
          return false;
        }
        if (searchLower) {
          const emailMatch = user.email.toLowerCase().includes(searchLower);
          const userNameMatch =
            user.profile?.userName.toLowerCase().includes(searchLower) ?? false;
          const displayNameMatch =
            user.profile?.displayName.toLowerCase().includes(searchLower) ??
            false;
          if (!emailMatch && !userNameMatch && !displayNameMatch) {
            return false;
          }
        }
        return true;
      });

      const dir = filter.sortOrder === "asc" ? 1 : -1;
      filtered.sort((a, b) => {
        if (filter.sortBy === "status") {
          const cmp = a.status.localeCompare(b.status) * dir;
          if (cmp !== 0) return cmp;
          return b.createdAt.getTime() - a.createdAt.getTime();
        }
        if (filter.sortBy === "role") {
          const cmp = a.role.localeCompare(b.role) * dir;
          if (cmp !== 0) return cmp;
          return b.createdAt.getTime() - a.createdAt.getTime();
        }
        const cmp = (a.createdAt.getTime() - b.createdAt.getTime()) * dir;
        if (cmp !== 0) return cmp;
        return a.id.localeCompare(b.id);
      });

      const totalItems = filtered.length;
      const start = (filter.page - 1) * filter.limit;
      const pageItems = filtered.slice(start, start + filter.limit).map((u) => ({
        id: u.id,
        email: u.email,
        role: u.role,
        status: u.status,
        emailVerifiedAt: u.emailVerifiedAt,
        blockedAt: u.blockedAt,
        blockedBy: u.blockedBy,
        createdAt: u.createdAt,
        profile: u.profile
          ? {
              userName: u.profile.userName,
              displayName: u.profile.displayName,
            }
          : null,
      }));

      return Promise.resolve({
        items: pageItems,
        totalItems,
      });
    },
  );

  suspendUser: jest.MockedFunction<IAdminUserRepository["suspendUser"]> =
    jest.fn((input: AdminSuspendUserInput): Promise<AdminSuspendUserResult> => {
      const user = this.usersById.get(input.targetUserId);
      if (!user) {
        return Promise.reject(
          new ResourceNotFoundException("User account was not found."),
        );
      }

      try {
        assertAdminCanSuspendUser(
          {
            userId: user.id,
            role: user.role,
            status: user.status,
            erasureCompletedAt: user.erasureCompletedAt,
          },
          input.adminUserId,
        );
      } catch (error) {
        return Promise.reject(
          error instanceof Error ? error : new Error("Suspend rejected."),
        );
      }

      user.status = AccountStatus.BLOCKED;
      user.blockedAt = input.blockedAt;
      user.blockedBy = input.adminUserId;
      user.updatedAt = new Date();

      return Promise.resolve({
        userId: user.id,
        status: AccountStatus.BLOCKED,
        blockedAt: input.blockedAt,
        blockedBy: input.adminUserId,
      });
    });

  reactivateUser: jest.MockedFunction<IAdminUserRepository["reactivateUser"]> =
    jest.fn(
      (input: AdminReactivateUserInput): Promise<AdminReactivateUserResult> => {
        const user = this.usersById.get(input.targetUserId);
        if (!user) {
          return Promise.reject(
            new ResourceNotFoundException("User account was not found."),
          );
        }

        try {
          assertAdminCanReactivateUser({
            role: user.role,
            status: user.status,
            emailVerifiedAt: user.emailVerifiedAt,
            erasureRequestedAt: user.erasureRequestedAt,
            erasureCancelledAt: user.erasureCancelledAt,
            erasureCompletedAt: user.erasureCompletedAt,
          });
        } catch (error) {
          return Promise.reject(
            error instanceof Error ? error : new Error("Reactivate rejected."),
          );
        }

        user.status = AccountStatus.ACTIVE;
        user.blockedAt = null;
        user.blockedBy = null;
        user.updatedAt = new Date();

        return Promise.resolve({
          userId: user.id,
          status: AccountStatus.ACTIVE,
        });
      },
    );
}
