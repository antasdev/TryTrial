import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ZodValidationPipe } from "nestjs-zod";
import { randomUUID } from "node:crypto";
import type { AuthenticatedUser } from "../../../application/dto/authenticated-user.dto";
import type {
  ApproveClubJoinRequestView,
  ClubJoinRequestQueueItemView,
  ClubJoinRequestView,
  OwnClubJoinRequestView,
} from "../../../application/dto/club-lifecycle.dto";
import {
  ApproveClubJoinRequestUseCase,
  CancelOwnJoinRequestUseCase,
  ListClubJoinRequestsUseCase,
  ListOwnJoinRequestsUseCase,
  RejectClubJoinRequestUseCase,
  SubmitClubJoinRequestUseCase,
} from "../../../application/use-cases/club-join-requests.use-cases";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";
import {
  ListClubJoinRequestsQueryDto,
  ListClubJoinRequestsQuerySchema,
  ListOwnJoinRequestsQueryDto,
  ListOwnJoinRequestsQuerySchema,
} from "../dto/club-lifecycle-dtos";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import type { ApiSuccessEnvelope } from "./auth.controller";
import type { ClubPaginatedSuccessEnvelope } from "./clubs.controller";

interface AuthenticatedRequestMeta {
  requestId?: string;
  user?: AuthenticatedUser;
}

const listOwnJoinRequestsQueryPipe = new ZodValidationPipe(
  ListOwnJoinRequestsQuerySchema,
);
const listClubJoinRequestsQueryPipe = new ZodValidationPipe(
  ListClubJoinRequestsQuerySchema,
);

@Controller()
@UseGuards(JwtAuthGuard)
export class ClubJoinRequestsController {
  constructor(
    private readonly submitClubJoinRequestUseCase: SubmitClubJoinRequestUseCase,
    private readonly listOwnJoinRequestsUseCase: ListOwnJoinRequestsUseCase,
    private readonly cancelOwnJoinRequestUseCase: CancelOwnJoinRequestUseCase,
    private readonly listClubJoinRequestsUseCase: ListClubJoinRequestsUseCase,
    private readonly approveClubJoinRequestUseCase: ApproveClubJoinRequestUseCase,
    private readonly rejectClubJoinRequestUseCase: RejectClubJoinRequestUseCase,
  ) {}

  @Post("clubs/:clubId/join-requests")
  @HttpCode(HttpStatus.CREATED)
  async submitJoinRequest(
    @Param("clubId", new ParseUUIDPipe({ version: "4" })) clubId: string,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<ClubJoinRequestView>> {
    const userId = this.extractUserId(request);
    const data = await this.submitClubJoinRequestUseCase.execute({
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

  @Get("club-join-requests/me")
  @HttpCode(HttpStatus.OK)
  async listOwnJoinRequests(
    @Query(listOwnJoinRequestsQueryPipe) query: ListOwnJoinRequestsQueryDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ClubPaginatedSuccessEnvelope<OwnClubJoinRequestView[]>> {
    const userId = this.extractUserId(request);
    const result = await this.listOwnJoinRequestsUseCase.execute({
      userId,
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

  @Post("club-join-requests/:requestId/cancel")
  @HttpCode(HttpStatus.OK)
  async cancelOwnJoinRequest(
    @Param("requestId", new ParseUUIDPipe({ version: "4" })) requestId: string,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<ClubJoinRequestView>> {
    const userId = this.extractUserId(request);
    const data = await this.cancelOwnJoinRequestUseCase.execute({
      requestId,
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

  @Get("clubs/:clubId/join-requests")
  @HttpCode(HttpStatus.OK)
  async listClubJoinRequests(
    @Param("clubId", new ParseUUIDPipe({ version: "4" })) clubId: string,
    @Query(listClubJoinRequestsQueryPipe) query: ListClubJoinRequestsQueryDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ClubPaginatedSuccessEnvelope<ClubJoinRequestQueueItemView[]>> {
    const managerUserId = this.extractUserId(request);
    const result = await this.listClubJoinRequestsUseCase.execute({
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

  @Post("clubs/:clubId/join-requests/:requestId/approve")
  @HttpCode(HttpStatus.OK)
  async approveJoinRequest(
    @Param("clubId", new ParseUUIDPipe({ version: "4" })) clubId: string,
    @Param("requestId", new ParseUUIDPipe({ version: "4" })) requestId: string,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<ApproveClubJoinRequestView>> {
    const managerUserId = this.extractUserId(request);
    const data = await this.approveClubJoinRequestUseCase.execute({
      clubId,
      requestId,
      managerUserId,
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

  @Post("clubs/:clubId/join-requests/:requestId/reject")
  @HttpCode(HttpStatus.OK)
  async rejectJoinRequest(
    @Param("clubId", new ParseUUIDPipe({ version: "4" })) clubId: string,
    @Param("requestId", new ParseUUIDPipe({ version: "4" })) requestId: string,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<ClubJoinRequestView>> {
    const managerUserId = this.extractUserId(request);
    const data = await this.rejectClubJoinRequestUseCase.execute({
      clubId,
      requestId,
      managerUserId,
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
