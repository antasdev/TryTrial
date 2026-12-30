import {
  type ArgumentMetadata,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  type PipeTransform,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ZodValidationPipe } from "nestjs-zod";
import { randomUUID } from "node:crypto";
import type { AuthenticatedUser } from "../../../application/dto/authenticated-user.dto";
import type {
  ClubActiveMemberView,
  ClubMembershipHistoryItemView,
  ClubMembershipView,
  OwnActiveMembershipView,
  OwnMembershipHistoryItemView,
} from "../../../application/dto/club-lifecycle.dto";
import {
  GetOwnActiveMembershipUseCase,
  LeaveClubUseCase,
  ListActiveClubMembersUseCase,
  ListClubMembershipHistoryUseCase,
  ListOwnMembershipHistoryUseCase,
  RemoveClubMemberUseCase,
} from "../../../application/use-cases/club-memberships.use-cases";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";
import {
  ListActiveClubMembersQueryDto,
  ListActiveClubMembersQuerySchema,
  ListClubMembershipHistoryQueryDto,
  ListClubMembershipHistoryQuerySchema,
  ListOwnMembershipHistoryQueryDto,
  ListOwnMembershipHistoryQuerySchema,
  RemoveClubMemberRequestDto,
  RemoveClubMemberRequestSchema,
} from "../dto/club-lifecycle-dtos";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import type { ApiSuccessEnvelope } from "./auth.controller";
import type { ClubPaginatedSuccessEnvelope } from "./clubs.controller";

interface AuthenticatedRequestMeta {
  requestId?: string;
  user?: AuthenticatedUser;
}

const listActiveMembersQueryPipe = new ZodValidationPipe(
  ListActiveClubMembersQuerySchema,
);
const listOwnHistoryQueryPipe = new ZodValidationPipe(
  ListOwnMembershipHistoryQuerySchema,
);
const listClubHistoryQueryPipe = new ZodValidationPipe(
  ListClubMembershipHistoryQuerySchema,
);
const baseRemoveMemberBodyPipe = new ZodValidationPipe(
  RemoveClubMemberRequestSchema,
);
const removeMemberBodyPipe: PipeTransform = {
  transform(value: unknown, metadata: ArgumentMetadata): unknown {
    return baseRemoveMemberBodyPipe.transform(
      value === undefined ? {} : value,
      metadata,
    );
  },
};

@Controller()
@UseGuards(JwtAuthGuard)
export class ClubMembershipsController {
  constructor(
    private readonly listActiveClubMembersUseCase: ListActiveClubMembersUseCase,
    private readonly getOwnActiveMembershipUseCase: GetOwnActiveMembershipUseCase,
    private readonly listOwnMembershipHistoryUseCase: ListOwnMembershipHistoryUseCase,
    private readonly listClubMembershipHistoryUseCase: ListClubMembershipHistoryUseCase,
    private readonly leaveClubUseCase: LeaveClubUseCase,
    private readonly removeClubMemberUseCase: RemoveClubMemberUseCase,
  ) {}

  @Get("clubs/:clubId/members")
  @HttpCode(HttpStatus.OK)
  async listActiveMembers(
    @Param("clubId", new ParseUUIDPipe({ version: "4" })) clubId: string,
    @Query(listActiveMembersQueryPipe) query: ListActiveClubMembersQueryDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ClubPaginatedSuccessEnvelope<ClubActiveMemberView[]>> {
    this.extractUserId(request);
    const result = await this.listActiveClubMembersUseCase.execute({
      clubId,
      role: query.role,
      page: query.page,
      limit: query.limit,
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

  @Get("club-memberships/me")
  @HttpCode(HttpStatus.OK)
  async getOwnActiveMembership(
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<OwnActiveMembershipView | null>> {
    const userId = this.extractUserId(request);
    const data = await this.getOwnActiveMembershipUseCase.execute(userId);

    return {
      success: true,
      data,
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Get("club-memberships/me/history")
  @HttpCode(HttpStatus.OK)
  async listOwnHistory(
    @Query(listOwnHistoryQueryPipe) query: ListOwnMembershipHistoryQueryDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ClubPaginatedSuccessEnvelope<OwnMembershipHistoryItemView[]>> {
    const userId = this.extractUserId(request);
    const result = await this.listOwnMembershipHistoryUseCase.execute({
      userId,
      page: query.page,
      limit: query.limit,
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

  @Get("clubs/:clubId/members/history")
  @HttpCode(HttpStatus.OK)
  async listClubHistory(
    @Param("clubId", new ParseUUIDPipe({ version: "4" })) clubId: string,
    @Query(listClubHistoryQueryPipe) query: ListClubMembershipHistoryQueryDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ClubPaginatedSuccessEnvelope<ClubMembershipHistoryItemView[]>> {
    const managerUserId = this.extractUserId(request);
    const result = await this.listClubMembershipHistoryUseCase.execute({
      clubId,
      managerUserId,
      status: query.status,
      page: query.page,
      limit: query.limit,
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

  @Post("clubs/:clubId/leave")
  @HttpCode(HttpStatus.OK)
  async leaveClub(
    @Param("clubId", new ParseUUIDPipe({ version: "4" })) clubId: string,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<ClubMembershipView>> {
    const userId = this.extractUserId(request);
    const data = await this.leaveClubUseCase.execute({ clubId, userId });

    return {
      success: true,
      data,
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post("clubs/:clubId/members/:userId/remove")
  @HttpCode(HttpStatus.OK)
  async removeMember(
    @Param("clubId", new ParseUUIDPipe({ version: "4" })) clubId: string,
    @Param("userId", new ParseUUIDPipe({ version: "4" })) targetUserId: string,
    @Body(removeMemberBodyPipe) body: RemoveClubMemberRequestDto | undefined,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<ClubMembershipView>> {
    const managerUserId = this.extractUserId(request);
    const data = await this.removeClubMemberUseCase.execute({
      clubId,
      managerUserId,
      targetUserId,
      removalReason: body?.removalReason,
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

  private extractUserId(request: AuthenticatedRequestMeta): string {
    const userId = request.user?.userId;
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }
    return userId;
  }
}
