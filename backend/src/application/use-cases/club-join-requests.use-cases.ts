import type { ClubJoinRequestStatus } from "../../domain/enums/club-join-request-status.enum";
import type { IClubJoinRequestRepository } from "../../domain/repositories/club-join-request.repository.interface";
import type {
  ApproveClubJoinRequestView,
  ClubJoinRequestQueueItemView,
  ClubJoinRequestView,
  ClubPaginatedResult,
  OwnClubJoinRequestView,
} from "../dto/club-lifecycle.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";
import {
  toClubJoinRequestView,
  toClubMembershipView,
  toClubPublicRefView,
  toClubUserPublicRefView,
} from "./club-lifecycle.mappers";

export class SubmitClubJoinRequestUseCase {
  constructor(
    private readonly joinRequestRepository: Pick<
      IClubJoinRequestRepository,
      "submitJoinRequest"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: {
    clubId: string;
    userId: string;
  }): Promise<ClubJoinRequestView> {
    const request = await this.joinRequestRepository.submitJoinRequest(command);

    this.logger.info("Club join request submitted", {
      requestId: request.id,
      clubId: request.clubId,
      userId: command.userId,
    });

    return toClubJoinRequestView(request);
  }
}

export class ListOwnJoinRequestsUseCase {
  constructor(
    private readonly joinRequestRepository: Pick<
      IClubJoinRequestRepository,
      "listOwnJoinRequests"
    >,
    private readonly fileStorageService: Pick<
      IFileStorageService,
      "resolvePublicUrl"
    >,
  ) {}

  async execute(query: {
    userId: string;
    status?: ClubJoinRequestStatus;
    page: number;
    limit: number;
  }): Promise<ClubPaginatedResult<OwnClubJoinRequestView>> {
    const result = await this.joinRequestRepository.listOwnJoinRequests(query);

    return {
      items: result.items.map((item) => ({
        ...toClubJoinRequestView(item.joinRequest),
        club: toClubPublicRefView(item.club, this.fileStorageService),
      })),
      pagination: result.pagination,
    };
  }
}

export class CancelOwnJoinRequestUseCase {
  constructor(
    private readonly joinRequestRepository: Pick<
      IClubJoinRequestRepository,
      "cancelJoinRequest"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: {
    requestId: string;
    userId: string;
  }): Promise<ClubJoinRequestView> {
    const request = await this.joinRequestRepository.cancelJoinRequest(command);

    this.logger.info("Club join request cancelled by applicant", {
      requestId: request.id,
      clubId: request.clubId,
      userId: command.userId,
    });

    return toClubJoinRequestView(request);
  }
}

export class ListClubJoinRequestsUseCase {
  constructor(
    private readonly joinRequestRepository: Pick<
      IClubJoinRequestRepository,
      "listClubJoinRequests"
    >,
    private readonly fileStorageService: Pick<
      IFileStorageService,
      "resolvePublicUrl"
    >,
  ) {}

  async execute(query: {
    clubId: string;
    managerUserId: string;
    status: ClubJoinRequestStatus;
    page: number;
    limit: number;
  }): Promise<ClubPaginatedResult<ClubJoinRequestQueueItemView>> {
    const result = await this.joinRequestRepository.listClubJoinRequests(query);

    return {
      items: result.items.map((item) => ({
        ...toClubJoinRequestView(item.joinRequest),
        applicant: toClubUserPublicRefView(
          item.applicant,
          this.fileStorageService,
        ),
      })),
      pagination: result.pagination,
    };
  }
}

export class ApproveClubJoinRequestUseCase {
  constructor(
    private readonly joinRequestRepository: Pick<
      IClubJoinRequestRepository,
      "approveJoinRequest"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: {
    clubId: string;
    requestId: string;
    managerUserId: string;
  }): Promise<ApproveClubJoinRequestView> {
    const result = await this.joinRequestRepository.approveJoinRequest(command);

    this.logger.info("Club join request approved", {
      requestId: result.joinRequest.id,
      clubId: result.joinRequest.clubId,
      managerUserId: command.managerUserId,
      membershipId: result.membership.id,
    });

    return {
      joinRequest: toClubJoinRequestView(result.joinRequest),
      membership: toClubMembershipView(result.membership),
    };
  }
}

export class RejectClubJoinRequestUseCase {
  constructor(
    private readonly joinRequestRepository: Pick<
      IClubJoinRequestRepository,
      "rejectJoinRequest"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: {
    clubId: string;
    requestId: string;
    managerUserId: string;
  }): Promise<ClubJoinRequestView> {
    const request = await this.joinRequestRepository.rejectJoinRequest(command);

    this.logger.info("Club join request rejected", {
      requestId: request.id,
      clubId: request.clubId,
      managerUserId: command.managerUserId,
    });

    return toClubJoinRequestView(request);
  }
}
