import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { AUTH_SESSION_STORE } from "../../src/application/interfaces/auth-session-store.interface";
import { ERASURE_ACTION_TOKEN_STORE } from "../../src/application/interfaces/erasure-action-token-store.interface";
import { FILE_STORAGE_SERVICE } from "../../src/application/interfaces/file-storage-service.interface";
import { IMAGE_VALIDATOR } from "../../src/application/interfaces/image-validator.interface";
import { OAUTH_STATE_STORE } from "../../src/application/interfaces/oauth-state-store.interface";
import { PASSWORD_RESET_STORE } from "../../src/application/interfaces/password-reset-store.interface";
import { UPLOAD_TOKEN_SERVICE } from "../../src/application/interfaces/upload-token-service.interface";
import { UPLOAD_TOKEN_STORE } from "../../src/application/interfaces/upload-token-store.interface";
import { VERIFICATION_STORE } from "../../src/application/interfaces/verification-store.interface";
import { CreatePresignedUploadUseCase } from "../../src/application/use-cases/create-presigned-upload.use-case";
import { CancelAccountErasureUseCase } from "../../src/application/use-cases/cancel-account-erasure.use-case";
import { DeactivateOwnAccountUseCase } from "../../src/application/use-cases/deactivate-own-account.use-case";
import { GetAccountErasureStatusUseCase } from "../../src/application/use-cases/get-account-erasure-status.use-case";
import { RequestAccountErasureUseCase } from "../../src/application/use-cases/request-account-erasure.use-case";
import { UpdateOwnProfileImageUseCase } from "../../src/application/use-cases/update-own-profile-image.use-case";
import { AppModule } from "../../src/app.module";
import {
  ACCOUNT_LIFECYCLE_REPOSITORY,
  type IAccountLifecycleRepository,
} from "../../src/domain/repositories/account-lifecycle.repository.interface";
import {
  USER_REPOSITORY,
  type IUserRepository,
} from "../../src/domain/repositories/user.repository.interface";
import { PrismaService } from "../../src/infrastructure/database/prisma/prisma.service";
import { PrismaUserRepository } from "../../src/infrastructure/repositories/prisma-user.repository";
import { HmacUploadTokenService } from "../../src/infrastructure/security/hmac-upload-token.service";
import { S3FileStorageService } from "../../src/infrastructure/storage/s3-file-storage.service";
import { SharpImageValidator } from "../../src/infrastructure/storage/sharp-image.validator";
import { AuthModule } from "../../src/modules/auth/auth.module";
import { StorageModule } from "../../src/modules/storage/storage.module";
import { UploadsModule } from "../../src/modules/uploads/uploads.module";
import { UsersModule } from "../../src/modules/users/users.module";
import { RedisAuthSessionStore } from "../../src/infrastructure/messaging/redis-auth-session.store";
import { RedisClientService } from "../../src/infrastructure/messaging/redis-client.service";
import { RedisErasureActionTokenStore } from "../../src/infrastructure/messaging/redis-erasure-action-token.store";
import { RedisOAuthStateStore } from "../../src/infrastructure/messaging/redis-oauth-state.store";
import { RedisPasswordResetStore } from "../../src/infrastructure/messaging/redis-password-reset.store";
import { RedisUploadTokenStore } from "../../src/infrastructure/messaging/redis-upload-token.store";
import { RedisVerificationStore } from "../../src/infrastructure/messaging/redis-verification.store";

describe("AuthModule Redis DI wiring", () => {
  it("provides one shared RedisClientService singleton across all four Redis stores", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) => (key === "NODE_ENV" ? "test" : undefined),
      })
      .compile();

    const sharedClientService = moduleRef.get(RedisClientService);
    const verificationStore = moduleRef.get<RedisVerificationStore>(
      VERIFICATION_STORE,
    );
    const authSessionStore =
      moduleRef.get<RedisAuthSessionStore>(AUTH_SESSION_STORE);
    const passwordResetStore =
      moduleRef.get<RedisPasswordResetStore>(PASSWORD_RESET_STORE);
    const oauthStateStore =
      moduleRef.get<RedisOAuthStateStore>(OAUTH_STATE_STORE);
    const uploadTokenStore =
      moduleRef.get<RedisUploadTokenStore>(UPLOAD_TOKEN_STORE);
    const erasureActionTokenStore =
      moduleRef.get<RedisErasureActionTokenStore>(ERASURE_ACTION_TOKEN_STORE);

    expect(verificationStore).toBeInstanceOf(RedisVerificationStore);
    expect(authSessionStore).toBeInstanceOf(RedisAuthSessionStore);
    expect(passwordResetStore).toBeInstanceOf(RedisPasswordResetStore);
    expect(oauthStateStore).toBeInstanceOf(RedisOAuthStateStore);
    expect(uploadTokenStore).toBeInstanceOf(RedisUploadTokenStore);
    expect(erasureActionTokenStore).toBeInstanceOf(
      RedisErasureActionTokenStore,
    );

    expect(
      Reflect.get(verificationStore, "redisClientService") as unknown,
    ).toBe(sharedClientService);
    expect(Reflect.get(authSessionStore, "redisClientService") as unknown).toBe(
      sharedClientService,
    );
    expect(
      Reflect.get(passwordResetStore, "redisClientService") as unknown,
    ).toBe(sharedClientService);
    expect(Reflect.get(oauthStateStore, "redisClientService") as unknown).toBe(
      sharedClientService,
    );
    expect(Reflect.get(uploadTokenStore, "redisClientService") as unknown).toBe(
      sharedClientService,
    );
    expect(
      Reflect.get(erasureActionTokenStore, "redisClientService") as unknown,
    ).toBe(sharedClientService);

    await moduleRef.close();
  });

  it("shares a single PrismaService and PrismaUserRepository instance across AuthModule and UsersModule", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) => (key === "NODE_ENV" ? "test" : undefined),
      })
      .compile();

    const authPrisma = moduleRef.select(AuthModule).get(PrismaService, {
      strict: false,
    });
    const usersPrisma = moduleRef.select(UsersModule).get(PrismaService, {
      strict: false,
    });
    const rootPrisma = moduleRef.get(PrismaService);

    expect(authPrisma).toBe(rootPrisma);
    expect(usersPrisma).toBe(rootPrisma);

    const authRepo = moduleRef
      .select(AuthModule)
      .get<IUserRepository>(USER_REPOSITORY, {
        strict: false,
      });
    const usersRepo = moduleRef
      .select(UsersModule)
      .get<IUserRepository>(USER_REPOSITORY, {
        strict: false,
      });

    expect(authRepo).toBeInstanceOf(PrismaUserRepository);
    expect(usersRepo).toBe(authRepo);

    const uploadsStorage = moduleRef
      .select(UploadsModule)
      .get<S3FileStorageService>(FILE_STORAGE_SERVICE, { strict: false });
    const usersStorage = moduleRef
      .select(UsersModule)
      .get<S3FileStorageService>(FILE_STORAGE_SERVICE, { strict: false });
    const storageRoot = moduleRef
      .select(StorageModule)
      .get(S3FileStorageService);

    expect(uploadsStorage).toBe(storageRoot);
    expect(usersStorage).toBe(storageRoot);
    expect(
      moduleRef.select(UsersModule).get(IMAGE_VALIDATOR, { strict: false }),
    ).toBeInstanceOf(SharpImageValidator);
    expect(
      moduleRef
        .select(UploadsModule)
        .get(UPLOAD_TOKEN_SERVICE, { strict: false }),
    ).toBeInstanceOf(HmacUploadTokenService);
    expect(moduleRef.get(CreatePresignedUploadUseCase, { strict: false })).toBeDefined();
    expect(moduleRef.get(UpdateOwnProfileImageUseCase, { strict: false })).toBeDefined();
    expect(moduleRef.get(DeactivateOwnAccountUseCase, { strict: false })).toBeDefined();
    expect(moduleRef.get(RequestAccountErasureUseCase, { strict: false })).toBeDefined();
    expect(moduleRef.get(GetAccountErasureStatusUseCase, { strict: false })).toBeDefined();
    expect(moduleRef.get(CancelAccountErasureUseCase, { strict: false })).toBeDefined();
    const lifecycleRepo = moduleRef
      .select(UsersModule)
      .get<IAccountLifecycleRepository>(ACCOUNT_LIFECYCLE_REPOSITORY, {
        strict: false,
      });
    expect(lifecycleRepo).toBe(authRepo);

    await moduleRef.close();
  });
});
