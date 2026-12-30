import { GUARDS_METADATA, PIPES_METADATA } from "@nestjs/common/constants";
import { Test, TestingModule } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { CreatePresignedUploadUseCase } from "../../../application/use-cases/create-presigned-upload.use-case";
import { AccountStatus } from "../../../domain/enums/account-status.enum";
import { UserRole } from "../../../domain/enums/user-role.enum";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import { UploadsController } from "./uploads.controller";

describe("UploadsController", () => {
  let controller: UploadsController;
  let createPresignedUploadUseCase: jest.Mocked<
    Pick<CreatePresignedUploadUseCase, "execute">
  >;

  beforeEach(async () => {
    createPresignedUploadUseCase = {
      execute: jest.fn().mockResolvedValue({
        uploadMethod: "POST",
        uploadUrl: "https://trytrial-dev-public.s3.us-east-1.amazonaws.com",
        fields: { key: "public/users/u1/obj.webp" },
        objectKey: "public/users/u1/obj.webp",
        uploadToken: "signed-token",
        expiresInSeconds: 300,
      }),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [UploadsController],
      providers: [
        {
          provide: CreatePresignedUploadUseCase,
          useValue: createPresignedUploadUseCase,
        },
      ],
    }).compile();

    controller = moduleRef.get(UploadsController);
  });

  it("protects POST /uploads/presign with JwtAuthGuard and ZodValidationPipe", () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      UploadsController.prototype.createPresignedUpload,
    ) as unknown[];
    const pipes = Reflect.getMetadata(
      PIPES_METADATA,
      UploadsController.prototype.createPresignedUpload,
    ) as unknown[];

    expect(guards).toEqual([JwtAuthGuard]);
    expect(pipes).toEqual([ZodValidationPipe]);
  });

  it("delegates to CreatePresignedUploadUseCase with authenticated userId and returns envelope", async () => {
    const response = await controller.createPresignedUpload(
      {
        purpose: "USER_PROFILE_IMAGE",
        contentType: "image/webp",
        fileSize: 1024,
      },
      {
        requestId: "req-presign-1",
        user: {
          userId: "user-uuid-1",
          email: "player@example.com",
          role: UserRole.USER,
          status: AccountStatus.ACTIVE,
        },
      },
    );

    expect(createPresignedUploadUseCase.execute).toHaveBeenCalledWith({
      userId: "user-uuid-1",
      purpose: "USER_PROFILE_IMAGE",
      contentType: "image/webp",
      fileSize: 1024,
    });
    expect(response.success).toBe(true);
    expect(response.meta.requestId).toBe("req-presign-1");
    expect(response.data.uploadMethod).toBe("POST");

    await controller.createPresignedUpload(
      {
        purpose: "CLUB_LOGO",
        contentType: "image/png",
        fileSize: 2048,
        clubId: "club-uuid-1",
      },
      {
        requestId: "req-presign-club",
        user: {
          userId: "user-uuid-1",
          email: "player@example.com",
          role: UserRole.USER,
          status: AccountStatus.ACTIVE,
        },
      },
    );
    expect(createPresignedUploadUseCase.execute).toHaveBeenLastCalledWith({
      userId: "user-uuid-1",
      purpose: "CLUB_LOGO",
      contentType: "image/png",
      fileSize: 2048,
      clubId: "club-uuid-1",
    });
  });

  it("throws AccessTokenUnauthorizedException when request.user is absent", async () => {
    await expect(
      controller.createPresignedUpload(
        {
          purpose: "USER_PROFILE_IMAGE",
          contentType: "image/webp",
          fileSize: 1024,
        },
        { requestId: "req-missing-user" },
      ),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
  });
});
