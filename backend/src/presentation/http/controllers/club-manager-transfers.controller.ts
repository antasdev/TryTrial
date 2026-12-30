import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
  UsePipes,
} from "@nestjs/common";
import { ZodValidationPipe } from "nestjs-zod";
import { randomUUID } from "node:crypto";
import type { AuthenticatedUser } from "../../../application/dto/authenticated-user.dto";
import type {
  AcceptClubManagerTransferView,
  ClubManagerTransferDetailView,
  ClubManagerTransferView,
} from "../../../application/dto/club-lifecycle.dto";
import {
  AcceptManagerTransferUseCase,
  CancelManagerTransferUseCase,
  GetCurrentManagerTransferUseCase,
  InitiateManagerTransferUseCase,
  RejectManagerTransferUseCase,
} from "../../../application/use-cases/club-manager-transfers.use-cases";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";
import { InitiateManagerTransferRequestDto } from "../dto/club-lifecycle-dtos";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import type { ApiSuccessEnvelope } from "./auth.controller";

interface AuthenticatedRequestMeta {
  requestId?: string;
  user?: AuthenticatedUser;
}

@Controller("clubs/:clubId/manager-transfers")
@UseGuards(JwtAuthGuard)
export class ClubManagerTransfersController {
  constructor(
    private readonly initiateManagerTransferUseCase: InitiateManagerTransferUseCase,
    private readonly getCurrentManagerTransferUseCase: GetCurrentManagerTransferUseCase,
    private readonly acceptManagerTransferUseCase: AcceptManagerTransferUseCase,
    private readonly rejectManagerTransferUseCase: RejectManagerTransferUseCase,
    private readonly cancelManagerTransferUseCase: CancelManagerTransferUseCase,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UsePipes(ZodValidationPipe)
  async initiateTransfer(
    @Param("clubId", new ParseUUIDPipe({ version: "4" })) clubId: string,
    @Body() body: InitiateManagerTransferRequestDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<ClubManagerTransferView>> {
    const currentManagerId = this.extractUserId(request);
    const data = await this.initiateManagerTransferUseCase.execute({
      clubId,
      currentManagerId,
      newManagerId: body.newManagerId,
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

  @Get("current")
  @HttpCode(HttpStatus.OK)
  async getCurrentTransfer(
    @Param("clubId", new ParseUUIDPipe({ version: "4" })) clubId: string,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<ClubManagerTransferDetailView>> {
    const requesterUserId = this.extractUserId(request);
    const data = await this.getCurrentManagerTransferUseCase.execute({
      clubId,
      requesterUserId,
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

  @Post(":transferId/accept")
  @HttpCode(HttpStatus.OK)
  async acceptTransfer(
    @Param("clubId", new ParseUUIDPipe({ version: "4" })) clubId: string,
    @Param("transferId", new ParseUUIDPipe({ version: "4" })) transferId: string,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<AcceptClubManagerTransferView>> {
    const userId = this.extractUserId(request);
    const data = await this.acceptManagerTransferUseCase.execute({
      clubId,
      transferId,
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

  @Post(":transferId/reject")
  @HttpCode(HttpStatus.OK)
  async rejectTransfer(
    @Param("clubId", new ParseUUIDPipe({ version: "4" })) clubId: string,
    @Param("transferId", new ParseUUIDPipe({ version: "4" })) transferId: string,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<ClubManagerTransferView>> {
    const userId = this.extractUserId(request);
    const data = await this.rejectManagerTransferUseCase.execute({
      clubId,
      transferId,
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

  @Post(":transferId/cancel")
  @HttpCode(HttpStatus.OK)
  async cancelTransfer(
    @Param("clubId", new ParseUUIDPipe({ version: "4" })) clubId: string,
    @Param("transferId", new ParseUUIDPipe({ version: "4" })) transferId: string,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<ClubManagerTransferView>> {
    const managerUserId = this.extractUserId(request);
    const data = await this.cancelManagerTransferUseCase.execute({
      clubId,
      transferId,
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
