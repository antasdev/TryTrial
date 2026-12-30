import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  UsePipes,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ZodValidationPipe } from "nestjs-zod";
import { randomUUID } from "node:crypto";
import type { AuthenticatedUser } from "../../../application/dto/authenticated-user.dto";
import type {
  ClubDetailView,
  ClubSummaryView,
  CreateClubResult,
  DeactivateClubResponse,
} from "../../../application/dto/clubs.dto";
import { CreateClubUseCase } from "../../../application/use-cases/create-club.use-case";
import { DeactivateClubUseCase } from "../../../application/use-cases/deactivate-club.use-case";
import { DiscoverClubsUseCase } from "../../../application/use-cases/discover-clubs.use-case";
import { GetClubDetailUseCase } from "../../../application/use-cases/get-club-detail.use-case";
import { UpdateClubUseCase } from "../../../application/use-cases/update-club.use-case";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";
import type { ClubPaginationMeta } from "../../../domain/repositories/club.repository.interface";
import {
  CreateClubRequestDto,
  DiscoverClubsQueryDto,
  DiscoverClubsQuerySchema,
  UpdateClubRequestDto,
  UpdateClubRequestSchema,
} from "../dto/club-dtos";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import type { ApiSuccessEnvelope } from "./auth.controller";

interface AuthenticatedClubRequest {
  requestId?: string;
  user?: AuthenticatedUser;
}

export interface ClubPaginatedSuccessEnvelope<T> extends ApiSuccessEnvelope<T> {
  pagination: ClubPaginationMeta;
}

const discoverClubsQueryPipe = new ZodValidationPipe(DiscoverClubsQuerySchema);
const updateClubBodyPipe = new ZodValidationPipe(UpdateClubRequestSchema);

@Controller("clubs")
@UseGuards(JwtAuthGuard)
export class ClubsController {
  constructor(
    private readonly createClubUseCase: CreateClubUseCase,
    private readonly discoverClubsUseCase: DiscoverClubsUseCase,
    private readonly getClubDetailUseCase: GetClubDetailUseCase,
    private readonly updateClubUseCase: UpdateClubUseCase,
    private readonly deactivateClubUseCase: DeactivateClubUseCase,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UsePipes(ZodValidationPipe)
  async createClub(
    @Body() body: CreateClubRequestDto,
    @Req() request: AuthenticatedClubRequest,
  ): Promise<ApiSuccessEnvelope<CreateClubResult>> {
    const userId = this.extractUserId(request);

    const data = await this.createClubUseCase.execute({
      userId,
      applicationId: body.applicationId,
      name: body.name,
      description: body.description,
      location: body.location,
      district: body.district,
      contactEmail: body.contactEmail,
      contactPhone: body.contactPhone,
      ...(body.logoKey !== undefined ? { logoKey: body.logoKey } : {}),
      ...(body.logoUploadToken !== undefined
        ? { logoUploadToken: body.logoUploadToken }
        : {}),
      ...(body.coverImageKey !== undefined
        ? { coverImageKey: body.coverImageKey }
        : {}),
      ...(body.coverImageUploadToken !== undefined
        ? { coverImageUploadToken: body.coverImageUploadToken }
        : {}),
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

  @Get()
  @HttpCode(HttpStatus.OK)
  async discoverClubs(
    @Query(discoverClubsQueryPipe) query: DiscoverClubsQueryDto,
    @Req() request: AuthenticatedClubRequest,
  ): Promise<ClubPaginatedSuccessEnvelope<ClubSummaryView[]>> {
    this.extractUserId(request);

    const result = await this.discoverClubsUseCase.execute({
      q: query.q,
      district: query.district,
      page: query.page,
      limit: query.limit,
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
    });

    return {
      success: true,
      data: result.items,
      pagination: result.pagination,
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Get(":clubId")
  @HttpCode(HttpStatus.OK)
  async getClubDetail(
    @Param("clubId", new ParseUUIDPipe({ version: "4" })) clubId: string,
    @Req() request: AuthenticatedClubRequest,
  ): Promise<ApiSuccessEnvelope<ClubDetailView>> {
    this.extractUserId(request);
    const data = await this.getClubDetailUseCase.execute(clubId);

    return {
      success: true,
      data,
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Patch(":clubId")
  @HttpCode(HttpStatus.OK)
  async updateClub(
    @Param("clubId", new ParseUUIDPipe({ version: "4" })) clubId: string,
    @Body(updateClubBodyPipe) body: UpdateClubRequestDto,
    @Req() request: AuthenticatedClubRequest,
  ): Promise<ApiSuccessEnvelope<ClubDetailView>> {
    const userId = this.extractUserId(request);

    const data = await this.updateClubUseCase.execute({
      clubId,
      userId,
      ...(body.description !== undefined
        ? { description: body.description }
        : {}),
      ...(body.location !== undefined ? { location: body.location } : {}),
      ...(body.contactEmail !== undefined
        ? { contactEmail: body.contactEmail }
        : {}),
      ...(body.contactPhone !== undefined
        ? { contactPhone: body.contactPhone }
        : {}),
      ...(body.logoKey !== undefined ? { logoKey: body.logoKey } : {}),
      ...(body.logoUploadToken !== undefined
        ? { logoUploadToken: body.logoUploadToken }
        : {}),
      ...(body.coverImageKey !== undefined
        ? { coverImageKey: body.coverImageKey }
        : {}),
      ...(body.coverImageUploadToken !== undefined
        ? { coverImageUploadToken: body.coverImageUploadToken }
        : {}),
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

  @Post(":clubId/deactivate")
  @HttpCode(HttpStatus.OK)
  async deactivateClub(
    @Param("clubId", new ParseUUIDPipe({ version: "4" })) clubId: string,
    @Req() request: AuthenticatedClubRequest,
  ): Promise<ApiSuccessEnvelope<DeactivateClubResponse>> {
    const userId = this.extractUserId(request);
    const data = await this.deactivateClubUseCase.execute({
      clubId,
      userId,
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

  private extractUserId(request: AuthenticatedClubRequest): string {
    const userId = request.user?.userId;
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }
    return userId;
  }
}
