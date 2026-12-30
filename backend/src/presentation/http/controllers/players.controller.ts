import {
  type ArgumentMetadata,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  type PipeTransform,
  Req,
  UseGuards,
  UsePipes,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ZodValidationPipe } from "nestjs-zod";
import { randomUUID } from "node:crypto";
import type { AuthenticatedUser } from "../../../application/dto/authenticated-user.dto";
import type { PlayerDiscoveryPaginationMeta } from "../../../application/dto/player-profile.dto";
import { AddPlayerPositionUseCase } from "../../../application/use-cases/add-player-position.use-case";
import { AddPlayerSkillUseCase } from "../../../application/use-cases/add-player-skill.use-case";
import { CreatePlayerProfileUseCase } from "../../../application/use-cases/create-player-profile.use-case";
import { DiscoverPlayersUseCase } from "../../../application/use-cases/discover-players.use-case";
import { GetOwnPlayerProfileUseCase } from "../../../application/use-cases/get-own-player-profile.use-case";
import { GetPublicPlayerProfileUseCase } from "../../../application/use-cases/get-public-player-profile.use-case";
import { ListPositionsUseCase } from "../../../application/use-cases/list-positions.use-case";
import { ListSkillsUseCase } from "../../../application/use-cases/list-skills.use-case";
import { RemovePlayerPositionUseCase } from "../../../application/use-cases/remove-player-position.use-case";
import { RemovePlayerSkillUseCase } from "../../../application/use-cases/remove-player-skill.use-case";
import { UpdateOwnPlayerProfileUseCase } from "../../../application/use-cases/update-own-player-profile.use-case";
import { UpdatePlayerVisibilityUseCase } from "../../../application/use-cases/update-player-visibility.use-case";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";
import { resolveStoragePublicBaseUrl } from "../../../infrastructure/storage/storage-config.util";
import {
  AddPlayerPositionRequestDto,
  AddPlayerSkillRequestDto,
  CreatePlayerProfileRequestDto,
  CreatePlayerProfileRequestSchema,
  DiscoverPlayersQueryDto,
  DiscoverPlayersQuerySchema,
  type PlayerDiscoveryItemResponseDto,
  type PlayerPositionResponseDto,
  type PlayerProfileResponseDto,
  type PlayerSkillResponseDto,
  type PlayerVisibilityResponseDto,
  PlayerUserIdParamsDto,
  PlayerUserIdParamsSchema,
  type PositionCatalogResponseDto,
  PositionIdParamsDto,
  PositionIdParamsSchema,
  type PublicPlayerProfileResponseDto,
  type SkillCatalogResponseDto,
  SkillIdParamsDto,
  SkillIdParamsSchema,
  UpdateOwnPlayerProfileRequestDto,
  UpdatePlayerVisibilityRequestDto,
} from "../dto/player-profile-dtos";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import { PlayerProfileResponseMapper } from "../mappers/player-profile-response.mapper";
import type { ApiSuccessEnvelope } from "./auth.controller";

interface AuthenticatedRequestMeta {
  requestId?: string;
  user?: AuthenticatedUser;
}

const baseCreateProfilePipe = new ZodValidationPipe(
  CreatePlayerProfileRequestSchema,
);
const createProfileBodyPipe: PipeTransform = {
  transform(value: unknown, metadata: ArgumentMetadata): unknown {
    return baseCreateProfilePipe.transform(
      value === undefined ? {} : value,
      metadata,
    );
  },
};

const positionIdParamsPipe = new ZodValidationPipe(PositionIdParamsSchema);
const skillIdParamsPipe = new ZodValidationPipe(SkillIdParamsSchema);
const playerUserIdParamsPipe = new ZodValidationPipe(PlayerUserIdParamsSchema);
const discoverPlayersQueryPipe = new ZodValidationPipe(DiscoverPlayersQuerySchema);

export interface PlayerDiscoveryPaginatedEnvelope<T>
  extends ApiSuccessEnvelope<T> {
  pagination: PlayerDiscoveryPaginationMeta;
}

@Controller("players")
@UseGuards(JwtAuthGuard)
export class PlayersController {
  constructor(
    private readonly createPlayerProfileUseCase: CreatePlayerProfileUseCase,
    private readonly getOwnPlayerProfileUseCase: GetOwnPlayerProfileUseCase,
    private readonly updateOwnPlayerProfileUseCase: UpdateOwnPlayerProfileUseCase,
    private readonly updatePlayerVisibilityUseCase: UpdatePlayerVisibilityUseCase,
    private readonly listPositionsUseCase: ListPositionsUseCase,
    private readonly addPlayerPositionUseCase: AddPlayerPositionUseCase,
    private readonly removePlayerPositionUseCase: RemovePlayerPositionUseCase,
    private readonly listSkillsUseCase: ListSkillsUseCase,
    private readonly addPlayerSkillUseCase: AddPlayerSkillUseCase,
    private readonly removePlayerSkillUseCase: RemovePlayerSkillUseCase,
    private readonly getPublicPlayerProfileUseCase: GetPublicPlayerProfileUseCase,
    private readonly discoverPlayersUseCase: DiscoverPlayersUseCase,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  @Post("profile")
  @HttpCode(HttpStatus.CREATED)
  async createProfile(
    @Body(createProfileBodyPipe) body: CreatePlayerProfileRequestDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<PlayerProfileResponseDto>> {
    const userId = this.extractAuthenticatedUserId(request);
    const created = await this.createPlayerProfileUseCase.execute({
      userId,
      experienceYears: body.experienceYears,
      district: body.district,
      isDiscoverable: body.isDiscoverable,
      positions: body.positions,
      skillIds: body.skillIds,
    });

    return {
      success: true,
      data: PlayerProfileResponseMapper.toProfileResponse(created),
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Get("profile/me")
  @HttpCode(HttpStatus.OK)
  async getOwnProfile(
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<PlayerProfileResponseDto>> {
    const userId = this.extractAuthenticatedUserId(request);
    const profile = await this.getOwnPlayerProfileUseCase.execute({ userId });

    return {
      success: true,
      data: PlayerProfileResponseMapper.toProfileResponse(profile),
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Get("discover")
  @HttpCode(HttpStatus.OK)
  async discoverPlayers(
    @Query(discoverPlayersQueryPipe) query: DiscoverPlayersQueryDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<PlayerDiscoveryPaginatedEnvelope<PlayerDiscoveryItemResponseDto[]>> {
    const requesterUserId = this.extractAuthenticatedUserId(request);
    const result = await this.discoverPlayersUseCase.execute({
      requesterUserId,
      q: query.q,
      positions: query.positions,
      skills: query.skills,
      minExperience: query.minExperience,
      maxExperience: query.maxExperience,
      district: query.district,
      clubId: query.clubId,
      page: query.page,
      limit: query.limit,
    });

    const storagePublicBaseUrl = resolveStoragePublicBaseUrl(
      this.configService,
    );

    return {
      success: true,
      data: result.items.map((item) =>
        PlayerProfileResponseMapper.toDiscoveryItemResponse(
          item,
          storagePublicBaseUrl,
        ),
      ),
      pagination: result.pagination,
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Get(":userId/profile")
  @HttpCode(HttpStatus.OK)
  async getPublicProfile(
    @Param(playerUserIdParamsPipe) params: PlayerUserIdParamsDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<PublicPlayerProfileResponseDto>> {
    const requesterUserId = this.extractAuthenticatedUserId(request);
    const profile = await this.getPublicPlayerProfileUseCase.execute({
      requesterUserId,
      targetUserId: params.userId,
    });

    return {
      success: true,
      data: PlayerProfileResponseMapper.toPublicPlayerProfileResponse(
        profile,
        resolveStoragePublicBaseUrl(this.configService),
      ),
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Patch("profile/me")
  @HttpCode(HttpStatus.OK)
  @UsePipes(ZodValidationPipe)
  async updateOwnProfile(
    @Body() body: UpdateOwnPlayerProfileRequestDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<PlayerProfileResponseDto>> {
    const userId = this.extractAuthenticatedUserId(request);
    const updated = await this.updateOwnPlayerProfileUseCase.execute({
      userId,
      experienceYears: body.experienceYears,
      district: body.district,
      isDiscoverable: body.isDiscoverable,
    });

    return {
      success: true,
      data: PlayerProfileResponseMapper.toProfileResponse(updated),
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Patch("profile/me/visibility")
  @HttpCode(HttpStatus.OK)
  @UsePipes(ZodValidationPipe)
  async updateVisibility(
    @Body() body: UpdatePlayerVisibilityRequestDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<PlayerVisibilityResponseDto>> {
    const userId = this.extractAuthenticatedUserId(request);
    const data = await this.updatePlayerVisibilityUseCase.execute({
      userId,
      isDiscoverable: body.isDiscoverable,
    });

    return {
      success: true,
      data,
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Get("positions")
  @HttpCode(HttpStatus.OK)
  async listPositions(
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<PositionCatalogResponseDto[]>> {
    this.extractAuthenticatedUserId(request);
    const items = await this.listPositionsUseCase.execute();

    return {
      success: true,
      data: items.map((item) =>
        PlayerProfileResponseMapper.toPositionCatalogResponse(item),
      ),
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post("profile/me/positions")
  @HttpCode(HttpStatus.CREATED)
  @UsePipes(ZodValidationPipe)
  async addOwnPosition(
    @Body() body: AddPlayerPositionRequestDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<PlayerPositionResponseDto[]>> {
    const userId = this.extractAuthenticatedUserId(request);
    const positions = await this.addPlayerPositionUseCase.execute({
      userId,
      positionId: body.positionId,
      isPrimary: body.isPrimary,
    });

    return {
      success: true,
      data: positions.map((pos) =>
        PlayerProfileResponseMapper.toPositionResponse(pos),
      ),
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Delete("profile/me/positions/:positionId")
  @HttpCode(HttpStatus.OK)
  async removeOwnPosition(
    @Param(positionIdParamsPipe) params: PositionIdParamsDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<PlayerPositionResponseDto[]>> {
    const userId = this.extractAuthenticatedUserId(request);
    const positions = await this.removePlayerPositionUseCase.execute({
      userId,
      positionId: params.positionId,
    });

    return {
      success: true,
      data: positions.map((pos) =>
        PlayerProfileResponseMapper.toPositionResponse(pos),
      ),
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Get("skills")
  @HttpCode(HttpStatus.OK)
  async listSkills(
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<SkillCatalogResponseDto[]>> {
    this.extractAuthenticatedUserId(request);
    const items = await this.listSkillsUseCase.execute();

    return {
      success: true,
      data: items.map((item) =>
        PlayerProfileResponseMapper.toSkillCatalogResponse(item),
      ),
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post("profile/me/skills")
  @HttpCode(HttpStatus.CREATED)
  @UsePipes(ZodValidationPipe)
  async addOwnSkill(
    @Body() body: AddPlayerSkillRequestDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<PlayerSkillResponseDto[]>> {
    const userId = this.extractAuthenticatedUserId(request);
    const skills = await this.addPlayerSkillUseCase.execute({
      userId,
      skillId: body.skillId,
    });

    return {
      success: true,
      data: skills.map((skill) =>
        PlayerProfileResponseMapper.toSkillResponse(skill),
      ),
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Delete("profile/me/skills/:skillId")
  @HttpCode(HttpStatus.OK)
  async removeOwnSkill(
    @Param(skillIdParamsPipe) params: SkillIdParamsDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<PlayerSkillResponseDto[]>> {
    const userId = this.extractAuthenticatedUserId(request);
    const skills = await this.removePlayerSkillUseCase.execute({
      userId,
      skillId: params.skillId,
    });

    return {
      success: true,
      data: skills.map((skill) =>
        PlayerProfileResponseMapper.toSkillResponse(skill),
      ),
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  private extractAuthenticatedUserId(request: AuthenticatedRequestMeta): string {
    const userId = request.user?.userId;
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }
    return userId;
  }
}
