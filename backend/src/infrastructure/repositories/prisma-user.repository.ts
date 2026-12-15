import { Injectable } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import {
  AccountStatus as PrismaAccountStatus,
  AuthProvider as PrismaAuthProvider,
  Prisma,
  User as PrismaUserRecord,
  UserRole as PrismaUserRole,
} from "../../../generated/prisma/client";
import { UserEntity } from "../../domain/entities/user.entity";
import { AuthProvider } from "../../domain/enums/auth-provider.enum";
import {
  AccountErasurePendingException,
  AccountInactiveException,
  AccountSuspendedException,
  EmailAlreadyRegisteredException,
  GoogleAuthFailedException,
  GoogleIdentityAlreadyLinkedException,
  UsernameTakenException,
} from "../../domain/exceptions/domain.exception";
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
  SessionUserRecord,
  VerificationUserRecord,
} from "../../domain/repositories/user.repository.interface";
import { PrismaService } from "../database/prisma/prisma.service";
import { UserPrismaMapper } from "../mappers/user-prisma.mapper";
import {
  BasePrismaRepository,
  PrismaModelDelegate,
} from "./base-prisma.repository";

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
      include: { profile: true },
    });

    return user ? UserPrismaMapper.toEntity(user) : null;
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

        this.assertEligibleForExternalLink(existingUser);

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

  private assertEligibleForExternalLink(user: {
    status: PrismaAccountStatus;
    erasureRequestedAt: Date | null;
    erasureScheduledAt: Date | null;
    erasureCompletedAt: Date | null;
  }): void {
    if (user.status === PrismaAccountStatus.BLOCKED) {
      throw new AccountSuspendedException();
    }

    if (user.status === PrismaAccountStatus.INACTIVE) {
      if (
        user.erasureRequestedAt &&
        !user.erasureCompletedAt &&
        user.erasureScheduledAt &&
        user.erasureScheduledAt.getTime() > Date.now()
      ) {
        throw new AccountErasurePendingException(
          user.erasureRequestedAt,
          user.erasureScheduledAt,
        );
      }

      throw new AccountInactiveException();
    }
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
