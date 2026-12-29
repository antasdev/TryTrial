import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Optional,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
  UsePipes,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ZodValidationPipe } from "nestjs-zod";
import { randomUUID } from "node:crypto";
import type { AuthenticatedUser } from "../../../application/dto/authenticated-user.dto";
import type { UserBlockPaginationMeta } from "../../../application/dto/user-block.dto";
import { BlockUserUseCase } from "../../../application/use-cases/block-user.use-case";
import { ListBlockedUsersUseCase } from "../../../application/use-cases/list-blocked-users.use-case";
import { UnblockUserUseCase } from "../../../application/use-cases/unblock-user.use-case";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";
import { resolveStoragePublicBaseUrl } from "../../../infrastructure/storage/storage-config.util";
import {
  BlockedUserIdParamsDto,
  BlockedUserIdParamsSchema,
  type BlockedUserItemResponseDto,
  BlockUserRequestDto,
  type BlockUserResponseDto,
  ListBlockedUsersQueryDto,
  ListBlockedUsersQuerySchema,
  type UnblockUserResponseDto,
} from "../dto/user-block-dtos";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import { UserBlockResponseMapper } from "../mappers/user-block-response.mapper";
import type { ApiSuccessEnvelope } from "./auth.controller";

interface AuthenticatedRequestMeta {
  requestId?: string;
  user?: AuthenticatedUser;
}

export interface UserBlockPaginatedSuccessEnvelope<T>
  extends ApiSuccessEnvelope<T> {
  pagination: UserBlockPaginationMeta;
}

const blockedUserIdParamsPipe = new ZodValidationPipe(BlockedUserIdParamsSchema);
const listBlockedUsersQueryPipe = new ZodValidationPipe(
  ListBlockedUsersQuerySchema,
);

@Controller("users/blocks")
@UseGuards(JwtAuthGuard)
export class UserBlocksController {
  constructor(
    private readonly blockUserUseCase: BlockUserUseCase,
    private readonly unblockUserUseCase: UnblockUserUseCase,
    private readonly listBlockedUsersUseCase: ListBlockedUsersUseCase,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UsePipes(ZodValidationPipe)
  async blockUser(
    @Body() body: BlockUserRequestDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<BlockUserResponseDto>> {
    const blockerUserId = this.extractAuthenticatedUserId(request);
    const data = await this.blockUserUseCase.execute({
      blockerUserId,
      blockedUserId: body.blockedUserId,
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

  @Delete(":blockedUserId")
  @HttpCode(HttpStatus.OK)
  async unblockUser(
    @Param(blockedUserIdParamsPipe) params: BlockedUserIdParamsDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<ApiSuccessEnvelope<UnblockUserResponseDto>> {
    const blockerUserId = this.extractAuthenticatedUserId(request);
    const data = await this.unblockUserUseCase.execute({
      blockerUserId,
      blockedUserId: params.blockedUserId,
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
  async listBlockedUsers(
    @Query(listBlockedUsersQueryPipe) query: ListBlockedUsersQueryDto,
    @Req() request: AuthenticatedRequestMeta,
  ): Promise<UserBlockPaginatedSuccessEnvelope<BlockedUserItemResponseDto[]>> {
    const blockerUserId = this.extractAuthenticatedUserId(request);
    const result = await this.listBlockedUsersUseCase.execute({
      blockerUserId,
      page: query.page,
      limit: query.limit,
    });

    const storagePublicBaseUrl = resolveStoragePublicBaseUrl(
      this.configService,
    );

    return {
      success: true,
      data: result.items.map((item) =>
        UserBlockResponseMapper.toBlockedUserItemResponse(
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

  private extractAuthenticatedUserId(request: AuthenticatedRequestMeta): string {
    const userId = request.user?.userId;
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }
    return userId;
  }
}
