import { ConfigService } from "@nestjs/config";
import { GUARDS_METADATA, PIPES_METADATA } from "@nestjs/common/constants";
import { Test, TestingModule } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { BlockUserUseCase } from "../../../application/use-cases/block-user.use-case";
import { ListBlockedUsersUseCase } from "../../../application/use-cases/list-blocked-users.use-case";
import { UnblockUserUseCase } from "../../../application/use-cases/unblock-user.use-case";
import { AccountStatus } from "../../../domain/enums/account-status.enum";
import { UserRole } from "../../../domain/enums/user-role.enum";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import { UserBlocksController } from "./user-blocks.controller";

describe("UserBlocksController", () => {
  let controller: UserBlocksController;
  let blockUserUseCase: jest.Mocked<Pick<BlockUserUseCase, "execute">>;
  let unblockUserUseCase: jest.Mocked<Pick<UnblockUserUseCase, "execute">>;
  let listBlockedUsersUseCase: jest.Mocked<
    Pick<ListBlockedUsersUseCase, "execute">
  >;

  const authUserId = "550e8400-e29b-41d4-a716-446655440000";
  const targetUserId = "550e8400-e29b-41d4-a716-446655440001";

  beforeEach(async () => {
    blockUserUseCase = {
      execute: jest.fn().mockResolvedValue({
        id: "block-uuid-1",
        blockedUserId: targetUserId,
        blockedAt: "2026-12-29T10:00:00.000Z",
      }),
    };
    unblockUserUseCase = {
      execute: jest.fn().mockResolvedValue({
        unblockedUserId: targetUserId,
        unblocked: true,
      }),
    };
    listBlockedUsersUseCase = {
      execute: jest.fn().mockResolvedValue({
        items: [
          {
            blockId: "block-uuid-1",
            blockedUserId: targetUserId,
            userName: "arjun_st",
            displayName: "Arjun ST",
            profileImage: "public/users/target/avatar.webp",
            blockedAt: "2026-12-29T10:00:00.000Z",
          },
        ],
        pagination: {
          page: 1,
          limit: 20,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UserBlocksController],
      providers: [
        { provide: BlockUserUseCase, useValue: blockUserUseCase },
        { provide: UnblockUserUseCase, useValue: unblockUserUseCase },
        { provide: ListBlockedUsersUseCase, useValue: listBlockedUsersUseCase },
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) =>
              key === "STORAGE_PUBLIC_BASE_URL"
                ? "https://cdn.trytrial.dev"
                : undefined,
          },
        },
      ],
    }).compile();

    controller = module.get<UserBlocksController>(UserBlocksController);
  });

  const authenticatedRequest = (requestId = "req-block-1") => ({
    requestId,
    user: {
      userId: authUserId,
      email: "player@example.com",
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
    },
  });

  it("applies JwtAuthGuard at controller level and ZodValidationPipe on POST /users/blocks", () => {
    const classGuards = Reflect.getMetadata(
      GUARDS_METADATA,
      UserBlocksController,
    ) as unknown[];
    const postPipes = Reflect.getMetadata(
      PIPES_METADATA,
      UserBlocksController.prototype.blockUser,
    ) as unknown[];

    expect(classGuards).toEqual([JwtAuthGuard]);
    expect(postPipes).toEqual([ZodValidationPipe]);
  });

  it("delegates blockUser with authenticated userId and returns envelope", async () => {
    const result = await controller.blockUser(
      { blockedUserId: targetUserId },
      authenticatedRequest("req-1"),
    );

    expect(blockUserUseCase.execute).toHaveBeenCalledWith({
      blockerUserId: authUserId,
      blockedUserId: targetUserId,
    });
    expect(result).toEqual({
      success: true,
      data: {
        id: "block-uuid-1",
        blockedUserId: targetUserId,
        blockedAt: "2026-12-29T10:00:00.000Z",
      },
      meta: {
        requestId: "req-1",
        timestamp: expect.any(String) as string,
      },
    });
  });

  it("delegates unblockUser with authenticated userId and returns envelope", async () => {
    const result = await controller.unblockUser(
      { blockedUserId: targetUserId },
      authenticatedRequest("req-2"),
    );

    expect(unblockUserUseCase.execute).toHaveBeenCalledWith({
      blockerUserId: authUserId,
      blockedUserId: targetUserId,
    });
    expect(result).toEqual({
      success: true,
      data: {
        unblockedUserId: targetUserId,
        unblocked: true,
      },
      meta: {
        requestId: "req-2",
        timestamp: expect.any(String) as string,
      },
    });
  });

  it("delegates listBlockedUsers and maps profileImageUrl via storage base URL", async () => {
    const result = await controller.listBlockedUsers(
      { page: 1, limit: 20 },
      authenticatedRequest("req-3"),
    );

    expect(listBlockedUsersUseCase.execute).toHaveBeenCalledWith({
      blockerUserId: authUserId,
      page: 1,
      limit: 20,
    });
    expect(result).toEqual({
      success: true,
      data: [
        {
          blockId: "block-uuid-1",
          blockedUserId: targetUserId,
          userName: "arjun_st",
          displayName: "Arjun ST",
          profileImageUrl:
            "https://cdn.trytrial.dev/public/users/target/avatar.webp",
          blockedAt: "2026-12-29T10:00:00.000Z",
        },
      ],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      meta: {
        requestId: "req-3",
        timestamp: expect.any(String) as string,
      },
    });
  });

  it("throws AccessTokenUnauthorizedException when request.user is absent", async () => {
    await expect(
      controller.blockUser({ blockedUserId: targetUserId }, {}),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
    await expect(
      controller.unblockUser({ blockedUserId: targetUserId }, {}),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
    await expect(
      controller.listBlockedUsers({ page: 1, limit: 20 }, {}),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
  });
});
