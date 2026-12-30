import { Injectable } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import {
  AccountStatus as PrismaAccountStatus,
  AuthProvider as PrismaAuthProvider,
  ClubMembershipRole as PrismaClubMembershipRole,
  ClubMembershipStatus as PrismaClubMembershipStatus,
  ClubStatus as PrismaClubStatus,
  Prisma,
  User as PrismaUserRecord,
  UserRole as PrismaUserRole,
} from "../../../generated/prisma/client";
import {
  UserEntity,
  UserProfileEntity,
} from "../../domain/entities/user.entity";
import { AccountStatus } from "../../domain/enums/account-status.enum";
import { AuthProvider } from "../../domain/enums/auth-provider.enum";
import {
  AccessTokenUnauthorizedException,
  EmailAlreadyRegisteredException,
  ErasureCancellationExpiredException,
  GoogleAuthFailedException,
  GoogleIdentityAlreadyLinkedException,
  SoleClubManagerAccountLifecycleException,
  UsernameTakenException,
  VerificationTokenInvalidException,
} from "../../domain/exceptions/domain.exception";
import {
  assertAccountCanLogin,
  assertAccountNotSuspendedOrInactive,
} from "../../domain/policies/account-lifecycle.policy";
import type {
  AccountErasureStatusRecord,
  CancelAccountErasureInput,
  CancelAccountErasureResult,
  DeactivateOwnAccountResult,
  IAccountLifecycleRepository,
  RequestAccountErasureInput,
  RequestAccountErasureResult,
} from "../../domain/repositories/account-lifecycle.repository.interface";
import { IBaseRepository } from "../../domain/repositories/base.repository.interface";
import {
  CreateGoogleUserInput,
  CreateGoogleUserResult,
  GoogleAuthUserRecord,
  IGoogleAuthRepository,
  LinkExternalIdentityInput,
  LinkExternalIdentityResult,
} from "../../domain/repositories/google-auth.repository.interface";
import {
  ActivatePendingUserOutcome,
  CreatedPendingUser,
  CreatePendingUserInput,
  IUserRepository,
  LoginUserRecord,
  PasswordResetUserRecord,
  PublicUserProfileRecord,
  SessionUserRecord,
  UpdateOwnProfileInput,
  VerificationUserRecord,
} from "../../domain/repositories/user.repository.interface";
import { isPrismaRecordNotFoundError } from "../database/prisma/prisma-error.util";
import { PrismaService } from "../database/prisma/prisma.service";
import { UserPrismaMapper } from "../mappers/user-prisma.mapper";
import {
  BasePrismaRepository,
  PrismaModelDelegate,
} from "./base-prisma.repository";

const CANCEL_ERASURE_TX_MAX_WAIT_MS = 5_000;
const CANCEL_ERASURE_TX_TIMEOUT_MS = 10_000;
const CANCEL_ERASURE_LOCK_TIMEOUT_MS = "3000";
const CANCEL_ERASURE_STATEMENT_TIMEOUT_MS = "4000";
const CANCEL_ERASURE_IDLE_IN_TX_TIMEOUT_MS = "4000";

@Injectable()
export class PrismaUserRepository
  extends BasePrismaRepository<
    PrismaUserRecord,
    Prisma.UserWhereUniqueInput,
    Prisma.UserWhereInput,
    Prisma.UserCreateInput,
    Prisma.UserUpdateInput
  >
  implements
    IUserRepository,
    IGoogleAuthRepository,
    IAccountLifecycleRepository,
    IBaseRepository<UserEntity>
{
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  protected getModelDelegate(
    tx?: Prisma.TransactionClient,
  ): PrismaModelDelegate<
    PrismaUserRecord,
    Prisma.UserWhereUniqueInput,
    Prisma.UserWhereInput,
    Prisma.UserCreateInput,
    Prisma.UserUpdateInput
  > {
    return (tx ?? this.prisma).user;
  }

  async findById(id: string): Promise<UserEntity | null> {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: {
        profile: true,
        playerProfile: { select: { id: true } },
        clubMemberships: {
          where: {
            status: PrismaClubMembershipStatus.ACTIVE,
            club: { status: PrismaClubStatus.ACTIVE },
          },
          take: 1,
          select: {
            id: true,
            clubId: true,
            role: true,
            joinedAt: true,
            club: { select: { name: true } },
          },
        },
      },
    });

    return user ? UserPrismaMapper.toEntity(user) : null;
  }

  private async assertNotSoleActiveClubManager(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<void> {
    if (!tx.clubMembership || typeof tx.clubMembership.findFirst !== "function") {
      return;
    }

    const activeManagerMembership = await tx.clubMembership.findFirst({
      where: {
        userId,
        role: PrismaClubMembershipRole.MANAGER,
        status: PrismaClubMembershipStatus.ACTIVE,
        club: { status: PrismaClubStatus.ACTIVE },
      },
      select: { id: true },
    });

    if (activeManagerMembership) {
      throw new SoleClubManagerAccountLifecycleException();
    }
  }

  async deactivateOwnAccount(
    userId: string,
  ): Promise<DeactivateOwnAccountResult> {
    return this.runInTransaction(async (tx) => {
      const snapshot = await this.lockUserLifecycleSnapshot(tx, userId);

      assertAccountCanLogin({
        status: UserPrismaMapper.toAccountStatus(snapshot.status),
        emailVerifiedAt: snapshot.emailVerifiedAt,
        erasureRequestedAt: snapshot.erasureRequestedAt,
        erasureScheduledAt: snapshot.erasureScheduledAt,
        erasureCompletedAt: snapshot.erasureCompletedAt,
      });

      await this.assertNotSoleActiveClubManager(tx, userId);

      const updated = await tx.user.update({
        where: { id: userId },
        data: {
          status: PrismaAccountStatus.INACTIVE,
        },
        select: {
          id: true,
          status: true,
        },
      });

      return {
        userId: updated.id,
        status: AccountStatus.INACTIVE,
      };
    });
  }

  async requestAccountErasure(
    input: RequestAccountErasureInput,
  ): Promise<RequestAccountErasureResult> {
    return this.runInTransaction(async (tx) => {
      const snapshot = await this.lockUserLifecycleSnapshot(tx, input.userId);

      assertAccountCanLogin(
        {
          status: UserPrismaMapper.toAccountStatus(snapshot.status),
          emailVerifiedAt: snapshot.emailVerifiedAt,
          erasureRequestedAt: snapshot.erasureRequestedAt,
          erasureScheduledAt: snapshot.erasureScheduledAt,
          erasureCompletedAt: snapshot.erasureCompletedAt,
        },
        input.requestedAt.getTime(),
      );

      await this.assertNotSoleActiveClubManager(tx, input.userId);

      const updated = await tx.user.update({
        where: { id: input.userId },
        data: {
          status: PrismaAccountStatus.INACTIVE,
          erasureRequestedAt: input.requestedAt,
          erasureScheduledAt: input.scheduledAt,
          erasureCancelledAt: null,
        },
        select: {
          id: true,
          status: true,
          erasureRequestedAt: true,
          erasureScheduledAt: true,
        },
      });

      return {
        userId: updated.id,
        status: AccountStatus.INACTIVE,
        erasureRequestedAt: updated.erasureRequestedAt ?? input.requestedAt,
        erasureScheduledAt: updated.erasureScheduledAt ?? input.scheduledAt,
      };
    });
  }

  async cancelAccountErasure(
    input: CancelAccountErasureInput,
  ): Promise<CancelAccountErasureResult> {
    return this.runInTransaction(
      async (tx) => {
        // Bound lock waits, SQL execution, and idle gaps on the PostgreSQL
        // server itself (< 15s Redis lease) so a Node.js event-loop pause
        // after confirmReservation() cannot commit PG after lease expiry.
        if (typeof tx.$executeRaw === "function") {
          await tx.$executeRaw`SELECT set_config('lock_timeout', ${CANCEL_ERASURE_LOCK_TIMEOUT_MS}, true), set_config('statement_timeout', ${CANCEL_ERASURE_STATEMENT_TIMEOUT_MS}, true), set_config('idle_in_transaction_session_timeout', ${CANCEL_ERASURE_IDLE_IN_TX_TIMEOUT_MS}, true)`;
        }

        const snapshot = await this.lockUserLifecycleSnapshot(
          tx,
          input.userId,
          () => new VerificationTokenInvalidException(),
        );

        const status = UserPrismaMapper.toAccountStatus(snapshot.status);
        const isPendingErasure =
          (status === AccountStatus.INACTIVE ||
            status === AccountStatus.BLOCKED) &&
          snapshot.erasureCompletedAt === null &&
          snapshot.erasureCancelledAt === null &&
          snapshot.erasureRequestedAt !== null &&
          snapshot.erasureScheduledAt !== null &&
          input.cancelledAt.getTime() < snapshot.erasureScheduledAt.getTime();

        if (!isPendingErasure) {
          throw new ErasureCancellationExpiredException();
        }

        if (input.confirmReservation) {
          const leaseStillOwned = await input.confirmReservation();
          if (!leaseStillOwned) {
            throw new VerificationTokenInvalidException();
          }
        }

        const nextStatus =
          status === AccountStatus.BLOCKED || snapshot.blockedAt !== null
            ? PrismaAccountStatus.BLOCKED
            : snapshot.emailVerifiedAt !== null
              ? PrismaAccountStatus.ACTIVE
              : snapshot.status;

        const updated = await tx.user.update({
          where: { id: input.userId },
          data: {
            status: nextStatus,
            erasureCancelledAt: input.cancelledAt,
            erasureScheduledAt: null,
          },
          select: {
            id: true,
            status: true,
            erasureCancelledAt: true,
          },
        });

        return {
          userId: updated.id,
          accountStatus: UserPrismaMapper.toAccountStatus(updated.status),
          erasureCancelledAt: updated.erasureCancelledAt ?? input.cancelledAt,
        };
      },
      {
        maxWait: CANCEL_ERASURE_TX_MAX_WAIT_MS,
        timeout: CANCEL_ERASURE_TX_TIMEOUT_MS,
      },
    );
  }

  async findErasureStatusByUserId(
    userId: string,
  ): Promise<AccountErasureStatusRecord | null> {
    const record = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        erasureRequestedAt: true,
        erasureScheduledAt: true,
        erasureCancelledAt: true,
        erasureCompletedAt: true,
      },
    });

    if (!record) {
      return null;
    }

    return {
      erasureRequestedAt: record.erasureRequestedAt,
      erasureScheduledAt: record.erasureScheduledAt,
      erasureCancelledAt: record.erasureCancelledAt,
      erasureCompletedAt: record.erasureCompletedAt,
    };
  }

  private async lockUserLifecycleSnapshot(
    tx: Prisma.TransactionClient,
    userId: string,
    onMissing: () => Error = () => new AccessTokenUnauthorizedException(),
  ): Promise<{
    status: PrismaAccountStatus;
    emailVerifiedAt: Date | null;
    blockedAt: Date | null;
    erasureRequestedAt: Date | null;
    erasureScheduledAt: Date | null;
    erasureCancelledAt: Date | null;
    erasureCompletedAt: Date | null;
  }> {
    let snapshot: {
      status: PrismaAccountStatus;
      emailVerifiedAt: Date | null;
      blockedAt: Date | null;
      erasureRequestedAt: Date | null;
      erasureScheduledAt: Date | null;
      erasureCancelledAt: Date | null;
      erasureCompletedAt: Date | null;
    } | null = null;

    if (typeof tx.$queryRaw === "function") {
      const lockedRows = await tx.$queryRaw<
        Array<{
          status: PrismaAccountStatus;
          email_verified_at: Date | null;
          blocked_at: Date | null;
          erasure_requested_at: Date | null;
          erasure_scheduled_at: Date | null;
          erasure_cancelled_at: Date | null;
          erasure_completed_at: Date | null;
        }>
      >`SELECT status, email_verified_at, blocked_at, erasure_requested_at, erasure_scheduled_at, erasure_cancelled_at, erasure_completed_at FROM users WHERE id = ${userId}::uuid FOR UPDATE`;

      if (lockedRows.length > 0) {
        const row = lockedRows[0];
        snapshot = {
          status: row.status,
          emailVerifiedAt: row.email_verified_at,
          blockedAt: row.blocked_at,
          erasureRequestedAt: row.erasure_requested_at,
          erasureScheduledAt: row.erasure_scheduled_at,
          erasureCancelledAt: row.erasure_cancelled_at,
          erasureCompletedAt: row.erasure_completed_at,
        };
      }
    } else {
      snapshot = await tx.user.findUnique({
        where: { id: userId },
        select: {
          status: true,
          emailVerifiedAt: true,
          blockedAt: true,
          erasureRequestedAt: true,
          erasureScheduledAt: true,
          erasureCancelledAt: true,
          erasureCompletedAt: true,
        },
      });
    }

    if (!snapshot) {
      throw onMissing();
    }

    return snapshot;
  }

  private static readonly OWN_PROFILE_SELECT = {
    id: true,
    userId: true,
    userName: true,
    displayName: true,
    phoneNo: true,
    dateOfBirth: true,
    profileImage: true,
    bio: true,
    location: true,
    showOnlineStatus: true,
    lastSeenAt: true,
    createdAt: true,
    updatedAt: true,
  } as const;

  private static readonly PUBLIC_PROFILE_SELECT = {
    id: true,
    userId: true,
    userName: true,
    displayName: true,
    profileImage: true,
    bio: true,
    location: true,
    showOnlineStatus: true,
    lastSeenAt: true,
  } as const;

  async findOwnProfileByUserId(
    userId: string,
  ): Promise<UserProfileEntity | null> {
    const profile = await this.prisma.userProfile.findUnique({
      where: { userId },
      select: PrismaUserRepository.OWN_PROFILE_SELECT,
    });

    if (!profile) {
      return null;
    }

    return UserPrismaMapper.toProfileEntity(profile);
  }

  async findPublicProfileByUserId(
    userId: string,
  ): Promise<PublicUserProfileRecord | null> {
    const profile = await this.prisma.userProfile.findFirst({
      where: {
        userId,
        user: {
          status: PrismaAccountStatus.ACTIVE,
          erasureCompletedAt: null,
        },
      },
      select: PrismaUserRepository.PUBLIC_PROFILE_SELECT,
    });

    if (!profile) {
      return null;
    }

    return {
      id: profile.id,
      userId: profile.userId,
      userName: profile.userName,
      displayName: profile.displayName,
      profileImage: profile.profileImage,
      bio: profile.bio,
      location: profile.location,
      showOnlineStatus: profile.showOnlineStatus,
      lastSeenAt: profile.lastSeenAt,
    };
  }

  async updateOwnProfileByUserId(
    userId: string,
    input: UpdateOwnProfileInput,
  ): Promise<UserProfileEntity | null> {
    const data: Prisma.UserProfileUpdateInput = {};

    if (input.userName !== undefined) {
      data.userName = input.userName;
    }
    if (input.displayName !== undefined) {
      data.displayName = input.displayName;
    }
    if (input.phoneNo !== undefined) {
      data.phoneNo = input.phoneNo;
    }
    if (input.dateOfBirth !== undefined) {
      data.dateOfBirth =
        input.dateOfBirth === null
          ? null
          : new Date(
              Date.UTC(
                input.dateOfBirth.getUTCFullYear(),
                input.dateOfBirth.getUTCMonth(),
                input.dateOfBirth.getUTCDate(),
              ),
            );
    }
    if (input.bio !== undefined) {
      data.bio = input.bio;
    }
    if (input.location !== undefined) {
      data.location = input.location;
    }
    if (input.showOnlineStatus !== undefined) {
      data.showOnlineStatus = input.showOnlineStatus;
    }

    try {
      const updated = await this.prisma.userProfile.update({
        where: { userId },
        data,
        select: PrismaUserRepository.OWN_PROFILE_SELECT,
      });

      return UserPrismaMapper.toProfileEntity(updated);
    } catch (error) {
      if (isPrismaRecordNotFoundError(error)) {
        return null;
      }

      if (this.isUniqueConstraintError(error)) {
        const fields = this.getUniqueConstraintFields(error);
        if (fields.some((field) => this.isUserNameConflict(field))) {
          throw new UsernameTakenException();
        }
      }

      throw error;
    }
  }

  async updateOwnProfileImageByUserId(
    userId: string,
    profileImage: string,
  ): Promise<{
    profile: UserProfileEntity;
    previousProfileImage: string | null;
  } | null> {
    try {
      return await this.runInTransaction(async (tx) => {
        let previousProfileImage: string | null;

        if (typeof tx.$queryRaw === "function") {
          const lockedRows = await tx.$queryRaw<
            Array<{ profile_image: string | null }>
          >`SELECT profile_image FROM user_profile WHERE user_id = ${userId}::uuid FOR UPDATE`;

          if (lockedRows.length === 0) {
            return null;
          }

          previousProfileImage = lockedRows[0].profile_image;
        } else {
          const existing = await tx.userProfile.findUnique({
            where: { userId },
            select: { profileImage: true },
          });

          if (!existing) {
            return null;
          }

          previousProfileImage = existing.profileImage;
        }

        const updated = await tx.userProfile.update({
          where: { userId },
          data: { profileImage },
          select: PrismaUserRepository.OWN_PROFILE_SELECT,
        });

        return {
          profile: UserPrismaMapper.toProfileEntity(updated),
          previousProfileImage,
        };
      });
    } catch (error) {
      if (isPrismaRecordNotFoundError(error)) {
        return null;
      }

      throw error;
    }
  }

  async existsById(id: string): Promise<boolean> {
    return this.existsRecord({ id });
  }

  async existsByEmail(email: string): Promise<boolean> {
    return this.existsRecord({ email });
  }

  async existsByUserName(userName: string): Promise<boolean> {
    const existing = await this.prisma.userProfile.findUnique({
      where: { userName },
      select: { id: true },
    });
    return existing !== null;
  }

  async createPendingUserWithProfile(
    input: CreatePendingUserInput,
  ): Promise<CreatedPendingUser> {
    try {
      return await this.runInTransaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email: input.email,
            passwordHash: input.passwordHash,
            role: PrismaUserRole.USER,
            status: PrismaAccountStatus.PENDING_VERIFICATION,
            emailVerifiedAt: null,
            profile: {
              create: {
                userName: input.userName,
                displayName: input.displayName,
              },
            },
          },
          include: {
            profile: true,
          },
        });

        return UserPrismaMapper.toCreatedPendingUser(user, input);
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        const fields = this.getUniqueConstraintFields(error);

        if (fields.some((field) => this.isEmailConflict(field))) {
          throw new EmailAlreadyRegisteredException();
        }
        if (fields.some((field) => this.isUserNameConflict(field))) {
          throw new UsernameTakenException();
        }
      }
      throw error;
    }
  }

  async findForVerificationByEmail(
    email: string,
  ): Promise<VerificationUserRecord | null> {
    return this.findVerificationUser({ email });
  }

  async findForVerificationById(
    userId: string,
  ): Promise<VerificationUserRecord | null> {
    return this.findVerificationUser({ id: userId });
  }

  async findForLoginByEmail(email: string): Promise<LoginUserRecord | null> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        role: true,
        status: true,
        emailVerifiedAt: true,
        erasureRequestedAt: true,
        erasureScheduledAt: true,
        erasureCompletedAt: true,
        profile: {
          select: {
            userName: true,
            displayName: true,
          },
        },
        playerProfile: { select: { id: true } },
        clubMemberships: {
          where: {
            status: PrismaClubMembershipStatus.ACTIVE,
            club: { status: PrismaClubStatus.ACTIVE },
          },
          take: 1,
          select: {
            id: true,
            clubId: true,
            role: true,
            joinedAt: true,
            club: { select: { name: true } },
          },
        },
      },
    });

    if (!user) {
      return null;
    }

    return UserPrismaMapper.toLoginUserRecord(user);
  }

  async findForSessionById(userId: string): Promise<SessionUserRecord | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
        emailVerifiedAt: true,
      },
    });

    if (!user) {
      return null;
    }

    return UserPrismaMapper.toSessionUserRecord(user);
  }

  async findForPasswordResetByEmail(
    email: string,
  ): Promise<PasswordResetUserRecord | null> {
    return this.findVerificationUser({ email });
  }

  async findForPasswordResetById(
    userId: string,
  ): Promise<PasswordResetUserRecord | null> {
    return this.findVerificationUser({ id: userId });
  }

  async updatePasswordHash(
    userId: string,
    passwordHash: string,
  ): Promise<boolean> {
    const updated = await this.prisma.user.updateMany({
      where: {
        id: userId,
        status: PrismaAccountStatus.ACTIVE,
      },
      data: {
        passwordHash,
      },
    });

    return updated.count === 1;
  }

  private async findVerificationUser(
    where: Prisma.UserWhereUniqueInput,
  ): Promise<VerificationUserRecord | null> {
    const user = await this.prisma.user.findUnique({
      where,
      select: {
        id: true,
        email: true,
        status: true,
        emailVerifiedAt: true,
        profile: {
          select: {
            displayName: true,
          },
        },
      },
    });

    if (!user) {
      return null;
    }

    return UserPrismaMapper.toVerificationUserRecord(user);
  }

  async activatePendingUser(
    userId: string,
    emailVerifiedAt: Date,
  ): Promise<ActivatePendingUserOutcome> {
    return this.runInTransaction(async (tx) => {
      const updated = await tx.user.updateMany({
        where: {
          id: userId,
          status: PrismaAccountStatus.PENDING_VERIFICATION,
        },
        data: {
          status: PrismaAccountStatus.ACTIVE,
          emailVerifiedAt,
        },
      });

      const user = await tx.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          status: true,
          emailVerifiedAt: true,
        },
      });

      if (!user) {
        return { status: "NOT_FOUND" };
      }

      const mapped = UserPrismaMapper.toVerificationUserRecord(user);

      if (updated.count === 1) {
        return { status: "ACTIVATED", user: mapped };
      }

      switch (user.status) {
        case PrismaAccountStatus.ACTIVE:
          return { status: "ALREADY_ACTIVE", user: mapped };
        case PrismaAccountStatus.BLOCKED:
          return { status: "BLOCKED", user: mapped };
        case PrismaAccountStatus.INACTIVE:
          return { status: "INACTIVE", user: mapped };
        case PrismaAccountStatus.PENDING_VERIFICATION:
          return { status: "NOT_FOUND" };
      }
    });
  }

  async findByExternalIdentity(
    provider: AuthProvider,
    providerUserId: string,
  ): Promise<GoogleAuthUserRecord | null> {
    const prismaProvider = this.toPrismaProvider(provider);
    const identity = await this.prisma.externalAuthIdentity.findUnique({
      where: {
        provider_providerUserId: {
          provider: prismaProvider,
          providerUserId,
        },
      },
      select: {
        providerUserId: true,
        user: {
          select: this.buildGoogleAuthUserSelect(prismaProvider),
        },
      },
    });

    if (!identity) {
      return null;
    }

    return UserPrismaMapper.toGoogleAuthUserRecord(
      identity.user,
      identity.providerUserId,
    );
  }

  async findForGoogleAuthByEmail(
    provider: AuthProvider,
    email: string,
  ): Promise<GoogleAuthUserRecord | null> {
    const prismaProvider = this.toPrismaProvider(provider);
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: this.buildGoogleAuthUserSelect(prismaProvider),
    });

    if (!user) {
      return null;
    }

    return UserPrismaMapper.toGoogleAuthUserRecord(user);
  }

  async createGoogleUserWithProfile(
    input: CreateGoogleUserInput,
  ): Promise<CreateGoogleUserResult> {
    const prismaProvider = this.toPrismaProvider(input.provider);
    const existingProfiles = await this.prisma.userProfile.findMany({
      where: {
        userName: {
          in: input.userNameCandidates,
        },
      },
      select: {
        userName: true,
      },
    });

    const takenUserNames = new Set(
      existingProfiles.map((profile) => profile.userName),
    );
    const basePrefix = (input.userNameCandidates[0] ?? "player").slice(0, 40);
    const candidates = [
      ...input.userNameCandidates.filter(
        (candidate) => !takenUserNames.has(candidate),
      ),
      `${basePrefix}_${randomBytes(3).toString("hex")}`,
      `${basePrefix}_${randomBytes(3).toString("hex")}`,
      `${basePrefix}_${randomBytes(3).toString("hex")}`,
    ];

    for (const userName of candidates) {
      try {
        const createdUser = await this.runInTransaction(async (tx) => {
          return tx.user.create({
            data: {
              email: input.email,
              passwordHash: null,
              role: PrismaUserRole.USER,
              status: PrismaAccountStatus.ACTIVE,
              emailVerifiedAt: input.emailVerifiedAt,
              profile: {
                create: {
                  userName,
                  displayName: input.displayName,
                },
              },
              externalAuthIdentities: {
                create: {
                  provider: prismaProvider,
                  providerUserId: input.providerUserId,
                },
              },
            },
            select: this.buildGoogleAuthUserSelect(prismaProvider),
          });
        });

        const mapped = UserPrismaMapper.toGoogleAuthUserRecord(
          createdUser,
          input.providerUserId,
        );
        if (!mapped) {
          throw new GoogleAuthFailedException();
        }

        return {
          user: mapped,
          createdNewUser: true,
          promotedFromPending: false,
        };
      } catch (error) {
        if (!this.isUniqueConstraintError(error)) {
          throw error;
        }

        const fields = this.getUniqueConstraintFields(error);
        if (fields.some((field) => this.isUserNameConflict(field))) {
          continue;
        }

        if (
          fields.some(
            (field) =>
              this.isEmailConflict(field) ||
              this.isExternalIdentityConflict(field),
          )
        ) {
          return this.resolveCreateGoogleUserConflict(input);
        }

        throw error;
      }
    }

    throw new UsernameTakenException();
  }

  async linkExternalIdentity(
    input: LinkExternalIdentityInput,
  ): Promise<LinkExternalIdentityResult> {
    const prismaProvider = this.toPrismaProvider(input.provider);

    try {
      return await this.runInTransaction(async (tx) => {
        const existingUser = await tx.user.findUnique({
          where: { id: input.userId },
          select: this.buildGoogleAuthUserSelect(prismaProvider),
        });

        if (!existingUser || !existingUser.profile) {
          throw new GoogleAuthFailedException();
        }

        assertAccountNotSuspendedOrInactive({
          status: UserPrismaMapper.toAccountStatus(existingUser.status),
          erasureRequestedAt: existingUser.erasureRequestedAt,
          erasureScheduledAt: existingUser.erasureScheduledAt,
          erasureCompletedAt: existingUser.erasureCompletedAt,
        });

        const existingLink = existingUser.externalAuthIdentities?.[0];
        if (existingLink) {
          if (existingLink.providerUserId === input.providerUserId) {
            const mappedExisting = UserPrismaMapper.toGoogleAuthUserRecord(
              existingUser,
              existingLink.providerUserId,
            );
            if (!mappedExisting) {
              throw new GoogleAuthFailedException();
            }
            return {
              user: mappedExisting,
              promotedFromPending: false,
            };
          }

          throw new GoogleIdentityAlreadyLinkedException();
        }

        const promoted = await tx.user.updateMany({
          where: {
            id: input.userId,
            status: PrismaAccountStatus.PENDING_VERIFICATION,
          },
          data: {
            status: PrismaAccountStatus.ACTIVE,
            emailVerifiedAt: input.emailVerifiedAt,
            passwordHash: null,
          },
        });

        if (promoted.count === 0 && existingUser.emailVerifiedAt === null) {
          await tx.user.updateMany({
            where: {
              id: input.userId,
              status: PrismaAccountStatus.ACTIVE,
              emailVerifiedAt: null,
            },
            data: {
              emailVerifiedAt: input.emailVerifiedAt,
            },
          });
        }

        await tx.externalAuthIdentity.create({
          data: {
            userId: input.userId,
            provider: prismaProvider,
            providerUserId: input.providerUserId,
          },
        });

        const updatedUser = await tx.user.findUnique({
          where: { id: input.userId },
          select: this.buildGoogleAuthUserSelect(prismaProvider),
        });

        const mapped = updatedUser
          ? UserPrismaMapper.toGoogleAuthUserRecord(
              updatedUser,
              input.providerUserId,
            )
          : null;

        if (!mapped) {
          throw new GoogleAuthFailedException();
        }

        return {
          user: mapped,
          promotedFromPending: promoted.count === 1,
        };
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        const linked = await this.findByExternalIdentity(
          input.provider,
          input.providerUserId,
        );
        if (linked && linked.userId === input.userId) {
          return {
            user: linked,
            promotedFromPending: false,
          };
        }

        throw new GoogleIdentityAlreadyLinkedException();
      }
      throw error;
    }
  }

  private async resolveCreateGoogleUserConflict(
    input: CreateGoogleUserInput,
  ): Promise<CreateGoogleUserResult> {
    const linked = await this.findByExternalIdentity(
      input.provider,
      input.providerUserId,
    );
    if (linked) {
      return {
        user: linked,
        createdNewUser: false,
        promotedFromPending: false,
      };
    }

    const byEmail = await this.findForGoogleAuthByEmail(
      input.provider,
      input.email,
    );
    if (!byEmail) {
      throw new GoogleIdentityAlreadyLinkedException();
    }

    if (
      byEmail.linkedProviderUserId !== null &&
      byEmail.linkedProviderUserId !== input.providerUserId
    ) {
      throw new GoogleIdentityAlreadyLinkedException();
    }

    const linkResult = await this.linkExternalIdentity({
      userId: byEmail.userId,
      provider: input.provider,
      providerUserId: input.providerUserId,
      emailVerifiedAt: input.emailVerifiedAt,
    });

    return {
      user: linkResult.user,
      createdNewUser: false,
      promotedFromPending: linkResult.promotedFromPending,
    };
  }

  private buildGoogleAuthUserSelect(provider: PrismaAuthProvider) {
    return {
      id: true,
      email: true,
      role: true,
      status: true,
      emailVerifiedAt: true,
      erasureRequestedAt: true,
      erasureScheduledAt: true,
      erasureCompletedAt: true,
      profile: {
        select: {
          userName: true,
          displayName: true,
        },
      },
      externalAuthIdentities: {
        where: { provider },
        select: { providerUserId: true },
        take: 1,
      },
    } as const;
  }

  private toPrismaProvider(provider: AuthProvider): PrismaAuthProvider {
    switch (provider) {
      case AuthProvider.GOOGLE:
        return PrismaAuthProvider.GOOGLE;
    }
  }

  private isEmailConflict(field: string): boolean {
    const normalized = field.toLowerCase();
    return normalized === "email" || normalized === "users_email_key";
  }

  private isUserNameConflict(field: string): boolean {
    const normalized = field.toLowerCase();
    return (
      normalized === "user_name" ||
      normalized === "username" ||
      normalized === "user_profile_user_name_key"
    );
  }

  private isExternalIdentityConflict(field: string): boolean {
    const normalized = field.toLowerCase();
    return (
      normalized === "provider_user_id" ||
      normalized === "provider" ||
      normalized === "external_auth_identities_provider_provider_user_id_key" ||
      normalized === "external_auth_identities_user_id_provider_key"
    );
  }
}
