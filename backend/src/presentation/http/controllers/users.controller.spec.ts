import { ConfigService } from "@nestjs/config";
import { GUARDS_METADATA, PIPES_METADATA } from "@nestjs/common/constants";
import { Test, TestingModule } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { CancelAccountErasureUseCase } from "../../../application/use-cases/cancel-account-erasure.use-case";
import { DeactivateOwnAccountUseCase } from "../../../application/use-cases/deactivate-own-account.use-case";
import { GetAccountErasureStatusUseCase } from "../../../application/use-cases/get-account-erasure-status.use-case";
import { GetOwnUserProfileUseCase } from "../../../application/use-cases/get-own-user-profile.use-case";
import { GetPublicUserProfileUseCase } from "../../../application/use-cases/get-public-user-profile.use-case";
import { RequestAccountErasureUseCase } from "../../../application/use-cases/request-account-erasure.use-case";
import { UpdateOwnProfileImageUseCase } from "../../../application/use-cases/update-own-profile-image.use-case";
import { UpdateOwnUserProfileUseCase } from "../../../application/use-cases/update-own-user-profile.use-case";
import { AccountStatus } from "../../../domain/enums/account-status.enum";
import { UserRole } from "../../../domain/enums/user-role.enum";
import {
  AccessTokenUnauthorizedException,
  AccountInactiveException,
  ErasureCancellationExpiredException,
  ForbiddenActionException,
  UsernameTakenException,
  UserNotFoundException,
  UserProfileNotFoundException,
  VerificationTokenInvalidException,
} from "../../../domain/exceptions/domain.exception";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import { UsersController } from "./users.controller";

describe("UsersController", () => {
  let controller: UsersController;
  let getOwnUserProfileUseCase: jest.Mocked<
    Pick<GetOwnUserProfileUseCase, "execute">
  >;
  let getPublicUserProfileUseCase: jest.Mocked<
    Pick<GetPublicUserProfileUseCase, "execute">
  >;
  let updateOwnUserProfileUseCase: jest.Mocked<
    Pick<UpdateOwnUserProfileUseCase, "execute">
  >;
  let deactivateOwnAccountUseCase: jest.Mocked<
    Pick<DeactivateOwnAccountUseCase, "execute">
  >;
  let requestAccountErasureUseCase: jest.Mocked<
    Pick<RequestAccountErasureUseCase, "execute">
  >;
  let getAccountErasureStatusUseCase: jest.Mocked<
    Pick<GetAccountErasureStatusUseCase, "execute">
  >;
  let cancelAccountErasureUseCase: jest.Mocked<
    Pick<CancelAccountErasureUseCase, "execute">
  >;
  let updateOwnProfileImageUseCase: jest.Mocked<
    Pick<UpdateOwnProfileImageUseCase, "execute">
  >;

  const baseProfile = {
    id: "profile-uuid-1",
    userId: "550e8400-e29b-41d4-a716-446655440000",
    userName: "rahul_kerala",
    displayName: "Rahul Menon",
    phoneNo: "+919876543210",
    dateOfBirth: new Date("2001-05-14T00:00:00.000Z"),
    profileImage: "https://cdn.trytrial.app/avatars/rahul.png",
    bio: "Midfielder",
    location: "Kochi, Kerala",
    showOnlineStatus: true,
    lastSeenAt: new Date("2026-12-14T09:20:00.000Z"),
    createdAt: new Date("2026-12-10T08:00:00.000Z"),
    updatedAt: new Date("2026-12-14T09:30:00.000Z"),
  };

  beforeEach(async () => {
    getOwnUserProfileUseCase = {
      execute: jest.fn().mockResolvedValue(baseProfile),
    };
    getPublicUserProfileUseCase = {
      execute: jest.fn().mockResolvedValue({
        id: baseProfile.id,
        userId: baseProfile.userId,
        userName: baseProfile.userName,
        displayName: baseProfile.displayName,
        profileImage: "public/users/550e8400-e29b-41d4-a716-446655440000/avatar.webp",
        bio: baseProfile.bio,
        location: baseProfile.location,
        showOnlineStatus: false,
        lastSeenAt: baseProfile.lastSeenAt,
      }),
    };
    updateOwnUserProfileUseCase = {
      execute: jest.fn().mockResolvedValue({
        ...baseProfile,
        displayName: "Rahul Updated",
        showOnlineStatus: false,
      }),
    };

    updateOwnProfileImageUseCase = {
      execute: jest.fn().mockResolvedValue({
        profileImageKey:
          "public/users/550e8400-e29b-41d4-a716-446655440000/avatar.webp",
        profileImageUrl:
          "https://cdn.trytrial.dev/public/users/550e8400-e29b-41d4-a716-446655440000/avatar.webp",
      }),
    };
    deactivateOwnAccountUseCase = {
      execute: jest.fn().mockResolvedValue({
        status: AccountStatus.INACTIVE,
      }),
    };
    requestAccountErasureUseCase = {
      execute: jest.fn().mockResolvedValue({
        status: AccountStatus.INACTIVE,
        erasureStatus: "PENDING",
        erasureRequestedAt: "2026-12-28T09:00:00.000Z",
        erasureScheduledAt: "2027-01-27T09:00:00.000Z",
        erasureActionToken: "opaque-erasure-token",
      }),
    };
    getAccountErasureStatusUseCase = {
      execute: jest.fn().mockResolvedValue({
        erasureStatus: "PENDING",
        erasureRequestedAt: "2026-12-28T09:00:00.000Z",
        erasureScheduledAt: "2027-01-27T09:00:00.000Z",
        erasureCancelledAt: null,
        erasureCompletedAt: null,
      }),
    };
    cancelAccountErasureUseCase = {
      execute: jest.fn().mockResolvedValue({
        erasureStatus: "CANCELLED",
        erasureCancelledAt: "2026-12-28T10:00:00.000Z",
        accountStatus: AccountStatus.ACTIVE,
      }),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        {
          provide: GetOwnUserProfileUseCase,
          useValue: getOwnUserProfileUseCase,
        },
        {
          provide: GetPublicUserProfileUseCase,
          useValue: getPublicUserProfileUseCase,
        },
        {
          provide: UpdateOwnUserProfileUseCase,
          useValue: updateOwnUserProfileUseCase,
        },
        {
          provide: DeactivateOwnAccountUseCase,
          useValue: deactivateOwnAccountUseCase,
        },
        {
          provide: RequestAccountErasureUseCase,
          useValue: requestAccountErasureUseCase,
        },
        {
          provide: GetAccountErasureStatusUseCase,
          useValue: getAccountErasureStatusUseCase,
        },
        {
          provide: CancelAccountErasureUseCase,
          useValue: cancelAccountErasureUseCase,
        },
        {
          provide: UpdateOwnProfileImageUseCase,
          useValue: updateOwnProfileImageUseCase,
        },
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

    controller = moduleRef.get(UsersController);
  });

  it("protects GET /users/me/profile with JwtAuthGuard and PATCH /users/me/profile with JwtAuthGuard + ZodValidationPipe", () => {
    const getGuards = Reflect.getMetadata(
      GUARDS_METADATA,
      UsersController.prototype.getOwnProfile,
    ) as unknown[];
    const patchGuards = Reflect.getMetadata(
      GUARDS_METADATA,
      UsersController.prototype.updateOwnProfile,
    ) as unknown[];
    const patchPipes = Reflect.getMetadata(
      PIPES_METADATA,
      UsersController.prototype.updateOwnProfile,
    ) as unknown[];

    expect(getGuards).toEqual([JwtAuthGuard]);
    expect(patchGuards).toEqual([JwtAuthGuard]);
    expect(patchPipes).toEqual([ZodValidationPipe]);
  });

  it("GET extracts userId from request.user and returns sanitized ApiSuccessEnvelope", async () => {
    const response = await controller.getOwnProfile({
      requestId: "req-profile-1",
      user: {
        userId: "550e8400-e29b-41d4-a716-446655440000",
        email: "rahul@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
      },
    });

    expect(getOwnUserProfileUseCase.execute).toHaveBeenCalledWith({
      userId: "550e8400-e29b-41d4-a716-446655440000",
    });
    expect(response.success).toBe(true);
    expect(response.meta.requestId).toBe("req-profile-1");
    expect(response.data).toEqual({
      id: "profile-uuid-1",
      userName: "rahul_kerala",
      displayName: "Rahul Menon",
      phoneNo: "+919876543210",
      dateOfBirth: "2001-05-14",
      profileImage: "https://cdn.trytrial.app/avatars/rahul.png",
      bio: "Midfielder",
      location: "Kochi, Kerala",
      showOnlineStatus: true,
      lastSeenAt: "2026-12-14T09:20:00.000Z",
    });
  });

  it("PATCH extracts userId exclusively from request.user, delegates update, and propagates domain exceptions", async () => {
    const authReq = {
      requestId: "req-patch-1",
      user: {
        userId: "550e8400-e29b-41d4-a716-446655440000",
        email: "rahul@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
      },
    };

    const response = await controller.updateOwnProfile(
      {
        displayName: "Rahul Updated",
        showOnlineStatus: false,
      },
      authReq,
    );

    expect(updateOwnUserProfileUseCase.execute).toHaveBeenCalledWith({
      userId: "550e8400-e29b-41d4-a716-446655440000",
      userName: undefined,
      displayName: "Rahul Updated",
      phoneNo: undefined,
      dateOfBirth: undefined,
      bio: undefined,
      location: undefined,
      showOnlineStatus: false,
    });
    expect(response.success).toBe(true);
    expect(response.meta.requestId).toBe("req-patch-1");
    expect(response.data.displayName).toBe("Rahul Updated");
    expect(response.data.showOnlineStatus).toBe(false);

    updateOwnUserProfileUseCase.execute.mockRejectedValueOnce(
      new UserProfileNotFoundException(),
    );
    await expect(
      controller.updateOwnProfile({ bio: "Test" }, authReq),
    ).rejects.toBeInstanceOf(UserProfileNotFoundException);

    updateOwnUserProfileUseCase.execute.mockRejectedValueOnce(
      new UsernameTakenException(),
    );
    await expect(
      controller.updateOwnProfile({ userName: "taken_user" }, authReq),
    ).rejects.toBeInstanceOf(UsernameTakenException);
  });

  it("throws AccessTokenUnauthorizedException when request.user is absent", async () => {
    await expect(
      controller.getOwnProfile({
        requestId: "req-profile-missing",
      }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);

    await expect(
      controller.updateOwnProfile(
        { bio: "Updated" },
        { requestId: "req-patch-missing" },
      ),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);

    expect(getOwnUserProfileUseCase.execute).not.toHaveBeenCalled();
    expect(updateOwnUserProfileUseCase.execute).not.toHaveBeenCalled();
    expect(updateOwnProfileImageUseCase.execute).not.toHaveBeenCalled();
  });

  it("protects PATCH /users/me/profile/image with JwtAuthGuard + ZodValidationPipe and delegates upload confirmation", async () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      UsersController.prototype.updateOwnProfileImage,
    ) as unknown[];
    const pipes = Reflect.getMetadata(
      PIPES_METADATA,
      UsersController.prototype.updateOwnProfileImage,
    ) as unknown[];

    expect(guards).toEqual([JwtAuthGuard]);
    expect(pipes).toEqual([ZodValidationPipe]);

    const response = await controller.updateOwnProfileImage(
      {
        objectKey:
          "public/users/550e8400-e29b-41d4-a716-446655440000/avatar.webp",
        uploadToken: "signed-token",
      },
      {
        requestId: "req-img-1",
        user: {
          userId: "550e8400-e29b-41d4-a716-446655440000",
          email: "rahul@example.com",
          role: UserRole.USER,
          status: AccountStatus.ACTIVE,
        },
      },
    );

    expect(updateOwnProfileImageUseCase.execute).toHaveBeenCalledWith({
      userId: "550e8400-e29b-41d4-a716-446655440000",
      objectKey:
        "public/users/550e8400-e29b-41d4-a716-446655440000/avatar.webp",
      uploadToken: "signed-token",
    });
    expect(response.success).toBe(true);
    expect(response.data).toEqual({
      profileImageKey:
        "public/users/550e8400-e29b-41d4-a716-446655440000/avatar.webp",
      profileImageUrl:
        "https://cdn.trytrial.dev/public/users/550e8400-e29b-41d4-a716-446655440000/avatar.webp",
    });
  });

  it("resolves relative object keys using STORAGE_PUBLIC_BASE_URL in GET /users/me/profile", async () => {
    getOwnUserProfileUseCase.execute.mockResolvedValueOnce({
      ...baseProfile,
      profileImage:
        "public/users/550e8400-e29b-41d4-a716-446655440000/avatar.webp",
    });

    const response = await controller.getOwnProfile({
      requestId: "req-profile-key",
      user: {
        userId: "550e8400-e29b-41d4-a716-446655440000",
        email: "rahul@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
      },
    });

    expect(response.data.profileImage).toBe(
      "https://cdn.trytrial.dev/public/users/550e8400-e29b-41d4-a716-446655440000/avatar.webp",
    );
  });

  it("protects POST /users/me/deactivate with JwtAuthGuard and delegates authenticated userId cleanly", async () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      UsersController.prototype.deactivateOwnAccount,
    ) as unknown[];

    expect(guards).toEqual([JwtAuthGuard]);

    const response = await controller.deactivateOwnAccount({
      requestId: "req-deactivate-1",
      user: {
        userId: "550e8400-e29b-41d4-a716-446655440000",
        email: "rahul@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
      },
    });

    expect(deactivateOwnAccountUseCase.execute).toHaveBeenCalledWith({
      userId: "550e8400-e29b-41d4-a716-446655440000",
    });
    expect(response.success).toBe(true);
    expect(response.meta.requestId).toBe("req-deactivate-1");
    expect(response.data).toEqual({ status: AccountStatus.INACTIVE });

    deactivateOwnAccountUseCase.execute.mockRejectedValueOnce(
      new AccountInactiveException(),
    );
    await expect(
      controller.deactivateOwnAccount({
        requestId: "req-deactivate-2",
        user: {
          userId: "550e8400-e29b-41d4-a716-446655440000",
          email: "rahul@example.com",
          role: UserRole.USER,
          status: AccountStatus.ACTIVE,
        },
      }),
    ).rejects.toBeInstanceOf(AccountInactiveException);

    await expect(
      controller.deactivateOwnAccount({ requestId: "req-deactivate-no-user" }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
  });

  it("protects POST /users/me/erasure-request with JwtAuthGuard and delegates authenticated userId cleanly", async () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      UsersController.prototype.requestAccountErasure,
    ) as unknown[];

    expect(guards).toEqual([JwtAuthGuard]);

    const response = await controller.requestAccountErasure({
      requestId: "req-erasure-1",
      user: {
        userId: "550e8400-e29b-41d4-a716-446655440000",
        email: "rahul@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
      },
    });

    expect(requestAccountErasureUseCase.execute).toHaveBeenCalledWith({
      userId: "550e8400-e29b-41d4-a716-446655440000",
    });
    expect(response.success).toBe(true);
    expect(response.meta.requestId).toBe("req-erasure-1");
    expect(response.data).toEqual({
      status: AccountStatus.INACTIVE,
      erasureStatus: "PENDING",
      erasureRequestedAt: "2026-12-28T09:00:00.000Z",
      erasureScheduledAt: "2027-01-27T09:00:00.000Z",
      erasureActionToken: "opaque-erasure-token",
    });

    await expect(
      controller.requestAccountErasure({ requestId: "req-erasure-no-user" }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
  });

  it("exposes POST /users/me/erasure-request/status with ZodValidationPipe and no JwtAuthGuard", async () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      UsersController.prototype.getAccountErasureStatus,
    ) as unknown[] | undefined;
    const pipes = Reflect.getMetadata(
      PIPES_METADATA,
      UsersController.prototype.getAccountErasureStatus,
    ) as unknown[];

    expect(guards).toBeUndefined();
    expect(pipes).toEqual([ZodValidationPipe]);

    const response = await controller.getAccountErasureStatus(
      { erasureActionToken: "valid-erasure-action-token-12345" },
      { requestId: "req-status-1" },
    );

    expect(getAccountErasureStatusUseCase.execute).toHaveBeenCalledWith({
      erasureActionToken: "valid-erasure-action-token-12345",
    });
    expect(response.success).toBe(true);
    expect(response.meta.requestId).toBe("req-status-1");
    expect(response.data).toEqual({
      erasureStatus: "PENDING",
      erasureRequestedAt: "2026-12-28T09:00:00.000Z",
      erasureScheduledAt: "2027-01-27T09:00:00.000Z",
      erasureCancelledAt: null,
      erasureCompletedAt: null,
    });

    getAccountErasureStatusUseCase.execute.mockRejectedValueOnce(
      new VerificationTokenInvalidException(),
    );
    await expect(
      controller.getAccountErasureStatus(
        { erasureActionToken: "expired-or-invalid-token" },
        { requestId: "req-status-bad" },
      ),
    ).rejects.toBeInstanceOf(VerificationTokenInvalidException);
  });

  it("exposes POST /users/me/erasure-request/cancel with ZodValidationPipe and no JwtAuthGuard", async () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      UsersController.prototype.cancelAccountErasure,
    ) as unknown[] | undefined;
    const pipes = Reflect.getMetadata(
      PIPES_METADATA,
      UsersController.prototype.cancelAccountErasure,
    ) as unknown[];

    expect(guards).toBeUndefined();
    expect(pipes).toEqual([ZodValidationPipe]);

    const response = await controller.cancelAccountErasure(
      { erasureActionToken: "valid-erasure-action-token-12345" },
      { requestId: "req-cancel-1" },
    );

    expect(cancelAccountErasureUseCase.execute).toHaveBeenCalledWith({
      erasureActionToken: "valid-erasure-action-token-12345",
    });
    expect(response.success).toBe(true);
    expect(response.meta.requestId).toBe("req-cancel-1");
    expect(response.data).toEqual({
      erasureStatus: "CANCELLED",
      erasureCancelledAt: "2026-12-28T10:00:00.000Z",
      accountStatus: AccountStatus.ACTIVE,
    });

    cancelAccountErasureUseCase.execute.mockRejectedValueOnce(
      new ErasureCancellationExpiredException(),
    );
    await expect(
      controller.cancelAccountErasure(
        { erasureActionToken: "valid-erasure-action-token-12345" },
        { requestId: "req-cancel-expired" },
      ),
    ).rejects.toBeInstanceOf(ErasureCancellationExpiredException);
  });

  it("protects GET /users/:userId/profile with JwtAuthGuard, masks lastSeenAt when hidden, and never exposes private fields", async () => {
    const publicGuards = Reflect.getMetadata(
      GUARDS_METADATA,
      UsersController.prototype.getPublicProfile,
    ) as unknown[];
    expect(publicGuards).toEqual([JwtAuthGuard]);

    const targetId = "550e8400-e29b-41d4-a716-446655440001";
    const response = await controller.getPublicProfile(
      { userId: targetId },
      {
        requestId: "req-public-1",
        user: {
          userId: "550e8400-e29b-41d4-a716-446655440000",
          email: "caller@example.com",
          role: UserRole.USER,
          status: AccountStatus.ACTIVE,
        },
      },
    );

    expect(getPublicUserProfileUseCase.execute).toHaveBeenCalledWith({
      requesterUserId: "550e8400-e29b-41d4-a716-446655440000",
      targetUserId: targetId,
    });
    expect(response.success).toBe(true);
    expect(response.meta.requestId).toBe("req-public-1");
    expect(response.data).toEqual({
      id: "profile-uuid-1",
      userName: "rahul_kerala",
      displayName: "Rahul Menon",
      profileImage:
        "https://cdn.trytrial.dev/public/users/550e8400-e29b-41d4-a716-446655440000/avatar.webp",
      bio: "Midfielder",
      location: "Kochi, Kerala",
      showOnlineStatus: false,
      lastSeenAt: null,
    });
    expect("phoneNo" in response.data).toBe(false);
    expect("dateOfBirth" in response.data).toBe(false);

    getPublicUserProfileUseCase.execute.mockRejectedValueOnce(
      new UserNotFoundException(),
    );
    await expect(
      controller.getPublicProfile(
        { userId: targetId },
        {
          requestId: "req-public-missing",
          user: {
            userId: "550e8400-e29b-41d4-a716-446655440000",
            email: "caller@example.com",
            role: UserRole.USER,
            status: AccountStatus.ACTIVE,
          },
        },
      ),
    ).rejects.toBeInstanceOf(UserNotFoundException);

    getPublicUserProfileUseCase.execute.mockRejectedValueOnce(
      new ForbiddenActionException(),
    );
    await expect(
      controller.getPublicProfile(
        { userId: targetId },
        {
          requestId: "req-public-blocked",
          user: {
            userId: "550e8400-e29b-41d4-a716-446655440000",
            email: "caller@example.com",
            role: UserRole.USER,
            status: AccountStatus.ACTIVE,
          },
        },
      ),
    ).rejects.toBeInstanceOf(ForbiddenActionException);
  });
});
