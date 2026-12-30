import type { ClubMembershipRole } from "../../domain/enums/club-membership-role.enum";
import type { ClubMembershipStatus } from "../../domain/enums/club-membership-status.enum";
import type { IClubMembershipRepository } from "../../domain/repositories/club-membership.repository.interface";
import type {
  ClubActiveMemberView,
  ClubMembershipHistoryItemView,
  ClubMembershipView,
  ClubPaginatedResult,
  OwnActiveMembershipView,
  OwnMembershipHistoryItemView,
} from "../dto/club-lifecycle.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";
import {
  toClubMembershipView,
  toClubPublicRefView,
  toClubUserPublicRefView,
} from "./club-lifecycle.mappers";

export class ListActiveClubMembersUseCase {
  constructor(
    private readonly membershipRepository: Pick<
      IClubMembershipRepository,
      "listActiveClubMembers"
    >,
    private readonly fileStorageService: Pick<
      IFileStorageService,
      "resolvePublicUrl"
    >,
  ) {}

  async execute(query: {
    clubId: string;
    role?: ClubMembershipRole;
    page: number;
    limit: number;
  }): Promise<ClubPaginatedResult<ClubActiveMemberView>> {
    const result =
      await this.membershipRepository.listActiveClubMembers(query);

    return {
      items: result.items.map((item) => ({
        membershipId: item.membershipId,
        userId: item.userId,
        role: item.role,
        joinedAt: item.joinedAt.toISOString(),
        userName: item.userName,
        displayName: item.displayName,
        profileImageUrl: item.profileImageUrl
          ? this.fileStorageService.resolvePublicUrl(item.profileImageUrl)
          : null,
        positions: item.positions,
      })),
      pagination: result.pagination,
    };
  }
}

export class GetOwnActiveMembershipUseCase {
  constructor(
    private readonly membershipRepository: Pick<
      IClubMembershipRepository,
      "findOwnActiveMembership"
    >,
    private readonly fileStorageService: Pick<
      IFileStorageService,
      "resolvePublicUrl"
    >,
  ) {}

  async execute(userId: string): Promise<OwnActiveMembershipView | null> {
    const found = await this.membershipRepository.findOwnActiveMembership(userId);
    if (!found) {
      return null;
    }

    return {
      membership: toClubMembershipView(found.membership),
      club: toClubPublicRefView(found.club, this.fileStorageService),
    };
  }
}

export class ListOwnMembershipHistoryUseCase {
  constructor(
    private readonly membershipRepository: Pick<
      IClubMembershipRepository,
      "listOwnMembershipHistory"
    >,
    private readonly fileStorageService: Pick<
      IFileStorageService,
      "resolvePublicUrl"
    >,
  ) {}

  async execute(query: {
    userId: string;
    page: number;
    limit: number;
  }): Promise<ClubPaginatedResult<OwnMembershipHistoryItemView>> {
    const result =
      await this.membershipRepository.listOwnMembershipHistory(query);

    return {
      items: result.items.map((item) => ({
        membership: toClubMembershipView(item.membership),
        club: toClubPublicRefView(item.club, this.fileStorageService),
      })),
      pagination: result.pagination,
    };
  }
}

export class ListClubMembershipHistoryUseCase {
  constructor(
    private readonly membershipRepository: Pick<
      IClubMembershipRepository,
      "listClubMembershipHistory"
    >,
    private readonly fileStorageService: Pick<
      IFileStorageService,
      "resolvePublicUrl"
    >,
  ) {}

  async execute(query: {
    clubId: string;
    managerUserId: string;
    status?: ClubMembershipStatus;
    page: number;
    limit: number;
  }): Promise<ClubPaginatedResult<ClubMembershipHistoryItemView>> {
    const result =
      await this.membershipRepository.listClubMembershipHistory(query);

    return {
      items: result.items.map((item) => ({
        membership: toClubMembershipView(item.membership),
        member: toClubUserPublicRefView(item.member, this.fileStorageService),
      })),
      pagination: result.pagination,
    };
  }
}

export class LeaveClubUseCase {
  constructor(
    private readonly membershipRepository: Pick<
      IClubMembershipRepository,
      "leaveClubAtomic"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: {
    clubId: string;
    userId: string;
  }): Promise<ClubMembershipView> {
    const membership = await this.membershipRepository.leaveClubAtomic(command);

    this.logger.info("Player left club", {
      clubId: command.clubId,
      userId: command.userId,
      membershipId: membership.id,
    });

    return toClubMembershipView(membership);
  }
}

export class RemoveClubMemberUseCase {
  constructor(
    private readonly membershipRepository: Pick<
      IClubMembershipRepository,
      "removeClubMemberAtomic"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: {
    clubId: string;
    managerUserId: string;
    targetUserId: string;
    removalReason?: string;
  }): Promise<ClubMembershipView> {
    const membership =
      await this.membershipRepository.removeClubMemberAtomic(command);

    this.logger.info("Club player member removed by manager", {
      clubId: command.clubId,
      managerUserId: command.managerUserId,
      targetUserId: command.targetUserId,
      membershipId: membership.id,
    });

    return toClubMembershipView(membership);
  }
}
