import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
  UsePipes,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ZodValidationPipe } from "nestjs-zod";
import { randomUUID } from "node:crypto";
import type { AuthenticatedUser } from "../../../application/dto/authenticated-user.dto";
import type { CreatePresignedUploadResult } from "../../../application/dto/create-presigned-upload.dto";
import { CreatePresignedUploadUseCase } from "../../../application/use-cases/create-presigned-upload.use-case";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";
import { PresignUploadRequestDto } from "../dto/presign-upload-request.dto";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import type { ApiSuccessEnvelope } from "./auth.controller";

interface AuthenticatedUploadRequest {
  requestId?: string;
  user?: AuthenticatedUser;
}

@Controller("uploads")
export class UploadsController {
  constructor(
    private readonly createPresignedUploadUseCase: CreatePresignedUploadUseCase,
  ) {}

  @Post("presign")
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @UsePipes(ZodValidationPipe)
  async createPresignedUpload(
    @Body() body: PresignUploadRequestDto,
    @Req() request: AuthenticatedUploadRequest,
  ): Promise<ApiSuccessEnvelope<CreatePresignedUploadResult>> {
    const userId = request.user?.userId;
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }

    const data = await this.createPresignedUploadUseCase.execute({
      userId,
      purpose: body.purpose,
      contentType: body.contentType,
      fileSize: body.fileSize,
      ...(body.clubId !== undefined ? { clubId: body.clubId } : {}),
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
}
