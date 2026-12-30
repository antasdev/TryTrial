import { Module } from "@nestjs/common";
import {
  APP_LOGGER,
  type IAppLogger,
} from "../../application/interfaces/app-logger.interface";
import {
  FILE_STORAGE_SERVICE,
  type IFileStorageService,
} from "../../application/interfaces/file-storage-service.interface";
import { ClubMediaStorageService } from "../../application/uploads/club-media-storage.service";
import { GetManagerApplicationProofUrlUseCase } from "../../application/use-cases/get-manager-application-proof-url.use-case";
import { GetOwnManagerApplicationsUseCase } from "../../application/use-cases/get-own-manager-applications.use-case";
import { SubmitManagerApplicationUseCase } from "../../application/use-cases/submit-manager-application.use-case";
import {
  MANAGER_APPLICATION_REPOSITORY,
  type IManagerApplicationRepository,
} from "../../domain/repositories/manager-application.repository.interface";
import { PinoAppLogger } from "../../infrastructure/logging/pino-app.logger";
import { ManagerApplicationsController } from "../../presentation/http/controllers/manager-applications.controller";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { StorageModule } from "../storage/storage.module";

@Module({
  imports: [DatabaseModule, AuthModule, StorageModule],
  controllers: [ManagerApplicationsController],
  providers: [
    {
      provide: APP_LOGGER,
      useClass: PinoAppLogger,
    },
    {
      provide: SubmitManagerApplicationUseCase,
      useFactory: (
        managerApplicationRepository: IManagerApplicationRepository,
        clubMediaStorageService: ClubMediaStorageService,
        fileStorageService: IFileStorageService,
        logger: IAppLogger,
      ) =>
        new SubmitManagerApplicationUseCase(
          managerApplicationRepository,
          clubMediaStorageService,
          fileStorageService,
          logger,
        ),
      inject: [
        MANAGER_APPLICATION_REPOSITORY,
        ClubMediaStorageService,
        FILE_STORAGE_SERVICE,
        APP_LOGGER,
      ],
    },
    {
      provide: GetOwnManagerApplicationsUseCase,
      useFactory: (
        managerApplicationRepository: IManagerApplicationRepository,
        fileStorageService: IFileStorageService,
      ) =>
        new GetOwnManagerApplicationsUseCase(
          managerApplicationRepository,
          fileStorageService,
        ),
      inject: [MANAGER_APPLICATION_REPOSITORY, FILE_STORAGE_SERVICE],
    },
    {
      provide: GetManagerApplicationProofUrlUseCase,
      useFactory: (
        managerApplicationRepository: IManagerApplicationRepository,
        fileStorageService: IFileStorageService,
        clubMediaStorageService: ClubMediaStorageService,
        logger: IAppLogger,
      ) =>
        new GetManagerApplicationProofUrlUseCase(
          managerApplicationRepository,
          fileStorageService,
          clubMediaStorageService,
          logger,
        ),
      inject: [
        MANAGER_APPLICATION_REPOSITORY,
        FILE_STORAGE_SERVICE,
        ClubMediaStorageService,
        APP_LOGGER,
      ],
    },
  ],
  exports: [
    SubmitManagerApplicationUseCase,
    GetOwnManagerApplicationsUseCase,
    GetManagerApplicationProofUrlUseCase,
  ],
})
export class ManagerApplicationsModule {}
