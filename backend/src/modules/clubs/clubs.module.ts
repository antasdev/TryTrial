import { Module } from "@nestjs/common";
import {
  APP_LOGGER,
  type IAppLogger,
} from "../../application/interfaces/app-logger.interface";
import {
  FILE_STORAGE_SERVICE,
  type IFileStorageService,
} from "../../application/interfaces/file-storage-service.interface";
import { ClubMediaStorageService } from "../../application/uploads/club-media-storage.service";
import {
  AcceptClubInvitationUseCase,
  CancelClubInvitationUseCase,
  DeclineClubInvitationUseCase,
  InviteUserToClubUseCase,
  ListReceivedInvitationsUseCase,
  ListSentInvitationsUseCase,
} from "../../application/use-cases/club-invitations.use-cases";
import {
  ApproveClubJoinRequestUseCase,
  CancelOwnJoinRequestUseCase,
  ListClubJoinRequestsUseCase,
  ListOwnJoinRequestsUseCase,
  RejectClubJoinRequestUseCase,
  SubmitClubJoinRequestUseCase,
} from "../../application/use-cases/club-join-requests.use-cases";
import {
  AcceptManagerTransferUseCase,
  CancelManagerTransferUseCase,
  GetCurrentManagerTransferUseCase,
  InitiateManagerTransferUseCase,
  RejectManagerTransferUseCase,
} from "../../application/use-cases/club-manager-transfers.use-cases";
import {
  GetOwnActiveMembershipUseCase,
  LeaveClubUseCase,
  ListActiveClubMembersUseCase,
  ListClubMembershipHistoryUseCase,
  ListOwnMembershipHistoryUseCase,
  RemoveClubMemberUseCase,
} from "../../application/use-cases/club-memberships.use-cases";
import { CreateClubUseCase } from "../../application/use-cases/create-club.use-case";
import { DeactivateClubUseCase } from "../../application/use-cases/deactivate-club.use-case";
import { DiscoverClubsUseCase } from "../../application/use-cases/discover-clubs.use-case";
import { GetClubDetailUseCase } from "../../application/use-cases/get-club-detail.use-case";
import { UpdateClubUseCase } from "../../application/use-cases/update-club.use-case";
import {
  CLUB_INVITATION_REPOSITORY,
  type IClubInvitationRepository,
} from "../../domain/repositories/club-invitation.repository.interface";
import {
  CLUB_JOIN_REQUEST_REPOSITORY,
  type IClubJoinRequestRepository,
} from "../../domain/repositories/club-join-request.repository.interface";
import {
  CLUB_MANAGER_TRANSFER_REPOSITORY,
  type IClubManagerTransferRepository,
} from "../../domain/repositories/club-manager-transfer.repository.interface";
import {
  CLUB_MEMBERSHIP_REPOSITORY,
  type IClubMembershipRepository,
} from "../../domain/repositories/club-membership.repository.interface";
import {
  CLUB_REPOSITORY,
  type IClubRepository,
} from "../../domain/repositories/club.repository.interface";
import { PinoAppLogger } from "../../infrastructure/logging/pino-app.logger";
import { ClubInvitationsController } from "../../presentation/http/controllers/club-invitations.controller";
import { ClubJoinRequestsController } from "../../presentation/http/controllers/club-join-requests.controller";
import { ClubManagerTransfersController } from "../../presentation/http/controllers/club-manager-transfers.controller";
import { ClubMembershipsController } from "../../presentation/http/controllers/club-memberships.controller";
import { ClubsController } from "../../presentation/http/controllers/clubs.controller";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { StorageModule } from "../storage/storage.module";

@Module({
  imports: [DatabaseModule, AuthModule, StorageModule],
  controllers: [
    ClubsController,
    ClubInvitationsController,
    ClubJoinRequestsController,
    ClubMembershipsController,
    ClubManagerTransfersController,
  ],
  providers: [
    {
      provide: APP_LOGGER,
      useClass: PinoAppLogger,
    },
    {
      provide: CreateClubUseCase,
      useFactory: (
        clubRepository: IClubRepository,
        clubMediaStorageService: ClubMediaStorageService,
        fileStorageService: IFileStorageService,
        logger: IAppLogger,
      ) =>
        new CreateClubUseCase(
          clubRepository,
          clubMediaStorageService,
          fileStorageService,
          logger,
        ),
      inject: [
        CLUB_REPOSITORY,
        ClubMediaStorageService,
        FILE_STORAGE_SERVICE,
        APP_LOGGER,
      ],
    },
    {
      provide: DiscoverClubsUseCase,
      useFactory: (
        clubRepository: IClubRepository,
        fileStorageService: IFileStorageService,
      ) => new DiscoverClubsUseCase(clubRepository, fileStorageService),
      inject: [CLUB_REPOSITORY, FILE_STORAGE_SERVICE],
    },
    {
      provide: GetClubDetailUseCase,
      useFactory: (
        clubRepository: IClubRepository,
        fileStorageService: IFileStorageService,
      ) => new GetClubDetailUseCase(clubRepository, fileStorageService),
      inject: [CLUB_REPOSITORY, FILE_STORAGE_SERVICE],
    },
    {
      provide: UpdateClubUseCase,
      useFactory: (
        clubRepository: IClubRepository,
        clubMediaStorageService: ClubMediaStorageService,
        fileStorageService: IFileStorageService,
        logger: IAppLogger,
      ) =>
        new UpdateClubUseCase(
          clubRepository,
          clubMediaStorageService,
          fileStorageService,
          logger,
        ),
      inject: [
        CLUB_REPOSITORY,
        ClubMediaStorageService,
        FILE_STORAGE_SERVICE,
        APP_LOGGER,
      ],
    },
    {
      provide: DeactivateClubUseCase,
      useFactory: (clubRepository: IClubRepository, logger: IAppLogger) =>
        new DeactivateClubUseCase(clubRepository, logger),
      inject: [CLUB_REPOSITORY, APP_LOGGER],
    },
    {
      provide: InviteUserToClubUseCase,
      useFactory: (
        invitationRepository: IClubInvitationRepository,
        logger: IAppLogger,
      ) => new InviteUserToClubUseCase(invitationRepository, logger),
      inject: [CLUB_INVITATION_REPOSITORY, APP_LOGGER],
    },
    {
      provide: ListReceivedInvitationsUseCase,
      useFactory: (
        invitationRepository: IClubInvitationRepository,
        fileStorageService: IFileStorageService,
      ) =>
        new ListReceivedInvitationsUseCase(
          invitationRepository,
          fileStorageService,
        ),
      inject: [CLUB_INVITATION_REPOSITORY, FILE_STORAGE_SERVICE],
    },
    {
      provide: ListSentInvitationsUseCase,
      useFactory: (
        invitationRepository: IClubInvitationRepository,
        fileStorageService: IFileStorageService,
      ) =>
        new ListSentInvitationsUseCase(
          invitationRepository,
          fileStorageService,
        ),
      inject: [CLUB_INVITATION_REPOSITORY, FILE_STORAGE_SERVICE],
    },
    {
      provide: AcceptClubInvitationUseCase,
      useFactory: (
        invitationRepository: IClubInvitationRepository,
        logger: IAppLogger,
      ) => new AcceptClubInvitationUseCase(invitationRepository, logger),
      inject: [CLUB_INVITATION_REPOSITORY, APP_LOGGER],
    },
    {
      provide: DeclineClubInvitationUseCase,
      useFactory: (
        invitationRepository: IClubInvitationRepository,
        logger: IAppLogger,
      ) => new DeclineClubInvitationUseCase(invitationRepository, logger),
      inject: [CLUB_INVITATION_REPOSITORY, APP_LOGGER],
    },
    {
      provide: CancelClubInvitationUseCase,
      useFactory: (
        invitationRepository: IClubInvitationRepository,
        logger: IAppLogger,
      ) => new CancelClubInvitationUseCase(invitationRepository, logger),
      inject: [CLUB_INVITATION_REPOSITORY, APP_LOGGER],
    },
    {
      provide: SubmitClubJoinRequestUseCase,
      useFactory: (
        joinRequestRepository: IClubJoinRequestRepository,
        logger: IAppLogger,
      ) => new SubmitClubJoinRequestUseCase(joinRequestRepository, logger),
      inject: [CLUB_JOIN_REQUEST_REPOSITORY, APP_LOGGER],
    },
    {
      provide: ListOwnJoinRequestsUseCase,
      useFactory: (
        joinRequestRepository: IClubJoinRequestRepository,
        fileStorageService: IFileStorageService,
      ) =>
        new ListOwnJoinRequestsUseCase(
          joinRequestRepository,
          fileStorageService,
        ),
      inject: [CLUB_JOIN_REQUEST_REPOSITORY, FILE_STORAGE_SERVICE],
    },
    {
      provide: CancelOwnJoinRequestUseCase,
      useFactory: (
        joinRequestRepository: IClubJoinRequestRepository,
        logger: IAppLogger,
      ) => new CancelOwnJoinRequestUseCase(joinRequestRepository, logger),
      inject: [CLUB_JOIN_REQUEST_REPOSITORY, APP_LOGGER],
    },
    {
      provide: ListClubJoinRequestsUseCase,
      useFactory: (
        joinRequestRepository: IClubJoinRequestRepository,
        fileStorageService: IFileStorageService,
      ) =>
        new ListClubJoinRequestsUseCase(
          joinRequestRepository,
          fileStorageService,
        ),
      inject: [CLUB_JOIN_REQUEST_REPOSITORY, FILE_STORAGE_SERVICE],
    },
    {
      provide: ApproveClubJoinRequestUseCase,
      useFactory: (
        joinRequestRepository: IClubJoinRequestRepository,
        logger: IAppLogger,
      ) => new ApproveClubJoinRequestUseCase(joinRequestRepository, logger),
      inject: [CLUB_JOIN_REQUEST_REPOSITORY, APP_LOGGER],
    },
    {
      provide: RejectClubJoinRequestUseCase,
      useFactory: (
        joinRequestRepository: IClubJoinRequestRepository,
        logger: IAppLogger,
      ) => new RejectClubJoinRequestUseCase(joinRequestRepository, logger),
      inject: [CLUB_JOIN_REQUEST_REPOSITORY, APP_LOGGER],
    },
    {
      provide: ListActiveClubMembersUseCase,
      useFactory: (
        membershipRepository: IClubMembershipRepository,
        fileStorageService: IFileStorageService,
      ) =>
        new ListActiveClubMembersUseCase(
          membershipRepository,
          fileStorageService,
        ),
      inject: [CLUB_MEMBERSHIP_REPOSITORY, FILE_STORAGE_SERVICE],
    },
    {
      provide: GetOwnActiveMembershipUseCase,
      useFactory: (
        membershipRepository: IClubMembershipRepository,
        fileStorageService: IFileStorageService,
      ) =>
        new GetOwnActiveMembershipUseCase(
          membershipRepository,
          fileStorageService,
        ),
      inject: [CLUB_MEMBERSHIP_REPOSITORY, FILE_STORAGE_SERVICE],
    },
    {
      provide: ListOwnMembershipHistoryUseCase,
      useFactory: (
        membershipRepository: IClubMembershipRepository,
        fileStorageService: IFileStorageService,
      ) =>
        new ListOwnMembershipHistoryUseCase(
          membershipRepository,
          fileStorageService,
        ),
      inject: [CLUB_MEMBERSHIP_REPOSITORY, FILE_STORAGE_SERVICE],
    },
    {
      provide: ListClubMembershipHistoryUseCase,
      useFactory: (
        membershipRepository: IClubMembershipRepository,
        fileStorageService: IFileStorageService,
      ) =>
        new ListClubMembershipHistoryUseCase(
          membershipRepository,
          fileStorageService,
        ),
      inject: [CLUB_MEMBERSHIP_REPOSITORY, FILE_STORAGE_SERVICE],
    },
    {
      provide: LeaveClubUseCase,
      useFactory: (
        membershipRepository: IClubMembershipRepository,
        logger: IAppLogger,
      ) => new LeaveClubUseCase(membershipRepository, logger),
      inject: [CLUB_MEMBERSHIP_REPOSITORY, APP_LOGGER],
    },
    {
      provide: RemoveClubMemberUseCase,
      useFactory: (
        membershipRepository: IClubMembershipRepository,
        logger: IAppLogger,
      ) => new RemoveClubMemberUseCase(membershipRepository, logger),
      inject: [CLUB_MEMBERSHIP_REPOSITORY, APP_LOGGER],
    },
    {
      provide: InitiateManagerTransferUseCase,
      useFactory: (
        transferRepository: IClubManagerTransferRepository,
        logger: IAppLogger,
      ) => new InitiateManagerTransferUseCase(transferRepository, logger),
      inject: [CLUB_MANAGER_TRANSFER_REPOSITORY, APP_LOGGER],
    },
    {
      provide: GetCurrentManagerTransferUseCase,
      useFactory: (
        transferRepository: IClubManagerTransferRepository,
        fileStorageService: IFileStorageService,
      ) =>
        new GetCurrentManagerTransferUseCase(
          transferRepository,
          fileStorageService,
        ),
      inject: [CLUB_MANAGER_TRANSFER_REPOSITORY, FILE_STORAGE_SERVICE],
    },
    {
      provide: AcceptManagerTransferUseCase,
      useFactory: (
        transferRepository: IClubManagerTransferRepository,
        logger: IAppLogger,
      ) => new AcceptManagerTransferUseCase(transferRepository, logger),
      inject: [CLUB_MANAGER_TRANSFER_REPOSITORY, APP_LOGGER],
    },
    {
      provide: RejectManagerTransferUseCase,
      useFactory: (
        transferRepository: IClubManagerTransferRepository,
        logger: IAppLogger,
      ) => new RejectManagerTransferUseCase(transferRepository, logger),
      inject: [CLUB_MANAGER_TRANSFER_REPOSITORY, APP_LOGGER],
    },
    {
      provide: CancelManagerTransferUseCase,
      useFactory: (
        transferRepository: IClubManagerTransferRepository,
        logger: IAppLogger,
      ) => new CancelManagerTransferUseCase(transferRepository, logger),
      inject: [CLUB_MANAGER_TRANSFER_REPOSITORY, APP_LOGGER],
    },
  ],
  exports: [
    CreateClubUseCase,
    DiscoverClubsUseCase,
    GetClubDetailUseCase,
    UpdateClubUseCase,
    DeactivateClubUseCase,
    InviteUserToClubUseCase,
    ListReceivedInvitationsUseCase,
    ListSentInvitationsUseCase,
    AcceptClubInvitationUseCase,
    DeclineClubInvitationUseCase,
    CancelClubInvitationUseCase,
    SubmitClubJoinRequestUseCase,
    ListOwnJoinRequestsUseCase,
    CancelOwnJoinRequestUseCase,
    ListClubJoinRequestsUseCase,
    ApproveClubJoinRequestUseCase,
    RejectClubJoinRequestUseCase,
    ListActiveClubMembersUseCase,
    GetOwnActiveMembershipUseCase,
    ListOwnMembershipHistoryUseCase,
    ListClubMembershipHistoryUseCase,
    LeaveClubUseCase,
    RemoveClubMemberUseCase,
    InitiateManagerTransferUseCase,
    GetCurrentManagerTransferUseCase,
    AcceptManagerTransferUseCase,
    RejectManagerTransferUseCase,
    CancelManagerTransferUseCase,
  ],
})
export class ClubsModule {}
