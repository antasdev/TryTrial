import { Module } from "@nestjs/common";
import { ACCOUNT_LIFECYCLE_REPOSITORY } from "../../domain/repositories/account-lifecycle.repository.interface";
import { ADMIN_SEED_REPOSITORY } from "../../domain/repositories/admin-seed.repository.interface";
import { ADMIN_USER_REPOSITORY } from "../../domain/repositories/admin-user.repository.interface";
import { GOOGLE_AUTH_REPOSITORY } from "../../domain/repositories/google-auth.repository.interface";
import { CLUB_INVITATION_REPOSITORY } from "../../domain/repositories/club-invitation.repository.interface";
import { CLUB_JOIN_REQUEST_REPOSITORY } from "../../domain/repositories/club-join-request.repository.interface";
import { CLUB_MANAGER_TRANSFER_REPOSITORY } from "../../domain/repositories/club-manager-transfer.repository.interface";
import { CLUB_MEMBERSHIP_REPOSITORY } from "../../domain/repositories/club-membership.repository.interface";
import { CLUB_REPOSITORY } from "../../domain/repositories/club.repository.interface";
import { PLAYER_PROFILE_REPOSITORY } from "../../domain/repositories/player-profile.repository.interface";
import { MANAGER_APPLICATION_REPOSITORY } from "../../domain/repositories/manager-application.repository.interface";
import { UPLOAD_AUTHORIZATION_REPOSITORY } from "../../domain/repositories/upload-authorization.repository.interface";
import { USER_BLOCK_REPOSITORY } from "../../domain/repositories/user-block.repository.interface";
import { USER_REPOSITORY } from "../../domain/repositories/user.repository.interface";
import { PrismaService } from "../../infrastructure/database/prisma/prisma.service";
import { PrismaAdminSeedRepository } from "../../infrastructure/repositories/prisma-admin-seed.repository";
import { PrismaAdminUserRepository } from "../../infrastructure/repositories/prisma-admin-user.repository";
import { PrismaClubInvitationRepository } from "../../infrastructure/repositories/prisma-club-invitation.repository";
import { PrismaClubJoinRequestRepository } from "../../infrastructure/repositories/prisma-club-join-request.repository";
import { PrismaClubManagerTransferRepository } from "../../infrastructure/repositories/prisma-club-manager-transfer.repository";
import { PrismaClubMembershipRepository } from "../../infrastructure/repositories/prisma-club-membership.repository";
import { PrismaClubRepository } from "../../infrastructure/repositories/prisma-club.repository";
import { PrismaManagerApplicationRepository } from "../../infrastructure/repositories/prisma-manager-application.repository";
import { PrismaPlayerProfileRepository } from "../../infrastructure/repositories/prisma-player-profile.repository";
import { PrismaUploadAuthorizationRepository } from "../../infrastructure/repositories/prisma-upload-authorization.repository";
import { PrismaUserBlockRepository } from "../../infrastructure/repositories/prisma-user-block.repository";
import { PrismaUserRepository } from "../../infrastructure/repositories/prisma-user.repository";

@Module({
  providers: [
    PrismaService,
    PrismaUserRepository,
    PrismaUserBlockRepository,
    PrismaPlayerProfileRepository,
    PrismaClubRepository,
    PrismaClubInvitationRepository,
    PrismaClubJoinRequestRepository,
    PrismaClubMembershipRepository,
    PrismaClubManagerTransferRepository,
    PrismaManagerApplicationRepository,
    PrismaUploadAuthorizationRepository,
    PrismaAdminSeedRepository,
    PrismaAdminUserRepository,
    {
      provide: USER_REPOSITORY,
      useExisting: PrismaUserRepository,
    },
    {
      provide: USER_BLOCK_REPOSITORY,
      useExisting: PrismaUserBlockRepository,
    },
    {
      provide: PLAYER_PROFILE_REPOSITORY,
      useExisting: PrismaPlayerProfileRepository,
    },
    {
      provide: CLUB_REPOSITORY,
      useExisting: PrismaClubRepository,
    },
    {
      provide: CLUB_INVITATION_REPOSITORY,
      useExisting: PrismaClubInvitationRepository,
    },
    {
      provide: CLUB_JOIN_REQUEST_REPOSITORY,
      useExisting: PrismaClubJoinRequestRepository,
    },
    {
      provide: CLUB_MEMBERSHIP_REPOSITORY,
      useExisting: PrismaClubMembershipRepository,
    },
    {
      provide: CLUB_MANAGER_TRANSFER_REPOSITORY,
      useExisting: PrismaClubManagerTransferRepository,
    },
    {
      provide: MANAGER_APPLICATION_REPOSITORY,
      useExisting: PrismaManagerApplicationRepository,
    },
    {
      provide: UPLOAD_AUTHORIZATION_REPOSITORY,
      useExisting: PrismaUploadAuthorizationRepository,
    },
    {
      provide: GOOGLE_AUTH_REPOSITORY,
      useExisting: PrismaUserRepository,
    },
    {
      provide: ACCOUNT_LIFECYCLE_REPOSITORY,
      useExisting: PrismaUserRepository,
    },
    {
      provide: ADMIN_SEED_REPOSITORY,
      useExisting: PrismaAdminSeedRepository,
    },
    {
      provide: ADMIN_USER_REPOSITORY,
      useExisting: PrismaAdminUserRepository,
    },
  ],
  exports: [
    PrismaService,
    PrismaUserRepository,
    PrismaUserBlockRepository,
    PrismaPlayerProfileRepository,
    PrismaClubRepository,
    PrismaClubInvitationRepository,
    PrismaClubJoinRequestRepository,
    PrismaClubMembershipRepository,
    PrismaClubManagerTransferRepository,
    PrismaManagerApplicationRepository,
    PrismaUploadAuthorizationRepository,
    PrismaAdminSeedRepository,
    PrismaAdminUserRepository,
    USER_REPOSITORY,
    USER_BLOCK_REPOSITORY,
    PLAYER_PROFILE_REPOSITORY,
    CLUB_REPOSITORY,
    CLUB_INVITATION_REPOSITORY,
    CLUB_JOIN_REQUEST_REPOSITORY,
    CLUB_MEMBERSHIP_REPOSITORY,
    CLUB_MANAGER_TRANSFER_REPOSITORY,
    MANAGER_APPLICATION_REPOSITORY,
    UPLOAD_AUTHORIZATION_REPOSITORY,
    GOOGLE_AUTH_REPOSITORY,
    ACCOUNT_LIFECYCLE_REPOSITORY,
    ADMIN_SEED_REPOSITORY,
    ADMIN_USER_REPOSITORY,
  ],
})
export class DatabaseModule {}
