import { Module } from "@nestjs/common";
import {
  APP_LOGGER,
  type IAppLogger,
} from "../../application/interfaces/app-logger.interface";
import {
  AUTH_SESSION_STORE,
  type IAuthSessionStore,
} from "../../application/interfaces/auth-session-store.interface";
import {
  ERASURE_ACTION_TOKEN_STORE,
  type IErasureActionTokenStore,
} from "../../application/interfaces/erasure-action-token-store.interface";
import {
  FILE_STORAGE_SERVICE,
  type IFileStorageService,
} from "../../application/interfaces/file-storage-service.interface";
import {
  IMAGE_VALIDATOR,
  type IImageValidator,
} from "../../application/interfaces/image-validator.interface";
import {
  OTP_SERVICE,
  type IOtpService,
} from "../../application/interfaces/otp-service.interface";
import {
  TOKEN_SERVICE,
  type ITokenService,
} from "../../application/interfaces/token-service.interface";
import {
  UPLOAD_TOKEN_SERVICE,
  type IUploadTokenService,
} from "../../application/interfaces/upload-token-service.interface";
import {
  UPLOAD_TOKEN_STORE,
  type IUploadTokenStore,
} from "../../application/interfaces/upload-token-store.interface";
import { CancelAccountErasureUseCase } from "../../application/use-cases/cancel-account-erasure.use-case";
import { DeactivateOwnAccountUseCase } from "../../application/use-cases/deactivate-own-account.use-case";
import { GetAccountErasureStatusUseCase } from "../../application/use-cases/get-account-erasure-status.use-case";
import { GetOwnUserProfileUseCase } from "../../application/use-cases/get-own-user-profile.use-case";
import { RequestAccountErasureUseCase } from "../../application/use-cases/request-account-erasure.use-case";
import { UpdateOwnProfileImageUseCase } from "../../application/use-cases/update-own-profile-image.use-case";
import { UpdateOwnUserProfileUseCase } from "../../application/use-cases/update-own-user-profile.use-case";
import {
  ACCOUNT_LIFECYCLE_REPOSITORY,
  type IAccountLifecycleRepository,
} from "../../domain/repositories/account-lifecycle.repository.interface";
import {
  USER_REPOSITORY,
  type IUserRepository,
} from "../../domain/repositories/user.repository.interface";
import { PinoAppLogger } from "../../infrastructure/logging/pino-app.logger";
import { UsersController } from "../../presentation/http/controllers/users.controller";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { StorageModule } from "../storage/storage.module";

@Module({
  imports: [DatabaseModule, AuthModule, StorageModule],
  controllers: [UsersController],
  providers: [
    {
      provide: APP_LOGGER,
      useClass: PinoAppLogger,
    },
    {
      provide: GetOwnUserProfileUseCase,
      useFactory: (userRepository: IUserRepository, logger: IAppLogger) =>
        new GetOwnUserProfileUseCase(userRepository, logger),
      inject: [USER_REPOSITORY, APP_LOGGER],
    },
    {
      provide: UpdateOwnUserProfileUseCase,
      useFactory: (userRepository: IUserRepository, logger: IAppLogger) =>
        new UpdateOwnUserProfileUseCase(userRepository, logger),
      inject: [USER_REPOSITORY, APP_LOGGER],
    },
    {
      provide: DeactivateOwnAccountUseCase,
      useFactory: (
        accountLifecycleRepository: IAccountLifecycleRepository,
        authSessionStore: IAuthSessionStore,
        tokenService: ITokenService,
        logger: IAppLogger,
      ) =>
        new DeactivateOwnAccountUseCase(
          accountLifecycleRepository,
          authSessionStore,
          tokenService,
          logger,
        ),
      inject: [
        ACCOUNT_LIFECYCLE_REPOSITORY,
        AUTH_SESSION_STORE,
        TOKEN_SERVICE,
        APP_LOGGER,
      ],
    },
    {
      provide: RequestAccountErasureUseCase,
      useFactory: (
        accountLifecycleRepository: IAccountLifecycleRepository,
        authSessionStore: IAuthSessionStore,
        tokenService: ITokenService,
        otpService: IOtpService,
        erasureActionTokenStore: IErasureActionTokenStore,
        logger: IAppLogger,
      ) =>
        new RequestAccountErasureUseCase(
          accountLifecycleRepository,
          authSessionStore,
          tokenService,
          otpService,
          erasureActionTokenStore,
          logger,
        ),
      inject: [
        ACCOUNT_LIFECYCLE_REPOSITORY,
        AUTH_SESSION_STORE,
        TOKEN_SERVICE,
        OTP_SERVICE,
        ERASURE_ACTION_TOKEN_STORE,
        APP_LOGGER,
      ],
    },
    {
      provide: GetAccountErasureStatusUseCase,
      useFactory: (
        accountLifecycleRepository: IAccountLifecycleRepository,
        otpService: IOtpService,
        erasureActionTokenStore: IErasureActionTokenStore,
        logger: IAppLogger,
      ) =>
        new GetAccountErasureStatusUseCase(
          accountLifecycleRepository,
          otpService,
          erasureActionTokenStore,
          logger,
        ),
      inject: [
        ACCOUNT_LIFECYCLE_REPOSITORY,
        OTP_SERVICE,
        ERASURE_ACTION_TOKEN_STORE,
        APP_LOGGER,
      ],
    },
    {
      provide: CancelAccountErasureUseCase,
      useFactory: (
        accountLifecycleRepository: IAccountLifecycleRepository,
        otpService: IOtpService,
        erasureActionTokenStore: IErasureActionTokenStore,
        logger: IAppLogger,
      ) =>
        new CancelAccountErasureUseCase(
          accountLifecycleRepository,
          otpService,
          erasureActionTokenStore,
          logger,
        ),
      inject: [
        ACCOUNT_LIFECYCLE_REPOSITORY,
        OTP_SERVICE,
        ERASURE_ACTION_TOKEN_STORE,
        APP_LOGGER,
      ],
    },
    {
      provide: UpdateOwnProfileImageUseCase,
      useFactory: (
        userRepository: IUserRepository,
        fileStorageService: IFileStorageService,
        imageValidator: IImageValidator,
        uploadTokenService: IUploadTokenService,
        uploadTokenStore: IUploadTokenStore,
        logger: IAppLogger,
      ) =>
        new UpdateOwnProfileImageUseCase(
          userRepository,
          fileStorageService,
          imageValidator,
          uploadTokenService,
          uploadTokenStore,
          logger,
        ),
      inject: [
        USER_REPOSITORY,
        FILE_STORAGE_SERVICE,
        IMAGE_VALIDATOR,
        UPLOAD_TOKEN_SERVICE,
        UPLOAD_TOKEN_STORE,
        APP_LOGGER,
      ],
    },
  ],
  exports: [
    GetOwnUserProfileUseCase,
    UpdateOwnUserProfileUseCase,
    UpdateOwnProfileImageUseCase,
    DeactivateOwnAccountUseCase,
    RequestAccountErasureUseCase,
    GetAccountErasureStatusUseCase,
    CancelAccountErasureUseCase,
  ],
})
export class UsersModule {}
