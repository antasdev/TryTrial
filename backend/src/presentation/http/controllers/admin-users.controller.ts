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
import type {
  AdminPaginationMeta,
  AdminReactivateUserResponse,
  AdminSuspendUserResponse,
  AdminUserSummaryItem,
} from "../../../application/dto/admin-users.dto";
import type { AuthenticatedUser } from "../../../application/dto/authenticated-user.dto";
import { AdminListUsersUseCase } from "../../../application/use-cases/admin-list-users.use-case";
import { AdminReactivateUserUseCase } from "../../../application/use-cases/admin-reactivate-user.use-case";
import { AdminSuspendUserUseCase } from "../../../application/use-cases/admin-suspend-user.use-case";
import { UserRole } from "../../../domain/enums/user-role.enum";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";
import { Roles } from "../decorators/roles.decorator";
import {
  AdminListUsersQueryDto,
  AdminListUsersQuerySchema,
} from "../dto/admin-list-users-query.dto";
import {
  AdminSuspendUserRequestDto,
  AdminSuspendUserRequestSchema,
} from "../dto/admin-suspend-user-request.dto";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import { RolesGuard } from "../guards/roles.guard";
import type { ApiSuccessEnvelope } from "./auth.controller";

interface AuthenticatedAdminRequest {
  requestId?: string;
  user?: AuthenticatedUser;
}

export interface AdminPaginatedSuccessEnvelope<T>
  extends ApiSuccessEnvelope<T> {
  pagination: AdminPaginationMeta;
}

const adminListUsersQueryPipe = new ZodValidationPipe(AdminListUsersQuerySchema);
const baseAdminSuspendBodyPipe = new ZodValidationPipe(
  AdminSuspendUserRequestSchema,
);
const adminSuspendBodyPipe: PipeTransform = {
  transform(value: unknown, metadata: ArgumentMetadata): unknown {
    return baseAdminSuspendBodyPipe.transform(
      value === undefined ? {} : value,
      metadata,
    );
  },
};

@Controller("admin/users")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminUsersController {
  constructor(
    private readonly adminListUsersUseCase: AdminListUsersUseCase,
    private readonly adminSuspendUserUseCase: AdminSuspendUserUseCase,
    private readonly adminReactivateUserUseCase: AdminReactivateUserUseCase,
  ) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  async listUsers(
    @Query(adminListUsersQueryPipe) query: AdminListUsersQueryDto,
    @Req() request: AuthenticatedAdminRequest,
  ): Promise<AdminPaginatedSuccessEnvelope<AdminUserSummaryItem[]>> {
    this.extractAdminUserId(request);

    const result = await this.adminListUsersUseCase.execute({
      page: query.page,
      limit: query.limit,
      role: query.role,
      status: query.status,
      q: query.q,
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

  @Post(":userId/suspend")
  @HttpCode(HttpStatus.OK)
  async suspendUser(
    @Param("userId", new ParseUUIDPipe({ version: "4" })) userId: string,
    @Body(adminSuspendBodyPipe) body: AdminSuspendUserRequestDto | undefined,
    @Req() request: AuthenticatedAdminRequest,
  ): Promise<ApiSuccessEnvelope<AdminSuspendUserResponse>> {
    const adminUserId = this.extractAdminUserId(request);
    const data = await this.adminSuspendUserUseCase.execute({
      targetUserId: userId,
      adminUserId,
      reason: body?.reason,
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

  @Post(":userId/reactivate")
  @HttpCode(HttpStatus.OK)
  async reactivateUser(
    @Param("userId", new ParseUUIDPipe({ version: "4" })) userId: string,
    @Req() request: AuthenticatedAdminRequest,
  ): Promise<ApiSuccessEnvelope<AdminReactivateUserResponse>> {
    const adminUserId = this.extractAdminUserId(request);
    const data = await this.adminReactivateUserUseCase.execute({
      targetUserId: userId,
      adminUserId,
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

  private extractAdminUserId(request: AuthenticatedAdminRequest): string {
    const userId = request.user?.userId;
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }
    return userId;
  }
}
