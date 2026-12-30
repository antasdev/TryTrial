import { GUARDS_METADATA } from "@nestjs/common/constants";
import { Test, TestingModule } from "@nestjs/testing";
import { AdminApproveManagerApplicationUseCase } from "../../../application/use-cases/admin-approve-manager-application.use-case";
import { AdminGetManagerApplicationDetailUseCase } from "../../../application/use-cases/admin-get-manager-application-detail.use-case";
import { AdminListManagerApplicationsUseCase } from "../../../application/use-cases/admin-list-manager-applications.use-case";
import { AdminRejectManagerApplicationUseCase } from "../../../application/use-cases/admin-reject-manager-application.use-case";
import { AccountStatus } from "../../../domain/enums/account-status.enum";
import { ManagerApplicationStatus } from "../../../domain/enums/manager-application-status.enum";
import { UserRole } from "../../../domain/enums/user-role.enum";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";
import { ROLES_KEY } from "../decorators/roles.decorator";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import { RolesGuard } from "../guards/roles.guard";
import { AdminManagerApplicationsController } from "./admin-manager-applications.controller";

describe("AdminManagerApplicationsController", () => {
  const adminUserId = "770e8400-e29b-41d4-a716-446655440002";
  const applicationId = "880e8400-e29b-41d4-a716-446655440003";

  let controller: AdminManagerApplicationsController;
  let listUseCase: jest.Mocked<
    Pick<AdminListManagerApplicationsUseCase, "execute">
  >;
  let detailUseCase: jest.Mocked<
    Pick<AdminGetManagerApplicationDetailUseCase, "execute">
  >;
  let approveUseCase: jest.Mocked<
    Pick<AdminApproveManagerApplicationUseCase, "execute">
  >;
  let rejectUseCase: jest.Mocked<
    Pick<AdminRejectManagerApplicationUseCase, "execute">
  >;

  beforeEach(async () => {
    listUseCase = {
      execute: jest.fn().mockResolvedValue({
        items: [],
        pagination: {
          page: 1,
          limit: 20,
          totalItems: 0,
          totalPages: 0,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      }),
    };
    detailUseCase = {
      execute: jest.fn().mockResolvedValue({ id: applicationId }),
    };
    approveUseCase = {
      execute: jest.fn().mockResolvedValue({
        id: applicationId,
        status: ManagerApplicationStatus.APPROVED,
      }),
    };
    rejectUseCase = {
      execute: jest.fn().mockResolvedValue({
        id: applicationId,
        status: ManagerApplicationStatus.REJECTED,
      }),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [AdminManagerApplicationsController],
      providers: [
        { provide: AdminListManagerApplicationsUseCase, useValue: listUseCase },
        {
          provide: AdminGetManagerApplicationDetailUseCase,
          useValue: detailUseCase,
        },
        {
          provide: AdminApproveManagerApplicationUseCase,
          useValue: approveUseCase,
        },
        {
          provide: AdminRejectManagerApplicationUseCase,
          useValue: rejectUseCase,
        },
      ],
    }).compile();

    controller = moduleRef.get(AdminManagerApplicationsController);
  });

  it("enforces JwtAuthGuard, RolesGuard, and ADMIN role metadata", () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      AdminManagerApplicationsController,
    ) as unknown[];
    const roles = Reflect.getMetadata(
      ROLES_KEY,
      AdminManagerApplicationsController,
    ) as unknown[];

    expect(guards).toEqual([JwtAuthGuard, RolesGuard]);
    expect(roles).toEqual([UserRole.ADMIN]);
  });

  it("delegates list, detail, approve, and reject actions with authenticated adminUserId", async () => {
    const req = {
      requestId: "req-admin-1",
      user: {
        userId: adminUserId,
        email: "admin@example.com",
        role: UserRole.ADMIN,
        status: AccountStatus.ACTIVE,
      },
    };

    const listed = await controller.listApplications(
      {
        status: ManagerApplicationStatus.PENDING,
        page: 1,
        limit: 20,
        sortOrder: "asc",
      },
      req,
    );
    expect(listed.success).toBe(true);
    expect(listUseCase.execute).toHaveBeenCalledTimes(1);

    await controller.getApplicationDetail(applicationId, req);
    expect(detailUseCase.execute).toHaveBeenCalledWith(applicationId);

    await controller.approveApplication(applicationId, req);
    expect(approveUseCase.execute).toHaveBeenCalledWith({
      applicationId,
      adminUserId,
    });

    await controller.rejectApplication(
      applicationId,
      { rejectionReason: "Incomplete document" },
      req,
    );
    expect(rejectUseCase.execute).toHaveBeenCalledWith({
      applicationId,
      adminUserId,
      rejectionReason: "Incomplete document",
    });

    await expect(
      controller.approveApplication(applicationId, {
        requestId: "missing-admin",
      }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
  });
});
