import { Module } from "@nestjs/common";
import {
  APP_LOGGER,
  type IAppLogger,
} from "../../application/interfaces/app-logger.interface";
import {
  DOCUMENT_VALIDATOR,
  type IDocumentValidator,
} from "../../application/interfaces/document-validator.interface";
import {
  FILE_STORAGE_SERVICE,
  type IFileStorageService,
} from "../../application/interfaces/file-storage-service.interface";
import {
  IMAGE_VALIDATOR,
  type IImageValidator,
} from "../../application/interfaces/image-validator.interface";
import {
  UPLOAD_TOKEN_SERVICE,
  type IUploadTokenService,
} from "../../application/interfaces/upload-token-service.interface";
import {
  UPLOAD_TOKEN_STORE,
  type IUploadTokenStore,
} from "../../application/interfaces/upload-token-store.interface";
import { ClubMediaStorageService } from "../../application/uploads/club-media-storage.service";
import { PinoAppLogger } from "../../infrastructure/logging/pino-app.logger";
import { RedisUploadTokenStore } from "../../infrastructure/messaging/redis-upload-token.store";
import { HmacUploadTokenService } from "../../infrastructure/security/hmac-upload-token.service";
import { FileDocumentValidator } from "../../infrastructure/storage/file-document.validator";
import { S3FileStorageService } from "../../infrastructure/storage/s3-file-storage.service";
import { SharpImageValidator } from "../../infrastructure/storage/sharp-image.validator";
import { RedisModule } from "../redis/redis.module";

@Module({
  imports: [RedisModule],
  providers: [
    {
      provide: APP_LOGGER,
      useClass: PinoAppLogger,
    },
    S3FileStorageService,
    {
      provide: FILE_STORAGE_SERVICE,
      useExisting: S3FileStorageService,
    },
    SharpImageValidator,
    {
      provide: IMAGE_VALIDATOR,
      useExisting: SharpImageValidator,
    },
    FileDocumentValidator,
    {
      provide: DOCUMENT_VALIDATOR,
      useExisting: FileDocumentValidator,
    },
    HmacUploadTokenService,
    {
      provide: UPLOAD_TOKEN_SERVICE,
      useExisting: HmacUploadTokenService,
    },
    RedisUploadTokenStore,
    {
      provide: UPLOAD_TOKEN_STORE,
      useExisting: RedisUploadTokenStore,
    },
    {
      provide: ClubMediaStorageService,
      useFactory: (
        fileStorageService: IFileStorageService,
        imageValidator: IImageValidator,
        documentValidator: IDocumentValidator,
        uploadTokenService: IUploadTokenService,
        uploadTokenStore: IUploadTokenStore,
        logger: IAppLogger,
      ) =>
        new ClubMediaStorageService(
          fileStorageService,
          imageValidator,
          documentValidator,
          uploadTokenService,
          uploadTokenStore,
          logger,
        ),
      inject: [
        FILE_STORAGE_SERVICE,
        IMAGE_VALIDATOR,
        DOCUMENT_VALIDATOR,
        UPLOAD_TOKEN_SERVICE,
        UPLOAD_TOKEN_STORE,
        APP_LOGGER,
      ],
    },
  ],
  exports: [
    FILE_STORAGE_SERVICE,
    S3FileStorageService,
    IMAGE_VALIDATOR,
    SharpImageValidator,
    DOCUMENT_VALIDATOR,
    FileDocumentValidator,
    UPLOAD_TOKEN_SERVICE,
    HmacUploadTokenService,
    UPLOAD_TOKEN_STORE,
    RedisUploadTokenStore,
    ClubMediaStorageService,
  ],
})
export class StorageModule {}
