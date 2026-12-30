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
  AdminManagerApplicationDetailResult,
  AdminManagerApplicationSummaryItem,
  ApproveManagerApplicationResult,
  RejectManagerApplicationResult,
} from "../../../application/dto/manager-applications.dto";
import { AdminApproveManagerApplicationUseCase } from "../../../application/use-cases/admin-approve-manager-application.use-case";
import { AdminGetManagerApplicationDetailUseCase } from "../../../application/use-cases/admin-get-manager-application-detail.use-case";
import { AdminListManagerApplicationsUseCase } from "../../../application/use-cases/admin-list-manager-applications.use-case";
import { AdminRejectManagerApplicationUseCase } from "../../../application/use-cases/admin-reject-manager-application.use-case";
import { UserRole } from "../../../domain/enums/user-role.enum";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";
import type { AdminManagerApplicationPaginationMeta } from "../../../domain/repositories/manager-application.repository.interface";
import { Roles } from "../decorators/roles.decorator";
import {
  AdminListManagerApplicationsQueryDto,
  AdminListManagerApplicationsQuerySchema,
  RejectManagerApplicationRequestDto,
  RejectManagerApplicationRequestSchema,
} from "../dto/manager-application-dtos";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import { RolesGuard } from "../guards/roles.guard";
import type { ApiSuccessEnvelope } from "./auth.controller";

interface AuthenticatedAdminRequest {
  requestId?: string;
  user?: AuthenticatedUser;
}

export interface AdminManagerApplicationsPaginatedEnvelope<T>
  extends ApiSuccessEnvelope<T> {
  pagination: AdminManagerApplicationPaginationMeta;
}

const adminListManagerApplicationsQueryPipe = new ZodValidationPipe(
  AdminListManagerApplicationsQuerySchema,
);
const baseRejectApplicationPipe = new ZodValidationPipe(
  RejectManagerApplicationRequestSchema,
);
const rejectApplicationBodyPipe: PipeTransform = {
  transform(value: unknown, metadata: ArgumentMetadata): unknown {
    return baseRejectApplicationPipe.transform(
      value === undefined ? {} : value,
      metadata,
    );
  },
};

@Controller("admin/manager-applications")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminManagerApplicationsController {
  constructor(
    private readonly adminListManagerApplicationsUseCase: AdminListManagerApplicationsUseCase,
    private readonly adminGetManagerApplicationDetailUseCase: AdminGetManagerApplicationDetailUseCase,
    private readonly adminApproveManagerApplicationUseCase: AdminApproveManagerApplicationUseCase,
    private readonly adminRejectManagerApplicationUseCase: AdminRejectManagerApplicationUseCase,
  ) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  async listApplications(
    @Query(adminListManagerApplicationsQueryPipe)
    query: AdminListManagerApplicationsQueryDto,
    @Req() request: AuthenticatedAdminRequest,
  ): Promise<
    AdminManagerApplicationsPaginatedEnvelope<
      AdminManagerApplicationSummaryItem[]
    >
  > {
    this.extractAdminUserId(request);

    const result = await this.adminListManagerApplicationsUseCase.execute({
      status: query.status,
      q: query.q,
      page: query.page,
      limit: query.limit,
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

  @Get(":applicationId")
  @HttpCode(HttpStatus.OK)
  async getApplicationDetail(
    @Param("applicationId", new ParseUUIDPipe({ version: "4" }))
    applicationId: string,
    @Req() request: AuthenticatedAdminRequest,
  ): Promise<ApiSuccessEnvelope<AdminManagerApplicationDetailResult>> {
    this.extractAdminUserId(request);
    const data =
      await this.adminGetManagerApplicationDetailUseCase.execute(applicationId);

    return {
      success: true,
      data,
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post(":applicationId/approve")
  @HttpCode(HttpStatus.OK)
  async approveApplication(
    @Param("applicationId", new ParseUUIDPipe({ version: "4" }))
    applicationId: string,
    @Req() request: AuthenticatedAdminRequest,
  ): Promise<ApiSuccessEnvelope<ApproveManagerApplicationResult>> {
    const adminUserId = this.extractAdminUserId(request);
    const data = await this.adminApproveManagerApplicationUseCase.execute({
      applicationId,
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

  @Post(":applicationId/reject")
  @HttpCode(HttpStatus.OK)
  async rejectApplication(
    @Param("applicationId", new ParseUUIDPipe({ version: "4" }))
    applicationId: string,
    @Body(rejectApplicationBodyPipe) body: RejectManagerApplicationRequestDto,
    @Req() request: AuthenticatedAdminRequest,
  ): Promise<ApiSuccessEnvelope<RejectManagerApplicationResult>> {
    const adminUserId = this.extractAdminUserId(request);
    const data = await this.adminRejectManagerApplicationUseCase.execute({
      applicationId,
      adminUserId,
      rejectionReason: body.rejectionReason,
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
