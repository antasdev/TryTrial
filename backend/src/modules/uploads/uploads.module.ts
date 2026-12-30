import { Module } from "@nestjs/common";
import {
  APP_LOGGER,
  type IAppLogger,
} from "../../application/interfaces/app-logger.interface";
import {
  FILE_STORAGE_SERVICE,
  type IFileStorageService,
} from "../../application/interfaces/file-storage-service.interface";
import {
  UPLOAD_TOKEN_SERVICE,
  type IUploadTokenService,
} from "../../application/interfaces/upload-token-service.interface";
import { CreatePresignedUploadUseCase } from "../../application/use-cases/create-presigned-upload.use-case";
import {
  UPLOAD_AUTHORIZATION_REPOSITORY,
  type IUploadAuthorizationRepository,
} from "../../domain/repositories/upload-authorization.repository.interface";
import {
  USER_REPOSITORY,
  type IUserRepository,
} from "../../domain/repositories/user.repository.interface";
import { PinoAppLogger } from "../../infrastructure/logging/pino-app.logger";
import { UploadsController } from "../../presentation/http/controllers/uploads.controller";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { StorageModule } from "../storage/storage.module";

@Module({
  imports: [DatabaseModule, AuthModule, StorageModule],
  controllers: [UploadsController],
  providers: [
    {
      provide: APP_LOGGER,
      useClass: PinoAppLogger,
    },
    {
      provide: CreatePresignedUploadUseCase,
      useFactory: (
        userRepository: IUserRepository,
        uploadAuthorizationRepository: IUploadAuthorizationRepository,
        fileStorageService: IFileStorageService,
        uploadTokenService: IUploadTokenService,
        logger: IAppLogger,
      ) =>
        new CreatePresignedUploadUseCase(
          userRepository,
          uploadAuthorizationRepository,
          fileStorageService,
          uploadTokenService,
          logger,
        ),
      inject: [
        USER_REPOSITORY,
        UPLOAD_AUTHORIZATION_REPOSITORY,
        FILE_STORAGE_SERVICE,
        UPLOAD_TOKEN_SERVICE,
        APP_LOGGER,
      ],
    },
  ],
  exports: [CreatePresignedUploadUseCase],
})
export class UploadsModule {}
