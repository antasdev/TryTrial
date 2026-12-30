import {
  Body,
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
  UsePipes,
} from "@nestjs/common";
import { ZodValidationPipe } from "nestjs-zod";
import { randomUUID } from "node:crypto";
import type { AuthenticatedUser } from "../../../application/dto/authenticated-user.dto";
import type {
  AcceptClubInvitationView,
  ClubInvitationView,
  ReceivedClubInvitationView,
  SentClubInvitationView,
} from "../../../application/dto/club-lifecycle.dto";
import {
  AcceptClubInvitationUseCase,
  CancelClubInvitationUseCase,
  DeclineClubInvitationUseCase,
  InviteUserToClubUseCase,
  ListReceivedInvitationsUseCase,
  ListSentInvitationsUseCase,
} from "../../../application/use-cases/club-invitations.use-cases";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";
import {
  InviteUserToClubRequestDto,
  ListClubInvitationsQueryDto,
  ListClubInvitationsQuerySchema,
} from "../dto/club-lifecycle-dtos";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import type { ApiSuccessEnvelope } from "./auth.controller";
import type { ClubPaginatedSuccessEnvelope } from "./clubs.controller";

interface AuthenticatedRequestMeta {
  requestId?: string;
  user?: AuthenticatedUser;
}

const listInvitationsQueryPipe = new ZodValidationPipe(
  ListClubInvitationsQuerySchema,
);

@Controller()
@UseGuards(JwtAuthGuard)
export class ClubInvitationsController {
  constructor(
    private readonly inviteUserToClubUseCase: InviteUserToClubUseCase,
    private readonly listReceivedInvitationsUseCase: ListReceivedInvitationsUseCase,
    private readonly listSentInvitationsUseCase: ListSentInvitationsUseCase,
    private readonly acceptClubInvitationUseCase: AcceptClubInvitationUseCase,
    private readonly declineClubInvitationUseCase: DeclineClubInvitationUseCase,
    private readonly cancelClubInvitationUseCase: CancelClubInvitationUseCase,
  ) {}

  @Post("clubs/:clubId/invitations")
  @HttpCode(HttpStatus.CREATED)
  @UsePipes(ZodValidationPipe)
  async inviteUser(
    @Param("clubId", new ParseUUIDPipe({ version: "4" })) clubId: string,
    @Body() body: InviteUserToClubRequestDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<ClubInvitationView>> {
    const managerUserId = this.extractUserId(request);
    const data = await this.inviteUserToClubUseCase.execute({
      clubId,
      managerUserId,
      username: body.username,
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

  @Get("club-invitations/received")
  @HttpCode(HttpStatus.OK)
  async listReceivedInvitations(
    @Query(listInvitationsQueryPipe) query: ListClubInvitationsQueryDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ClubPaginatedSuccessEnvelope<ReceivedClubInvitationView[]>> {
    const userId = this.extractUserId(request);
    const result = await this.listReceivedInvitationsUseCase.execute({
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

  @Get("clubs/:clubId/invitations")
  @HttpCode(HttpStatus.OK)
  async listSentInvitations(
    @Param("clubId", new ParseUUIDPipe({ version: "4" })) clubId: string,
    @Query(listInvitationsQueryPipe) query: ListClubInvitationsQueryDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ClubPaginatedSuccessEnvelope<SentClubInvitationView[]>> {
    const managerUserId = this.extractUserId(request);
    const result = await this.listSentInvitationsUseCase.execute({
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

  @Post("club-invitations/:invitationId/accept")
  @HttpCode(HttpStatus.OK)
  async acceptInvitation(
    @Param("invitationId", new ParseUUIDPipe({ version: "4" }))
    invitationId: string,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<AcceptClubInvitationView>> {
    const userId = this.extractUserId(request);
    const data = await this.acceptClubInvitationUseCase.execute({
      invitationId,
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

  @Post("club-invitations/:invitationId/decline")
  @HttpCode(HttpStatus.OK)
  async declineInvitation(
    @Param("invitationId", new ParseUUIDPipe({ version: "4" }))
    invitationId: string,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<ClubInvitationView>> {
    const userId = this.extractUserId(request);
    const data = await this.declineClubInvitationUseCase.execute({
      invitationId,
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

  @Post("club-invitations/:invitationId/cancel")
  @HttpCode(HttpStatus.OK)
  async cancelInvitation(
    @Param("invitationId", new ParseUUIDPipe({ version: "4" }))
    invitationId: string,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<ClubInvitationView>> {
    const managerUserId = this.extractUserId(request);
    const data = await this.cancelClubInvitationUseCase.execute({
      invitationId,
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
