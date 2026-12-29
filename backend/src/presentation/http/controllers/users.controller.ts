import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Optional,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
  UsePipes,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Throttle } from "@nestjs/throttler";
import { ZodValidationPipe } from "nestjs-zod";
import { randomUUID } from "node:crypto";
import type { AuthenticatedUser } from "../../../application/dto/authenticated-user.dto";
import type { CancelAccountErasureResult } from "../../../application/dto/cancel-account-erasure.dto";
import type { DeactivateOwnAccountResult } from "../../../application/dto/deactivate-own-account.dto";
import type { GetAccountErasureStatusResult } from "../../../application/dto/get-account-erasure-status.dto";
import type { RequestAccountErasureResult } from "../../../application/dto/request-account-erasure.dto";
import type { UpdateOwnProfileImageResult } from "../../../application/dto/update-own-profile-image.dto";
import { CancelAccountErasureUseCase } from "../../../application/use-cases/cancel-account-erasure.use-case";
import { DeactivateOwnAccountUseCase } from "../../../application/use-cases/deactivate-own-account.use-case";
import { GetAccountErasureStatusUseCase } from "../../../application/use-cases/get-account-erasure-status.use-case";
import { GetOwnUserProfileUseCase } from "../../../application/use-cases/get-own-user-profile.use-case";
import { GetPublicUserProfileUseCase } from "../../../application/use-cases/get-public-user-profile.use-case";
import { RequestAccountErasureUseCase } from "../../../application/use-cases/request-account-erasure.use-case";
import { UpdateOwnProfileImageUseCase } from "../../../application/use-cases/update-own-profile-image.use-case";
import { UpdateOwnUserProfileUseCase } from "../../../application/use-cases/update-own-user-profile.use-case";
import type { UserProfileEntity } from "../../../domain/entities/user.entity";
import {
  AccessTokenUnauthorizedException,
  StorageServiceUnavailableException,
} from "../../../domain/exceptions/domain.exception";
import { resolveStoragePublicBaseUrl } from "../../../infrastructure/storage/storage-config.util";
import { ErasureActionTokenRequestDto } from "../dto/erasure-action-token-request.dto";
import type { OwnUserProfileResponseDto } from "../dto/own-user-profile-response.dto";
import { UpdateOwnProfileImageRequestDto } from "../dto/update-own-profile-image-request.dto";
import { UpdateOwnProfileRequestDto } from "../dto/update-own-profile-request.dto";
import {
  UserIdParamsDto,
  UserIdParamsSchema,
} from "../dto/user-id-params.dto";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import {
  type UserProfileResponseDto,
  UserResponseMapper,
} from "../mappers/user-response.mapper";
import type { ApiSuccessEnvelope } from "./auth.controller";

interface AuthenticatedRequestMeta {
  requestId?: string;
  user?: AuthenticatedUser;
}

const userIdParamsPipe = new ZodValidationPipe(UserIdParamsSchema);

@Controller("users")
export class UsersController {
  constructor(
    private readonly getOwnUserProfileUseCase: GetOwnUserProfileUseCase,
    private readonly getPublicUserProfileUseCase: GetPublicUserProfileUseCase,
    private readonly updateOwnUserProfileUseCase: UpdateOwnUserProfileUseCase,
    private readonly deactivateOwnAccountUseCase: DeactivateOwnAccountUseCase,
    private readonly requestAccountErasureUseCase: RequestAccountErasureUseCase,
    private readonly getAccountErasureStatusUseCase: GetAccountErasureStatusUseCase,
    private readonly cancelAccountErasureUseCase: CancelAccountErasureUseCase,
    @Optional()
    private readonly updateOwnProfileImageUseCase?: UpdateOwnProfileImageUseCase,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  @Get("me/profile")
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  async getOwnProfile(
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<OwnUserProfileResponseDto>> {
    const userId = this.extractAuthenticatedUserId(request);
    const profile = await this.getOwnUserProfileUseCase.execute({ userId });
    return this.buildProfileEnvelope(profile, request);
  }

  @Get(":userId/profile")
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  async getPublicProfile(
    @Param(userIdParamsPipe) params: UserIdParamsDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<UserProfileResponseDto>> {
    const requesterUserId = this.extractAuthenticatedUserId(request);
    const profile = await this.getPublicUserProfileUseCase.execute({
      requesterUserId,
      targetUserId: params.userId,
    });

    return {
      success: true,
      data: UserResponseMapper.toProfileResponse(profile, {
        maskLastSeenWhenHidden: true,
        storagePublicBaseUrl: resolveStoragePublicBaseUrl(this.configService),
      }),
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Patch("me/profile")
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @UsePipes(ZodValidationPipe)
  async updateOwnProfile(
    @Body() body: UpdateOwnProfileRequestDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<OwnUserProfileResponseDto>> {
    const userId = this.extractAuthenticatedUserId(request);
    const profile = await this.updateOwnUserProfileUseCase.execute({
      userId,
      userName: body.userName,
      displayName: body.displayName,
      phoneNo: body.phoneNo,
      dateOfBirth: body.dateOfBirth,
      bio: body.bio,
      location: body.location,
      showOnlineStatus: body.showOnlineStatus,
    });

    return this.buildProfileEnvelope(profile, request);
  }

  @Patch("me/profile/image")
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UsePipes(ZodValidationPipe)
  async updateOwnProfileImage(
    @Body() body: UpdateOwnProfileImageRequestDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<UpdateOwnProfileImageResult>> {
    if (!this.updateOwnProfileImageUseCase) {
      throw new StorageServiceUnavailableException();
    }

    const userId = this.extractAuthenticatedUserId(request);
    const data = await this.updateOwnProfileImageUseCase.execute({
      userId,
      objectKey: body.objectKey,
      uploadToken: body.uploadToken,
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

  @Post("me/deactivate")
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  async deactivateOwnAccount(
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<DeactivateOwnAccountResult>> {
    const userId = this.extractAuthenticatedUserId(request);
    const data = await this.deactivateOwnAccountUseCase.execute({ userId });

    return {
      success: true,
      data,
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post("me/erasure-request")
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(JwtAuthGuard)
  async requestAccountErasure(
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<RequestAccountErasureResult>> {
    const userId = this.extractAuthenticatedUserId(request);
    const data = await this.requestAccountErasureUseCase.execute({ userId });

    return {
      success: true,
      data,
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post("me/erasure-request/status")
  @HttpCode(HttpStatus.OK)
  @UsePipes(ZodValidationPipe)
  async getAccountErasureStatus(
    @Body() body: ErasureActionTokenRequestDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<GetAccountErasureStatusResult>> {
    const data = await this.getAccountErasureStatusUseCase.execute({
      erasureActionToken: body.erasureActionToken,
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

  @Post("me/erasure-request/cancel")
  @HttpCode(HttpStatus.OK)
  @UsePipes(ZodValidationPipe)
  async cancelAccountErasure(
    @Body() body: ErasureActionTokenRequestDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<CancelAccountErasureResult>> {
    const data = await this.cancelAccountErasureUseCase.execute({
      erasureActionToken: body.erasureActionToken,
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

  private extractAuthenticatedUserId(request: AuthenticatedRequestMeta): string {
    const userId = request.user?.userId;
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }
    return userId;
  }

  private buildProfileEnvelope(
    profile: UserProfileEntity,
    request: AuthenticatedRequestMeta,
  ): ApiSuccessEnvelope<OwnUserProfileResponseDto> {
    return {
      success: true,
      data: UserResponseMapper.toOwnProfileResponse(
        profile,
        resolveStoragePublicBaseUrl(this.configService),
      ),
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }
}
