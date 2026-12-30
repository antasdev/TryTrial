import { randomUUID } from "node:crypto";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { ClubMembershipStatus } from "../../src/domain/enums/club-membership-status.enum";
import { ClubStatus } from "../../src/domain/enums/club-status.enum";
import type {
  PlayerCurrentClubSummary,
  PlayerDiscoverySummaryEntity,
  PlayerPositionEntity,
  PlayerProfileEntity,
  PlayerSkillEntity,
  PositionCatalogItem,
  PublicPlayerProfileEntity,
  SkillCatalogItem,
} from "../../src/domain/entities/player-profile.entity";
import {
  DuplicatePlayerPositionException,
  DuplicatePlayerSkillException,
  PlayerPositionNotFoundException,
  PlayerProfileAlreadyExistsException,
  PlayerProfileNotFoundException,
  PlayerSkillNotFoundException,
  PositionNotFoundException,
  SkillNotFoundException,
} from "../../src/domain/exceptions/domain.exception";
import {
  assertValidExperienceYears,
  assertValidInitialPositions,
  assertValidKeralaDistrict,
  assertValidUniqueIds,
} from "../../src/domain/policies/player-profile.policy";
import type {
  AddPlayerPositionInput,
  AddPlayerSkillInput,
  CreatePlayerProfileInput,
  DiscoverPlayersFilter,
  DiscoverPlayersPageResult,
  FindPublicPlayerProfileInput,
  IPlayerProfileRepository,
  RemovePlayerPositionInput,
  RemovePlayerSkillInput,
  UpdateOwnPlayerProfileInput,
} from "../../src/domain/repositories/player-profile.repository.interface";
import type { InMemoryClubRepository } from "./in-memory-club.repository";
import type { InMemoryUserBlockRepository } from "./in-memory-user-block.repository";
import type { InMemoryUserRepository } from "./in-memory-user.repository";

export class InMemoryPlayerProfileRepository
  implements jest.Mocked<IPlayerProfileRepository>
{
  private readonly profilesByUserId = new Map<string, PlayerProfileEntity>();
  private readonly positionsCatalog = new Map<string, PositionCatalogItem>();
  private readonly skillsCatalog = new Map<string, SkillCatalogItem>();
  private clubRepository?: InMemoryClubRepository;

  constructor(
    private readonly userRepository?: InMemoryUserRepository,
    private readonly userBlockRepository?: InMemoryUserBlockRepository,
  ) {}

  setClubRepository(clubRepository?: InMemoryClubRepository): void {
    this.clubRepository = clubRepository;
  }

  private getCurrentClubForUser(
    userId: string,
  ): PlayerCurrentClubSummary | null {
    if (!this.clubRepository) {
      return null;
    }
    for (const m of this.clubRepository.memberships.values()) {
      if (m.userId === userId && m.status === ClubMembershipStatus.ACTIVE) {
        const club = this.clubRepository.clubs.get(m.clubId);
        if (club && club.status === ClubStatus.ACTIVE) {
          return {
            clubId: club.id,
            clubName: club.name,
            role: m.role,
            joinedAt: m.joinedAt,
          };
        }
      }
    }
    return null;
  }

  seedPosition(item: PositionCatalogItem): PositionCatalogItem {
    this.positionsCatalog.set(item.id, { ...item });
    return item;
  }

  seedSkill(item: SkillCatalogItem): SkillCatalogItem {
    this.skillsCatalog.set(item.id, { ...item });
    return item;
  }

  getByUserId(userId: string): PlayerProfileEntity | undefined {
    const found = this.profilesByUserId.get(userId);
    return found ? this.cloneProfile(found) : undefined;
  }

  reset(): void {
    this.profilesByUserId.clear();
    this.positionsCatalog.clear();
    this.skillsCatalog.clear();
  }

  private cloneProfile(profile: PlayerProfileEntity): PlayerProfileEntity {
    return {
      ...profile,
      positions: profile.positions.map((pos) => ({ ...pos })),
      skills: profile.skills.map((skill) => ({ ...skill })),
      currentClub: this.getCurrentClubForUser(profile.userId),
    };
  }

  private sortPositions(
    positions: PlayerPositionEntity[],
  ): PlayerPositionEntity[] {
    return [...positions].sort((a, b) => {
      if (a.isPrimary !== b.isPrimary) {
        return a.isPrimary ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });
  }

  private sortSkills(skills: PlayerSkillEntity[]): PlayerSkillEntity[] {
    return [...skills].sort((a, b) => a.name.localeCompare(b.name));
  }

  createProfile: jest.MockedFunction<
    IPlayerProfileRepository["createProfile"]
  > = jest.fn(
    (input: CreatePlayerProfileInput): Promise<PlayerProfileEntity> => {
      try {
        assertValidExperienceYears(input.experienceYears);
        assertValidKeralaDistrict(input.district);
        assertValidInitialPositions(input.positions);
        assertValidUniqueIds(input.skillIds, "skillIds");
      } catch (error) {
        return Promise.reject(
          error instanceof Error ? error : new Error("Validation failed."),
        );
      }

      if (this.profilesByUserId.has(input.userId)) {
        return Promise.reject(new PlayerProfileAlreadyExistsException());
      }

      const positions: PlayerPositionEntity[] = [];
      for (const posInput of input.positions) {
        const catalogItem = this.positionsCatalog.get(posInput.positionId);
        if (!catalogItem) {
          return Promise.reject(new PositionNotFoundException());
        }
        positions.push({
          id: randomUUID(),
          positionId: catalogItem.id,
          name: catalogItem.name,
          code: catalogItem.code,
          isPrimary: posInput.isPrimary,
        });
      }

      const skills: PlayerSkillEntity[] = [];
      for (const skillId of input.skillIds) {
        const catalogItem = this.skillsCatalog.get(skillId);
        if (!catalogItem) {
          return Promise.reject(new SkillNotFoundException());
        }
        skills.push({
          id: randomUUID(),
          skillId: catalogItem.id,
          name: catalogItem.name,
        });
      }

      const now = new Date();
      const created: PlayerProfileEntity = {
        id: randomUUID(),
        userId: input.userId,
        experienceYears: input.experienceYears,
        district: input.district,
        isDiscoverable: input.isDiscoverable,
        positions: this.sortPositions(positions),
        skills: this.sortSkills(skills),
        createdAt: now,
        updatedAt: now,
      };
      this.profilesByUserId.set(input.userId, created);

      return Promise.resolve(this.cloneProfile(created));
    },
  );

  findOwnProfileByUserId: jest.MockedFunction<
    IPlayerProfileRepository["findOwnProfileByUserId"]
  > = jest.fn((userId: string) => {
    const found = this.profilesByUserId.get(userId);
    return Promise.resolve(found ? this.cloneProfile(found) : null);
  });

  updateOwnProfileByUserId: jest.MockedFunction<
    IPlayerProfileRepository["updateOwnProfileByUserId"]
  > = jest.fn((userId: string, input: UpdateOwnPlayerProfileInput) => {
    try {
      assertValidExperienceYears(input.experienceYears);
      assertValidKeralaDistrict(input.district);
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error("Validation failed."),
      );
    }

    const existing = this.profilesByUserId.get(userId);
    if (!existing) {
      return Promise.resolve(null);
    }

    const updated: PlayerProfileEntity = {
      ...existing,
      ...(input.experienceYears !== undefined
        ? { experienceYears: input.experienceYears }
        : {}),
      ...(input.district !== undefined ? { district: input.district } : {}),
      ...(input.isDiscoverable !== undefined
        ? { isDiscoverable: input.isDiscoverable }
        : {}),
      updatedAt: new Date(),
    };
    this.profilesByUserId.set(userId, updated);
    return Promise.resolve(this.cloneProfile(updated));
  });

  updateVisibilityByUserId: jest.MockedFunction<
    IPlayerProfileRepository["updateVisibilityByUserId"]
  > = jest.fn((userId: string, isDiscoverable: boolean) => {
    const existing = this.profilesByUserId.get(userId);
    if (!existing) {
      return Promise.resolve(null);
    }
    existing.isDiscoverable = isDiscoverable;
    existing.updatedAt = new Date();
    return Promise.resolve({ isDiscoverable });
  });

  listPositionsCatalog: jest.MockedFunction<
    IPlayerProfileRepository["listPositionsCatalog"]
  > = jest.fn(() => {
    const items = Array.from(this.positionsCatalog.values()).sort((a, b) => {
      const nameCmp = a.name.localeCompare(b.name);
      return nameCmp !== 0 ? nameCmp : a.code.localeCompare(b.code);
    });
    return Promise.resolve(items.map((item) => ({ ...item })));
  });

  addOwnPosition: jest.MockedFunction<
    IPlayerProfileRepository["addOwnPosition"]
  > = jest.fn((input: AddPlayerPositionInput) => {
    const profile = this.profilesByUserId.get(input.userId);
    if (!profile) {
      return Promise.reject(new PlayerProfileNotFoundException());
    }

    const catalogItem = this.positionsCatalog.get(input.positionId);
    if (!catalogItem) {
      return Promise.reject(new PositionNotFoundException());
    }

    if (profile.positions.some((pos) => pos.positionId === input.positionId)) {
      return Promise.reject(new DuplicatePlayerPositionException());
    }

    if (input.isPrimary) {
      for (const pos of profile.positions) {
        pos.isPrimary = false;
      }
    }

    profile.positions = this.sortPositions([
      ...profile.positions,
      {
        id: randomUUID(),
        positionId: catalogItem.id,
        name: catalogItem.name,
        code: catalogItem.code,
        isPrimary: input.isPrimary,
      },
    ]);
    profile.updatedAt = new Date();

    return Promise.resolve(profile.positions.map((pos) => ({ ...pos })));
  });

  removeOwnPosition: jest.MockedFunction<
    IPlayerProfileRepository["removeOwnPosition"]
  > = jest.fn((input: RemovePlayerPositionInput) => {
    const profile = this.profilesByUserId.get(input.userId);
    if (!profile) {
      return Promise.reject(new PlayerProfileNotFoundException());
    }

    const idx = profile.positions.findIndex(
      (pos) => pos.positionId === input.positionId,
    );
    if (idx === -1) {
      return Promise.reject(new PlayerPositionNotFoundException());
    }

    profile.positions.splice(idx, 1);
    profile.positions = this.sortPositions(profile.positions);
    profile.updatedAt = new Date();

    return Promise.resolve(profile.positions.map((pos) => ({ ...pos })));
  });

  listSkillsCatalog: jest.MockedFunction<
    IPlayerProfileRepository["listSkillsCatalog"]
  > = jest.fn(() => {
    const items = Array.from(this.skillsCatalog.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    return Promise.resolve(items.map((item) => ({ ...item })));
  });

  addOwnSkill: jest.MockedFunction<IPlayerProfileRepository["addOwnSkill"]> =
    jest.fn((input: AddPlayerSkillInput) => {
      const profile = this.profilesByUserId.get(input.userId);
      if (!profile) {
        return Promise.reject(new PlayerProfileNotFoundException());
      }

      const catalogItem = this.skillsCatalog.get(input.skillId);
      if (!catalogItem) {
        return Promise.reject(new SkillNotFoundException());
      }

      if (profile.skills.some((skill) => skill.skillId === input.skillId)) {
        return Promise.reject(new DuplicatePlayerSkillException());
      }

      profile.skills = this.sortSkills([
        ...profile.skills,
        {
          id: randomUUID(),
          skillId: catalogItem.id,
          name: catalogItem.name,
        },
      ]);
      profile.updatedAt = new Date();

      return Promise.resolve(profile.skills.map((skill) => ({ ...skill })));
    });

  removeOwnSkill: jest.MockedFunction<
    IPlayerProfileRepository["removeOwnSkill"]
  > = jest.fn((input: RemovePlayerSkillInput) => {
    const profile = this.profilesByUserId.get(input.userId);
    if (!profile) {
      return Promise.reject(new PlayerProfileNotFoundException());
    }

    const idx = profile.skills.findIndex(
      (skill) => skill.skillId === input.skillId,
    );
    if (idx === -1) {
      return Promise.reject(new PlayerSkillNotFoundException());
    }

    profile.skills.splice(idx, 1);
    profile.skills = this.sortSkills(profile.skills);
    profile.updatedAt = new Date();

    return Promise.resolve(profile.skills.map((skill) => ({ ...skill })));
  });

  private isEligibleVisibleUser(
    requesterUserId: string,
    targetUserId: string,
  ): boolean {
    if (this.userRepository) {
      const user = this.userRepository.getById(targetUserId);
      if (
        !user ||
        user.status !== AccountStatus.ACTIVE ||
        user.erasureCompletedAt !== null
      ) {
        return false;
      }
    }

    if (this.userBlockRepository) {
      const hasBlock = this.userBlockRepository
        .getAllBlocks()
        .some(
          (b) =>
            (b.blockerUserId === requesterUserId &&
              b.blockedUserId === targetUserId) ||
            (b.blockerUserId === targetUserId &&
              b.blockedUserId === requesterUserId),
        );
      if (hasBlock) {
        return false;
      }
    }

    return true;
  }

  findPublicPlayerProfile: jest.MockedFunction<
    IPlayerProfileRepository["findPublicPlayerProfile"]
  > = jest.fn(
    (
      input: FindPublicPlayerProfileInput,
    ): Promise<PublicPlayerProfileEntity | null> => {
      const profile = this.profilesByUserId.get(input.targetUserId);
      if (!profile) {
        return Promise.resolve(null);
      }
      if (
        !this.isEligibleVisibleUser(input.requesterUserId, input.targetUserId)
      ) {
        return Promise.resolve(null);
      }

      const targetClub = this.getCurrentClubForUser(input.targetUserId);
      const requesterClub = this.getCurrentClubForUser(input.requesterUserId);
      const isSameClubTeammate =
        targetClub !== null &&
        requesterClub !== null &&
        targetClub.clubId === requesterClub.clubId;
      const isSelf = input.requesterUserId === input.targetUserId;

      if (!profile.isDiscoverable && !isSelf && !isSameClubTeammate) {
        return Promise.resolve(null);
      }

      const user = this.userRepository?.getById(input.targetUserId);
      return Promise.resolve({
        userId: profile.userId,
        userName: user?.profile?.userName ?? null,
        displayName: user?.profile?.displayName ?? null,
        profileImage: user?.profile?.profileImage ?? null,
        bio: user?.profile?.bio ?? null,
        location: user?.profile?.location ?? null,
        experienceYears: profile.experienceYears,
        district: profile.district,
        positions: profile.positions.map((pos) => ({ ...pos })),
        skills: profile.skills.map((skill) => ({ ...skill })),
        currentClub: targetClub,
        isDiscoverable: profile.isDiscoverable,
        createdAt: profile.createdAt,
        updatedAt: profile.updatedAt,
      });
    },
  );

  discoverPlayers: jest.MockedFunction<
    IPlayerProfileRepository["discoverPlayers"]
  > = jest.fn(
    (filter: DiscoverPlayersFilter): Promise<DiscoverPlayersPageResult> => {
      const qLower = filter.q?.toLowerCase();

      const matched = Array.from(this.profilesByUserId.values())
        .filter((profile) => {
          if (!profile.isDiscoverable) {
            return false;
          }
          if (
            !this.isEligibleVisibleUser(filter.requesterUserId, profile.userId)
          ) {
            return false;
          }

          if (
            filter.district !== undefined &&
            profile.district !== filter.district
          ) {
            return false;
          }

          if (filter.minExperience !== undefined) {
            if (
              profile.experienceYears === null ||
              profile.experienceYears < filter.minExperience
            ) {
              return false;
            }
          }

          if (filter.maxExperience !== undefined) {
            if (
              profile.experienceYears === null ||
              profile.experienceYears > filter.maxExperience
            ) {
              return false;
            }
          }

          if (filter.positionIds && filter.positionIds.length > 0) {
            const hasAnyPosition = profile.positions.some((p) =>
              filter.positionIds!.includes(p.positionId),
            );
            if (!hasAnyPosition) {
              return false;
            }
          }

          if (filter.skillIds && filter.skillIds.length > 0) {
            const hasAnySkill = profile.skills.some((s) =>
              filter.skillIds!.includes(s.skillId),
            );
            if (!hasAnySkill) {
              return false;
            }
          }

          if (filter.clubId !== undefined) {
            const currentClub = this.getCurrentClubForUser(profile.userId);
            if (!currentClub || currentClub.clubId !== filter.clubId) {
              return false;
            }
          }

          if (qLower !== undefined) {
            const user = this.userRepository?.getById(profile.userId);
            const userName = user?.profile?.userName.toLowerCase() ?? "";
            const displayName = user?.profile?.displayName.toLowerCase() ?? "";
            if (!userName.includes(qLower) && !displayName.includes(qLower)) {
              return false;
            }
          }

          return true;
        })
        .sort((a, b) => {
          const timeDiff = b.updatedAt.getTime() - a.updatedAt.getTime();
          if (timeDiff !== 0) {
            return timeDiff;
          }
          return b.id.localeCompare(a.id);
        });

      const skip = (filter.page - 1) * filter.limit;
      const sliced = matched.slice(skip, skip + filter.limit);

      const items: PlayerDiscoverySummaryEntity[] = sliced.map((profile) => {
        const user = this.userRepository?.getById(profile.userId);
        return {
          userId: profile.userId,
          userName: user?.profile?.userName ?? null,
          displayName: user?.profile?.displayName ?? null,
          profileImage: user?.profile?.profileImage ?? null,
          location: user?.profile?.location ?? null,
          experienceYears: profile.experienceYears,
          district: profile.district,
          positions: profile.positions.map((pos) => ({ ...pos })),
          skills: profile.skills.map((skill) => ({ ...skill })),
          currentClub: this.getCurrentClubForUser(profile.userId),
        };
      });

      return Promise.resolve({
        items,
        totalItems: matched.length,
      });
    },
  );
}
