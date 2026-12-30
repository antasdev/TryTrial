import type { ClubInvitationStatus } from "../../domain/enums/club-invitation-status.enum";
import {
  SelfInvitationValidationException,
  UserNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IClubInvitationRepository } from "../../domain/repositories/club-invitation.repository.interface";
import type {
  AcceptClubInvitationView,
  ClubInvitationView,
  ClubPaginatedResult,
  ReceivedClubInvitationView,
  SentClubInvitationView,
} from "../dto/club-lifecycle.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";
import {
  toClubInvitationView,
  toClubMembershipView,
  toClubPublicRefView,
  toClubUserPublicRefView,
} from "./club-lifecycle.mappers";

export class InviteUserToClubUseCase {
  constructor(
    private readonly invitationRepository: Pick<
      IClubInvitationRepository,
      "resolveUserIdByUsername" | "createInvitation"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: {
    clubId: string;
    managerUserId: string;
    username: string;
  }): Promise<ClubInvitationView> {
    const normalizedUsername = command.username.trim().toLowerCase();
    const invitedUserId =
      await this.invitationRepository.resolveUserIdByUsername(
        normalizedUsername,
      );

    if (!invitedUserId) {
      throw new UserNotFoundException();
    }

    if (invitedUserId === command.managerUserId) {
      throw new SelfInvitationValidationException();
    }

    const invitation = await this.invitationRepository.createInvitation({
      clubId: command.clubId,
      managerUserId: command.managerUserId,
      invitedUserId,
    });

    this.logger.info("Club invitation created", {
      invitationId: invitation.id,
      clubId: invitation.clubId,
      managerUserId: command.managerUserId,
      invitedUserId: invitation.invitedUserId,
    });

    return toClubInvitationView(invitation);
  }
}

export class ListReceivedInvitationsUseCase {
  constructor(
    private readonly invitationRepository: Pick<
      IClubInvitationRepository,
      "listReceivedInvitations"
    >,
    private readonly fileStorageService: Pick<
      IFileStorageService,
      "resolvePublicUrl"
    >,
  ) {}

  async execute(query: {
    userId: string;
    status?: ClubInvitationStatus;
    page: number;
    limit: number;
  }): Promise<ClubPaginatedResult<ReceivedClubInvitationView>> {
    const result =
      await this.invitationRepository.listReceivedInvitations(query);

    return {
      items: result.items.map((item) => ({
        ...toClubInvitationView(item.invitation),
        club: toClubPublicRefView(item.club, this.fileStorageService),
        inviter: toClubUserPublicRefView(item.inviter, this.fileStorageService),
      })),
      pagination: result.pagination,
    };
  }
}

export class ListSentInvitationsUseCase {
  constructor(
    private readonly invitationRepository: Pick<
      IClubInvitationRepository,
      "listSentInvitations"
    >,
    private readonly fileStorageService: Pick<
      IFileStorageService,
      "resolvePublicUrl"
    >,
  ) {}

  async execute(query: {
    clubId: string;
    managerUserId: string;
    status?: ClubInvitationStatus;
    page: number;
    limit: number;
  }): Promise<ClubPaginatedResult<SentClubInvitationView>> {
    const result = await this.invitationRepository.listSentInvitations(query);

    return {
      items: result.items.map((item) => ({
        ...toClubInvitationView(item.invitation),
        invitedUser: toClubUserPublicRefView(
          item.invitedUser,
          this.fileStorageService,
        ),
      })),
      pagination: result.pagination,
    };
  }
}

export class AcceptClubInvitationUseCase {
  constructor(
    private readonly invitationRepository: Pick<
      IClubInvitationRepository,
      "acceptInvitation"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: {
    invitationId: string;
    userId: string;
  }): Promise<AcceptClubInvitationView> {
    const result = await this.invitationRepository.acceptInvitation(command);

    this.logger.info("Club invitation accepted", {
      invitationId: result.invitation.id,
      clubId: result.invitation.clubId,
      userId: command.userId,
      membershipId: result.membership.id,
    });

    return {
      invitation: toClubInvitationView(result.invitation),
      membership: toClubMembershipView(result.membership),
    };
  }
}

export class DeclineClubInvitationUseCase {
  constructor(
    private readonly invitationRepository: Pick<
      IClubInvitationRepository,
      "declineInvitation"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: {
    invitationId: string;
    userId: string;
  }): Promise<ClubInvitationView> {
    const invitation =
      await this.invitationRepository.declineInvitation(command);

    this.logger.info("Club invitation declined", {
      invitationId: invitation.id,
      clubId: invitation.clubId,
      userId: command.userId,
    });

    return toClubInvitationView(invitation);
  }
}

export class CancelClubInvitationUseCase {
  constructor(
    private readonly invitationRepository: Pick<
      IClubInvitationRepository,
      "cancelInvitation"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: {
    invitationId: string;
    managerUserId: string;
  }): Promise<ClubInvitationView> {
    const invitation =
      await this.invitationRepository.cancelInvitation(command);

    this.logger.info("Club invitation cancelled", {
      invitationId: invitation.id,
      clubId: invitation.clubId,
      managerUserId: command.managerUserId,
    });

    return toClubInvitationView(invitation);
  }
}
