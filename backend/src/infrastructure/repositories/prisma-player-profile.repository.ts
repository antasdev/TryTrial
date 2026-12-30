import { Injectable } from "@nestjs/common";
import {
  AccountStatus as PrismaAccountStatus,
  ClubMembershipStatus as PrismaClubMembershipStatus,
  ClubStatus as PrismaClubStatus,
  Prisma,
  PlayerProfile as PrismaPlayerProfileModel,
} from "../../../generated/prisma/client";
import type {
  PlayerDiscoverySummaryEntity,
  PlayerPositionEntity,
  PlayerProfileEntity,
  PlayerSkillEntity,
  PositionCatalogItem,
  PublicPlayerProfileEntity,
  SkillCatalogItem,
} from "../../domain/entities/player-profile.entity";
import {
  DuplicatePlayerPositionException,
  DuplicatePlayerSkillException,
  PlayerPositionNotFoundException,
  PlayerProfileAlreadyExistsException,
  PlayerProfileNotFoundException,
  PlayerSkillNotFoundException,
  PositionNotFoundException,
  PrimaryPositionConflictException,
  SkillNotFoundException,
} from "../../domain/exceptions/domain.exception";
import {
  assertValidExperienceYears,
  assertValidInitialPositions,
  assertValidKeralaDistrict,
  assertValidUniqueIds,
} from "../../domain/policies/player-profile.policy";
import {
  type AddPlayerPositionInput,
  type AddPlayerSkillInput,
  type CreatePlayerProfileInput,
  type DiscoverPlayersFilter,
  type DiscoverPlayersPageResult,
  type FindPublicPlayerProfileInput,
  type IPlayerProfileRepository,
  PLAYER_PROFILE_REPOSITORY,
  type RemovePlayerPositionInput,
  type RemovePlayerSkillInput,
  type UpdateOwnPlayerProfileInput,
} from "../../domain/repositories/player-profile.repository.interface";
import { isPrismaRecordNotFoundError } from "../database/prisma/prisma-error.util";
import { PrismaService } from "../database/prisma/prisma.service";
import { PlayerProfilePrismaMapper } from "../mappers/player-profile-prisma.mapper";
import {
  BasePrismaRepository,
  PrismaModelDelegate,
} from "./base-prisma.repository";

export { PLAYER_PROFILE_REPOSITORY };

const PLAYER_POSITION_SELECT = {
  id: true,
  positionId: true,
  isPrimary: true,
  position: {
    select: {
      name: true,
      code: true,
    },
  },
} as const;

const PLAYER_SKILL_SELECT = {
  id: true,
  skillId: true,
  skill: {
    select: {
      name: true,
    },
  },
} as const;

const PLAYER_CURRENT_CLUB_SELECT = {
  where: {
    status: PrismaClubMembershipStatus.ACTIVE,
    club: { status: PrismaClubStatus.ACTIVE },
  },
  take: 1,
  select: {
    clubId: true,
    role: true,
    joinedAt: true,
    club: {
      select: {
        name: true,
      },
    },
  },
} as const;

const PLAYER_PROFILE_SELECT = {
  id: true,
  userId: true,
  experienceYears: true,
  district: true,
  isDiscoverable: true,
  createdAt: true,
  updatedAt: true,
  positions: {
    select: PLAYER_POSITION_SELECT,
    orderBy: [{ isPrimary: "desc" }, { position: { name: "asc" } }],
  },
  skills: {
    select: PLAYER_SKILL_SELECT,
    orderBy: [{ skill: { name: "asc" } }],
  },
  user: {
    select: {
      clubMemberships: PLAYER_CURRENT_CLUB_SELECT,
    },
  },
} satisfies Prisma.PlayerProfileSelect;

const PUBLIC_PLAYER_PROFILE_SELECT = {
  userId: true,
  experienceYears: true,
  district: true,
  isDiscoverable: true,
  createdAt: true,
  updatedAt: true,
  positions: {
    select: PLAYER_POSITION_SELECT,
    orderBy: [{ isPrimary: "desc" }, { position: { name: "asc" } }],
  },
  skills: {
    select: PLAYER_SKILL_SELECT,
    orderBy: [{ skill: { name: "asc" } }],
  },
  user: {
    select: {
      profile: {
        select: {
          userName: true,
          displayName: true,
          profileImage: true,
          bio: true,
          location: true,
        },
      },
      clubMemberships: PLAYER_CURRENT_CLUB_SELECT,
    },
  },
} satisfies Prisma.PlayerProfileSelect;

const PLAYER_DISCOVERY_SELECT = {
  userId: true,
  experienceYears: true,
  district: true,
  positions: {
    select: PLAYER_POSITION_SELECT,
    orderBy: [{ isPrimary: "desc" }, { position: { name: "asc" } }],
  },
  skills: {
    select: PLAYER_SKILL_SELECT,
    orderBy: [{ skill: { name: "asc" } }],
  },
  user: {
    select: {
      profile: {
        select: {
          userName: true,
          displayName: true,
          profileImage: true,
          location: true,
        },
      },
      clubMemberships: PLAYER_CURRENT_CLUB_SELECT,
    },
  },
} satisfies Prisma.PlayerProfileSelect;

@Injectable()
export class PrismaPlayerProfileRepository
  extends BasePrismaRepository<
    PrismaPlayerProfileModel,
    Prisma.PlayerProfileWhereUniqueInput,
    Prisma.PlayerProfileWhereInput,
    Prisma.PlayerProfileCreateInput,
    Prisma.PlayerProfileUpdateInput
  >
  implements IPlayerProfileRepository
{
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  protected getModelDelegate(
    tx?: Prisma.TransactionClient,
  ): PrismaModelDelegate<
    PrismaPlayerProfileModel,
    Prisma.PlayerProfileWhereUniqueInput,
    Prisma.PlayerProfileWhereInput,
    Prisma.PlayerProfileCreateInput,
    Prisma.PlayerProfileUpdateInput
  > {
    return (tx ?? this.prisma).playerProfile;
  }

  async createProfile(
    input: CreatePlayerProfileInput,
  ): Promise<PlayerProfileEntity> {
    assertValidExperienceYears(input.experienceYears);
    assertValidKeralaDistrict(input.district);
    assertValidInitialPositions(input.positions);
    assertValidUniqueIds(input.skillIds, "skillIds");

    try {
      return await this.runInTransaction(async (tx) => {
        if (input.positions.length > 0) {
          const positionIds = input.positions.map((item) => item.positionId);
          const foundPositions = await tx.position.findMany({
            where: { id: { in: positionIds } },
            select: { id: true },
          });
          if (foundPositions.length !== positionIds.length) {
            throw new PositionNotFoundException();
          }
        }

        if (input.skillIds.length > 0) {
          const foundSkills = await tx.skill.findMany({
            where: { id: { in: input.skillIds } },
            select: { id: true },
          });
          if (foundSkills.length !== input.skillIds.length) {
            throw new SkillNotFoundException();
          }
        }

        const created = await tx.playerProfile.create({
          data: {
            userId: input.userId,
            experienceYears: input.experienceYears,
            district: PlayerProfilePrismaMapper.toPrismaDistrict(
              input.district,
            ),
            isDiscoverable: input.isDiscoverable,
            ...(input.positions.length > 0
              ? {
                  positions: {
                    create: input.positions.map((item) => ({
                      positionId: item.positionId,
                      isPrimary: item.isPrimary,
                    })),
                  },
                }
              : {}),
            ...(input.skillIds.length > 0
              ? {
                  skills: {
                    create: input.skillIds.map((skillId) => ({ skillId })),
                  },
                }
              : {}),
          },
          select: PLAYER_PROFILE_SELECT,
        });

        return PlayerProfilePrismaMapper.toDomainProfile(created);
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        const fields = this.getUniqueConstraintFields(error);
        if (
          fields.some((field) =>
            field.includes("player_positions_one_primary_per_player_idx"),
          )
        ) {
          throw new PrimaryPositionConflictException();
        }
        if (fields.some((field) => field.includes("player_positions"))) {
          throw new DuplicatePlayerPositionException();
        }
        if (fields.some((field) => field.includes("player_skills"))) {
          throw new DuplicatePlayerSkillException();
        }
        throw new PlayerProfileAlreadyExistsException();
      }
      throw error;
    }
  }

  async findOwnProfileByUserId(
    userId: string,
  ): Promise<PlayerProfileEntity | null> {
    const profile = await this.prisma.playerProfile.findUnique({
      where: { userId },
      select: PLAYER_PROFILE_SELECT,
    });

    return profile
      ? PlayerProfilePrismaMapper.toDomainProfile(profile)
      : null;
  }

  async findPublicPlayerProfile(
    input: FindPublicPlayerProfileInput,
  ): Promise<PublicPlayerProfileEntity | null> {
    const requesterActiveMembership =
      typeof this.prisma.clubMembership?.findFirst === "function"
        ? await this.prisma.clubMembership.findFirst({
            where: {
              userId: input.requesterUserId,
              status: PrismaClubMembershipStatus.ACTIVE,
              club: { status: PrismaClubStatus.ACTIVE },
            },
            select: { clubId: true },
          })
        : null;

    const visibilityOrClauses: Prisma.PlayerProfileWhereInput[] = [
      { isDiscoverable: true },
      ...(input.targetUserId === input.requesterUserId ? [{}] : []),
      ...(requesterActiveMembership
        ? [
            {
              user: {
                clubMemberships: {
                  some: {
                    clubId: requesterActiveMembership.clubId,
                    status: PrismaClubMembershipStatus.ACTIVE,
                    club: { status: PrismaClubStatus.ACTIVE },
                  },
                },
              },
            },
          ]
        : []),
    ];

    const profile = await this.prisma.playerProfile.findFirst({
      where: {
        userId: input.targetUserId,
        AND: [{ OR: visibilityOrClauses }],
        user: {
          status: PrismaAccountStatus.ACTIVE,
          erasureCompletedAt: null,
          blockedUsers: {
            none: { blockedUserId: input.requesterUserId },
          },
          blockedByUsers: {
            none: { blockerUserId: input.requesterUserId },
          },
        },
      },
      select: PUBLIC_PLAYER_PROFILE_SELECT,
    });

    return profile
      ? PlayerProfilePrismaMapper.toPublicPlayerProfile(profile)
      : null;
  }

  async discoverPlayers(
    filter: DiscoverPlayersFilter,
  ): Promise<DiscoverPlayersPageResult> {
    const where = this.buildDiscoveryWhere(filter);
    const skip = (filter.page - 1) * filter.limit;

    const { rows, totalItems } = await this.runInTransaction(async (tx) => {
      const [foundRows, count] = await Promise.all([
        tx.playerProfile.findMany({
          where,
          select: PLAYER_DISCOVERY_SELECT,
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          skip,
          take: filter.limit,
        }),
        tx.playerProfile.count({ where }),
      ]);

      return { rows: foundRows, totalItems: count };
    });

    const items: PlayerDiscoverySummaryEntity[] = rows.map((row) =>
      PlayerProfilePrismaMapper.toDiscoverySummary(row),
    );

    return {
      items,
      totalItems,
    };
  }

  private buildDiscoveryWhere(
    filter: DiscoverPlayersFilter,
  ): Prisma.PlayerProfileWhereInput {
    const userWhere: Prisma.UserWhereInput = {
      status: PrismaAccountStatus.ACTIVE,
      erasureCompletedAt: null,
      blockedUsers: {
        none: { blockedUserId: filter.requesterUserId },
      },
      blockedByUsers: {
        none: { blockerUserId: filter.requesterUserId },
      },
      ...(filter.q !== undefined
        ? {
            profile: {
              OR: [
                { userName: { contains: filter.q, mode: "insensitive" } },
                { displayName: { contains: filter.q, mode: "insensitive" } },
              ],
            },
          }
        : {}),
      ...(filter.clubId !== undefined
        ? {
            clubMemberships: {
              some: {
                clubId: filter.clubId,
                status: PrismaClubMembershipStatus.ACTIVE,
                club: { status: PrismaClubStatus.ACTIVE },
              },
            },
          }
        : {}),
    };

    const experienceFilter: Prisma.IntNullableFilter<"PlayerProfile"> = {};
    if (filter.minExperience !== undefined) {
      experienceFilter.gte = filter.minExperience;
    }
    if (filter.maxExperience !== undefined) {
      experienceFilter.lte = filter.maxExperience;
    }

    return {
      isDiscoverable: true,
      user: userWhere,
      ...(filter.district !== undefined
        ? {
            district: PlayerProfilePrismaMapper.toPrismaDistrict(
              filter.district,
            )!,
          }
        : {}),
      ...(filter.minExperience !== undefined ||
      filter.maxExperience !== undefined
        ? { experienceYears: experienceFilter }
        : {}),
      ...(filter.positionIds && filter.positionIds.length > 0
        ? {
            positions: {
              some: { positionId: { in: filter.positionIds } },
            },
          }
        : {}),
      ...(filter.skillIds && filter.skillIds.length > 0
        ? {
            skills: {
              some: { skillId: { in: filter.skillIds } },
            },
          }
        : {}),
    };
  }

  async updateOwnProfileByUserId(
    userId: string,
    input: UpdateOwnPlayerProfileInput,
  ): Promise<PlayerProfileEntity | null> {
    assertValidExperienceYears(input.experienceYears);
    assertValidKeralaDistrict(input.district);

    const data: Prisma.PlayerProfileUpdateInput = {};
    if (input.experienceYears !== undefined) {
      data.experienceYears = input.experienceYears;
    }
    if (input.district !== undefined) {
      data.district = PlayerProfilePrismaMapper.toPrismaDistrict(
        input.district,
      );
    }
    if (input.isDiscoverable !== undefined) {
      data.isDiscoverable = input.isDiscoverable;
    }

    try {
      const updated = await this.prisma.playerProfile.update({
        where: { userId },
        data,
        select: PLAYER_PROFILE_SELECT,
      });

      return PlayerProfilePrismaMapper.toDomainProfile(updated);
    } catch (error) {
      if (isPrismaRecordNotFoundError(error)) {
        return null;
      }
      throw error;
    }
  }

  async updateVisibilityByUserId(
    userId: string,
    isDiscoverable: boolean,
  ): Promise<{ isDiscoverable: boolean } | null> {
    try {
      return await this.prisma.playerProfile.update({
        where: { userId },
        data: { isDiscoverable },
        select: { isDiscoverable: true },
      });
    } catch (error) {
      if (isPrismaRecordNotFoundError(error)) {
        return null;
      }
      throw error;
    }
  }

  async listPositionsCatalog(): Promise<PositionCatalogItem[]> {
    return this.prisma.position.findMany({
      select: {
        id: true,
        name: true,
        code: true,
      },
      orderBy: [{ name: "asc" }, { code: "asc" }],
    });
  }

  async addOwnPosition(
    input: AddPlayerPositionInput,
  ): Promise<PlayerPositionEntity[]> {
    try {
      return await this.runInTransaction(async (tx) => {
        const playerProfileId = await this.lockOwnPlayerProfileId(
          tx,
          input.userId,
        );

        const position = await tx.position.findUnique({
          where: { id: input.positionId },
          select: { id: true },
        });
        if (!position) {
          throw new PositionNotFoundException();
        }

        const existing = await tx.playerPosition.findUnique({
          where: {
            playerProfileId_positionId: {
              playerProfileId,
              positionId: input.positionId,
            },
          },
          select: { id: true },
        });
        if (existing) {
          throw new DuplicatePlayerPositionException();
        }

        if (input.isPrimary) {
          await tx.playerPosition.updateMany({
            where: {
              playerProfileId,
              isPrimary: true,
            },
            data: {
              isPrimary: false,
            },
          });
        }

        await tx.playerPosition.create({
          data: {
            playerProfileId,
            positionId: input.positionId,
            isPrimary: input.isPrimary,
          },
        });

        return this.fetchOrderedPlayerPositions(tx, playerProfileId);
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        const fields = this.getUniqueConstraintFields(error);
        if (
          fields.some((field) =>
            field.includes("player_positions_one_primary_per_player_idx"),
          )
        ) {
          throw new PrimaryPositionConflictException();
        }
        throw new DuplicatePlayerPositionException();
      }
      throw error;
    }
  }

  async removeOwnPosition(
    input: RemovePlayerPositionInput,
  ): Promise<PlayerPositionEntity[]> {
    return this.runInTransaction(async (tx) => {
      const playerProfileId = await this.lockOwnPlayerProfileId(
        tx,
        input.userId,
      );

      const deleted = await tx.playerPosition.deleteMany({
        where: {
          playerProfileId,
          positionId: input.positionId,
        },
      });
      if (deleted.count === 0) {
        throw new PlayerPositionNotFoundException();
      }

      return this.fetchOrderedPlayerPositions(tx, playerProfileId);
    });
  }

  async listSkillsCatalog(): Promise<SkillCatalogItem[]> {
    return this.prisma.skill.findMany({
      select: {
        id: true,
        name: true,
      },
      orderBy: [{ name: "asc" }],
    });
  }

  async addOwnSkill(
    input: AddPlayerSkillInput,
  ): Promise<PlayerSkillEntity[]> {
    try {
      return await this.runInTransaction(async (tx) => {
        const playerProfileId = await this.lockOwnPlayerProfileId(
          tx,
          input.userId,
        );

        const skill = await tx.skill.findUnique({
          where: { id: input.skillId },
          select: { id: true },
        });
        if (!skill) {
          throw new SkillNotFoundException();
        }

        await tx.playerSkill.create({
          data: {
            playerProfileId,
            skillId: input.skillId,
          },
        });

        return this.fetchOrderedPlayerSkills(tx, playerProfileId);
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new DuplicatePlayerSkillException();
      }
      throw error;
    }
  }

  async removeOwnSkill(
    input: RemovePlayerSkillInput,
  ): Promise<PlayerSkillEntity[]> {
    return this.runInTransaction(async (tx) => {
      const playerProfileId = await this.lockOwnPlayerProfileId(
        tx,
        input.userId,
      );

      const deleted = await tx.playerSkill.deleteMany({
        where: {
          playerProfileId,
          skillId: input.skillId,
        },
      });
      if (deleted.count === 0) {
        throw new PlayerSkillNotFoundException();
      }

      return this.fetchOrderedPlayerSkills(tx, playerProfileId);
    });
  }

  private async lockOwnPlayerProfileId(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<string> {
    if (typeof tx.$queryRaw === "function") {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM player_profiles WHERE user_id = ${userId}::uuid FOR UPDATE
      `;
      if (rows.length === 0) {
        throw new PlayerProfileNotFoundException();
      }
      return rows[0].id;
    }

    const found = await tx.playerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!found) {
      throw new PlayerProfileNotFoundException();
    }
    return found.id;
  }

  private async fetchOrderedPlayerPositions(
    tx: Prisma.TransactionClient,
    playerProfileId: string,
  ): Promise<PlayerPositionEntity[]> {
    const rows = await tx.playerPosition.findMany({
      where: { playerProfileId },
      select: PLAYER_POSITION_SELECT,
      orderBy: [{ isPrimary: "desc" }, { position: { name: "asc" } }],
    });

    return rows.map((row) => PlayerProfilePrismaMapper.toPositionEntity(row));
  }

  private async fetchOrderedPlayerSkills(
    tx: Prisma.TransactionClient,
    playerProfileId: string,
  ): Promise<PlayerSkillEntity[]> {
    const rows = await tx.playerSkill.findMany({
      where: { playerProfileId },
      select: PLAYER_SKILL_SELECT,
      orderBy: [{ skill: { name: "asc" } }],
    });

    return rows.map((row) => PlayerProfilePrismaMapper.toSkillEntity(row));
  }
}
