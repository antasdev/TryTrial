import { randomUUID } from "node:crypto";
import type {
  ClubDetailRecord,
  ClubEntity,
  ClubMembershipEntity,
  ClubSummaryRecord,
} from "../../src/domain/entities/club.entity";
import { ClubMembershipRole } from "../../src/domain/enums/club-membership-role.enum";
import { ClubMembershipStatus } from "../../src/domain/enums/club-membership-status.enum";
import { ClubStatus } from "../../src/domain/enums/club-status.enum";
import {
  AccessTokenUnauthorizedException,
  ClubNameExistsInDistrictException,
  ResourceNotFoundException,
} from "../../src/domain/exceptions/domain.exception";
import {
  assertCanCreateClub,
  assertClubCanDeactivate,
  assertManagerCanEditActiveClub,
} from "../../src/domain/policies/club.policy";
import type {
  CreateClubAtomicInput,
  CreateClubAtomicResult,
  DeactivateClubResult,
  DiscoverClubsFilter,
  DiscoverClubsPageResult,
  IClubRepository,
  UpdateClubOperationalFieldsInput,
  UpdateClubOperationalFieldsResult,
} from "../../src/domain/repositories/club.repository.interface";
import type { InMemoryManagerApplicationRepository } from "./in-memory-manager-application.repository";
import type { InMemoryUploadAuthorizationRepository } from "./in-memory-upload-authorization.repository";
import type { InMemoryUserRepository } from "./in-memory-user.repository";

export class InMemoryClubRepository implements IClubRepository {
  readonly clubs = new Map<string, ClubEntity>();
  readonly memberships = new Map<string, ClubMembershipEntity>();
  private pendingInvitationsCountByClub = new Map<string, number>();
  private pendingJoinRequestsCountByClub = new Map<string, number>();

  constructor(
    readonly userRepository: InMemoryUserRepository,
    readonly managerApplicationRepository: InMemoryManagerApplicationRepository,
    readonly uploadAuthorizationRepository?: InMemoryUploadAuthorizationRepository,
  ) {}

  seedPlayerMembership(clubId: string, userId: string): void {
    const now = new Date();
    const id = randomUUID();
    this.memberships.set(id, {
      id,
      clubId,
      userId,
      role: ClubMembershipRole.PLAYER,
      status: ClubMembershipStatus.ACTIVE,
      joinedAt: now,
      leftAt: null,
      removedBy: null,
      removalReason: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  setPendingCounts(
    clubId: string,
    counts: { invitations?: number; joinRequests?: number },
  ): void {
    if (counts.invitations !== undefined) {
      this.pendingInvitationsCountByClub.set(clubId, counts.invitations);
    }
    if (counts.joinRequests !== undefined) {
      this.pendingJoinRequestsCountByClub.set(clubId, counts.joinRequests);
    }
  }

  getRawClub(clubId: string): ClubEntity | undefined {
    const found = this.clubs.get(clubId);
    return found ? { ...found } : undefined;
  }

  getRawMemberships(clubId: string): ClubMembershipEntity[] {
    return Array.from(this.memberships.values())
      .filter((m) => m.clubId === clubId)
      .map((m) => ({ ...m }));
  }

  async assertCanCreateClub(
    userId: string,
    applicationId: string,
  ): Promise<void> {
    const user = this.userRepository.getById(userId);
    if (!user) {
      throw new AccessTokenUnauthorizedException();
    }

    const hasActiveMembership = Array.from(this.memberships.values()).some(
      (m) => m.userId === userId && m.status === ClubMembershipStatus.ACTIVE,
    );
    const application =
      await this.managerApplicationRepository.findById(applicationId);

    assertCanCreateClub({
      accountStatus: user.status,
      erasureCompletedAt: user.erasureCompletedAt ?? null,
      hasActiveClubMembership: hasActiveMembership,
      application: application
        ? {
            userId: application.userId,
            status: application.status,
            clubId: application.clubId,
          }
        : null,
      callerUserId: userId,
    });
  }

  assertActiveManagerOfActiveClub(
    clubId: string,
    userId: string,
  ): Promise<void> {
    const club = this.clubs.get(clubId);
    if (!club) {
      return Promise.reject(new ResourceNotFoundException("Club was not found."));
    }

    const hasActiveManager = Array.from(this.memberships.values()).some(
      (m) =>
        m.clubId === clubId &&
        m.userId === userId &&
        m.role === ClubMembershipRole.MANAGER &&
        m.status === ClubMembershipStatus.ACTIVE,
    );

    try {
      assertManagerCanEditActiveClub({
        clubStatus: club.status,
        hasActiveManagerMembership: hasActiveManager,
      });
      return Promise.resolve();
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error(String(error)),
      );
    }
  }

  async createClubAtomic(
    input: CreateClubAtomicInput,
  ): Promise<CreateClubAtomicResult> {
    await this.assertCanCreateClub(input.userId, input.applicationId);

    for (const existingClub of this.clubs.values()) {
      if (
        existingClub.name === input.name &&
        existingClub.district === input.district
      ) {
        throw new ClubNameExistsInDistrictException();
      }
    }

    const now = new Date();
    const club: ClubEntity = {
      id: randomUUID(),
      name: input.name,
      description: input.description,
      logoUrl: input.logoUrl,
      coverImageUrl: input.coverImageUrl,
      location: input.location,
      district: input.district,
      contactEmail: input.contactEmail,
      contactPhone: input.contactPhone,
      createdBy: input.userId,
      status: ClubStatus.ACTIVE,
      createdAt: now,
      updatedAt: now,
    };

    const membership: ClubMembershipEntity = {
      id: randomUUID(),
      clubId: club.id,
      userId: input.userId,
      role: ClubMembershipRole.MANAGER,
      status: ClubMembershipStatus.ACTIVE,
      joinedAt: now,
      leftAt: null,
      removedBy: null,
      removalReason: null,
      createdAt: now,
      updatedAt: now,
    };

    this.clubs.set(club.id, club);
    this.memberships.set(membership.id, membership);
    this.managerApplicationRepository.linkClubToApplication(
      input.applicationId,
      club.id,
    );
    this.uploadAuthorizationRepository?.grantClubManager(input.userId, club.id);

    return {
      club: { ...club },
      membership: { ...membership },
    };
  }

  listActiveClubs(
    filter: DiscoverClubsFilter,
  ): Promise<DiscoverClubsPageResult> {
    const search = filter.q?.toLowerCase();
    const items: ClubSummaryRecord[] = [];

    for (const club of this.clubs.values()) {
      if (club.status !== ClubStatus.ACTIVE) {
        continue;
      }
      if (filter.district && club.district !== filter.district) {
        continue;
      }
      if (search && !club.name.toLowerCase().includes(search)) {
        continue;
      }

      const activeMemberCount = Array.from(this.memberships.values()).filter(
        (m) =>
          m.clubId === club.id && m.status === ClubMembershipStatus.ACTIVE,
      ).length;

      items.push({
        id: club.id,
        name: club.name,
        description: club.description,
        logoUrl: club.logoUrl,
        coverImageUrl: club.coverImageUrl,
        location: club.location,
        district: club.district,
        status: club.status,
        activeMemberCount,
        createdAt: club.createdAt,
      });
    }

    items.sort((a, b) => {
      const cmp =
        filter.sortBy === "name"
          ? a.name.localeCompare(b.name)
          : a.createdAt.getTime() - b.createdAt.getTime();
      const tie = a.id.localeCompare(b.id);
      return filter.sortOrder === "asc" ? cmp || tie : -cmp || -tie;
    });

    const totalItems = items.length;
    const totalPages =
      totalItems === 0 ? 0 : Math.ceil(totalItems / filter.limit);
    const start = (filter.page - 1) * filter.limit;

    return Promise.resolve({
      items: items.slice(start, start + filter.limit),
      pagination: {
        page: filter.page,
        limit: filter.limit,
        totalItems,
        totalPages,
        hasNextPage: filter.page < totalPages,
        hasPreviousPage: filter.page > 1 && totalPages > 0,
      },
    });
  }

  findClubDetailById(clubId: string): Promise<ClubDetailRecord | null> {
    const club = this.clubs.get(clubId);
    if (!club) {
      return Promise.resolve(null);
    }

    const activeMemberships = Array.from(this.memberships.values()).filter(
      (m) => m.clubId === clubId && m.status === ClubMembershipStatus.ACTIVE,
    );
    const managerMembership = activeMemberships.find(
      (m) => m.role === ClubMembershipRole.MANAGER,
    );
    const managerUser = managerMembership
      ? this.userRepository.getById(managerMembership.userId)
      : undefined;

    return Promise.resolve({
      id: club.id,
      name: club.name,
      description: club.description,
      logoUrl: club.logoUrl,
      coverImageUrl: club.coverImageUrl,
      location: club.location,
      district: club.district,
      contactEmail: club.contactEmail,
      contactPhone: club.contactPhone,
      status: club.status,
      activeMemberCount: activeMemberships.length,
      manager: managerUser
        ? {
            userId: managerUser.id,
            userName: managerUser.profile?.userName ?? null,
            displayName: managerUser.profile?.displayName ?? null,
            profileImageUrl: managerUser.profile?.profileImage ?? null,
          }
        : null,
      createdAt: club.createdAt,
      updatedAt: club.updatedAt,
    });
  }

  async updateClubOperationalFields(
    input: UpdateClubOperationalFieldsInput,
  ): Promise<UpdateClubOperationalFieldsResult> {
    await this.assertActiveManagerOfActiveClub(input.clubId, input.userId);
    const club = this.clubs.get(input.clubId)!;
    const previousLogoUrl = club.logoUrl;
    const previousCoverImageUrl = club.coverImageUrl;

    const updated: ClubEntity = {
      ...club,
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      ...(input.location !== undefined ? { location: input.location } : {}),
      ...(input.contactEmail !== undefined
        ? { contactEmail: input.contactEmail }
        : {}),
      ...(input.contactPhone !== undefined
        ? { contactPhone: input.contactPhone }
        : {}),
      ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl } : {}),
      ...(input.coverImageUrl !== undefined
        ? { coverImageUrl: input.coverImageUrl }
        : {}),
      updatedAt: new Date(),
    };

    this.clubs.set(input.clubId, updated);
    const detail = (await this.findClubDetailById(input.clubId))!;

    return {
      detail,
      previousLogoUrl,
      previousCoverImageUrl,
    };
  }

  deactivateClubAtomic(input: {
    clubId: string;
    userId: string;
  }): Promise<DeactivateClubResult> {
    const club = this.clubs.get(input.clubId);
    if (!club) {
      return Promise.reject(new ResourceNotFoundException("Club was not found."));
    }

    const managerMemberships = Array.from(this.memberships.values()).filter(
      (m) =>
        m.clubId === input.clubId &&
        m.userId === input.userId &&
        m.role === ClubMembershipRole.MANAGER,
    );
    const activeManager = managerMemberships.find(
      (m) => m.status === ClubMembershipStatus.ACTIVE,
    );
    const activePlayers = Array.from(this.memberships.values()).filter(
      (m) =>
        m.clubId === input.clubId &&
        m.role === ClubMembershipRole.PLAYER &&
        m.status === ClubMembershipStatus.ACTIVE,
    ).length;

    try {
      assertClubCanDeactivate({
        clubStatus: club.status,
        hasActiveManagerMembership: Boolean(activeManager),
        hadManagerMembershipHistory: managerMemberships.length > 0,
        activePlayerCount: activePlayers,
      });
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error(String(error)),
      );
    }

    const now = new Date();
    this.memberships.set(activeManager!.id, {
      ...activeManager!,
      status: ClubMembershipStatus.LEFT,
      leftAt: now,
      updatedAt: now,
    });
    this.clubs.set(input.clubId, {
      ...club,
      status: ClubStatus.INACTIVE,
      updatedAt: now,
    });
    this.uploadAuthorizationRepository?.revokeClubManager(
      input.userId,
      input.clubId,
    );

    const cancelledInvitationsCount =
      this.pendingInvitationsCountByClub.get(input.clubId) ?? 0;
    const cancelledJoinRequestsCount =
      this.pendingJoinRequestsCountByClub.get(input.clubId) ?? 0;
    this.pendingInvitationsCountByClub.set(input.clubId, 0);
    this.pendingJoinRequestsCountByClub.set(input.clubId, 0);

    return Promise.resolve({
      clubId: input.clubId,
      status: "INACTIVE",
      managerMembershipStatus: "LEFT",
      cancelledInvitationsCount,
      cancelledJoinRequestsCount,
      cancelledManagerTransfersCount: 0,
      nameDistrictReserved: true,
    });
  }
}
