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
import { Throttle } from "@nestjs/throttler";
import { ZodValidationPipe } from "nestjs-zod";
import { randomUUID } from "node:crypto";
import type { AuthenticatedUser } from "../../../application/dto/authenticated-user.dto";
import type {
  ManagerApplicationProofUrlResult,
  ManagerApplicationView,
  OwnManagerApplicationsResult,
} from "../../../application/dto/manager-applications.dto";
import { GetManagerApplicationProofUrlUseCase } from "../../../application/use-cases/get-manager-application-proof-url.use-case";
import { GetOwnManagerApplicationsUseCase } from "../../../application/use-cases/get-own-manager-applications.use-case";
import { SubmitManagerApplicationUseCase } from "../../../application/use-cases/submit-manager-application.use-case";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";
import { SubmitManagerApplicationRequestDto } from "../dto/manager-application-dtos";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import type { ApiSuccessEnvelope } from "./auth.controller";

interface AuthenticatedApplicationRequest {
  requestId?: string;
  user?: AuthenticatedUser;
}

@Controller("manager-applications")
@UseGuards(JwtAuthGuard)
export class ManagerApplicationsController {
  constructor(
    private readonly submitManagerApplicationUseCase: SubmitManagerApplicationUseCase,
    private readonly getOwnManagerApplicationsUseCase: GetOwnManagerApplicationsUseCase,
    private readonly getManagerApplicationProofUrlUseCase: GetManagerApplicationProofUrlUseCase,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UsePipes(ZodValidationPipe)
  async submitApplication(
    @Body() body: SubmitManagerApplicationRequestDto,
    @Req() request: AuthenticatedApplicationRequest,
  ): Promise<ApiSuccessEnvelope<ManagerApplicationView>> {
    const userId = this.extractUserId(request);

    const data = await this.submitManagerApplicationUseCase.execute({
      userId,
      reason: body.reason,
      proofDocumentKey: body.proofDocumentKey,
      proofUploadToken: body.proofUploadToken,
      proposedClubName: body.proposedClubName,
      proposedDescription: body.proposedDescription,
      proposedLocation: body.proposedLocation,
      proposedDistrict: body.proposedDistrict,
      proposedContactEmail: body.proposedContactEmail,
      proposedContactPhone: body.proposedContactPhone,
      ...(body.proposedLogoKey !== undefined
        ? { proposedLogoKey: body.proposedLogoKey }
        : {}),
      ...(body.proposedLogoUploadToken !== undefined
        ? { proposedLogoUploadToken: body.proposedLogoUploadToken }
        : {}),
      ...(body.proposedCoverImageKey !== undefined
        ? { proposedCoverImageKey: body.proposedCoverImageKey }
        : {}),
      ...(body.proposedCoverImageUploadToken !== undefined
        ? { proposedCoverImageUploadToken: body.proposedCoverImageUploadToken }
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

  @Get("me")
  @HttpCode(HttpStatus.OK)
  async getOwnApplications(
    @Req() request: AuthenticatedApplicationRequest,
  ): Promise<ApiSuccessEnvelope<OwnManagerApplicationsResult>> {
    const userId = this.extractUserId(request);
    const data = await this.getOwnManagerApplicationsUseCase.execute(userId);

    return {
      success: true,
      data,
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Get(":applicationId/proof-url")
  @HttpCode(HttpStatus.OK)
  async getProofDownloadUrl(
    @Param("applicationId", new ParseUUIDPipe({ version: "4" }))
    applicationId: string,
    @Req() request: AuthenticatedApplicationRequest,
  ): Promise<ApiSuccessEnvelope<ManagerApplicationProofUrlResult>> {
    const requesterUserId = this.extractUserId(request);
    const requesterRole = request.user?.role;
    if (!requesterRole) {
      throw new AccessTokenUnauthorizedException();
    }

    const data = await this.getManagerApplicationProofUrlUseCase.execute({
      applicationId,
      requesterUserId,
      requesterRole,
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

  private extractUserId(request: AuthenticatedApplicationRequest): string {
    const userId = request.user?.userId;
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }
    return userId;
  }
}
