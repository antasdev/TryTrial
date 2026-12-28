import { Module } from "@nestjs/common";
import { APP_LOGGER } from "../../application/interfaces/app-logger.interface";
import { FILE_STORAGE_SERVICE } from "../../application/interfaces/file-storage-service.interface";
import { IMAGE_VALIDATOR } from "../../application/interfaces/image-validator.interface";
import { UPLOAD_TOKEN_SERVICE } from "../../application/interfaces/upload-token-service.interface";
import { UPLOAD_TOKEN_STORE } from "../../application/interfaces/upload-token-store.interface";
import { PinoAppLogger } from "../../infrastructure/logging/pino-app.logger";
import { RedisUploadTokenStore } from "../../infrastructure/messaging/redis-upload-token.store";
import { HmacUploadTokenService } from "../../infrastructure/security/hmac-upload-token.service";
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
  ],
  exports: [
    FILE_STORAGE_SERVICE,
    S3FileStorageService,
    IMAGE_VALIDATOR,
    SharpImageValidator,
    UPLOAD_TOKEN_SERVICE,
    HmacUploadTokenService,
    UPLOAD_TOKEN_STORE,
    RedisUploadTokenStore,
  ],
})
export class StorageModule {}
