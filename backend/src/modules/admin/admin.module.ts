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
  FILE_STORAGE_SERVICE,
  type IFileStorageService,
} from "../../application/interfaces/file-storage-service.interface";
import {
  PASSWORD_HASHER,
  type IPasswordHasher,
} from "../../application/interfaces/password-hasher.interface";
import {
  TOKEN_SERVICE,
  type ITokenService,
} from "../../application/interfaces/token-service.interface";
import { AdminApproveManagerApplicationUseCase } from "../../application/use-cases/admin-approve-manager-application.use-case";
import { AdminGetManagerApplicationDetailUseCase } from "../../application/use-cases/admin-get-manager-application-detail.use-case";
import { AdminListManagerApplicationsUseCase } from "../../application/use-cases/admin-list-manager-applications.use-case";
import { AdminListUsersUseCase } from "../../application/use-cases/admin-list-users.use-case";
import { AdminReactivateUserUseCase } from "../../application/use-cases/admin-reactivate-user.use-case";
import { AdminRejectManagerApplicationUseCase } from "../../application/use-cases/admin-reject-manager-application.use-case";
import { AdminSuspendUserUseCase } from "../../application/use-cases/admin-suspend-user.use-case";
import { SeedAdminUseCase } from "../../application/use-cases/seed-admin.use-case";
import {
  ADMIN_SEED_REPOSITORY,
  type IAdminSeedRepository,
} from "../../domain/repositories/admin-seed.repository.interface";
import {
  ADMIN_USER_REPOSITORY,
  type IAdminUserRepository,
} from "../../domain/repositories/admin-user.repository.interface";
import {
  MANAGER_APPLICATION_REPOSITORY,
  type IManagerApplicationRepository,
} from "../../domain/repositories/manager-application.repository.interface";
import { PinoAppLogger } from "../../infrastructure/logging/pino-app.logger";
import { AdminManagerApplicationsController } from "../../presentation/http/controllers/admin-manager-applications.controller";
import { AdminUsersController } from "../../presentation/http/controllers/admin-users.controller";
import { RolesGuard } from "../../presentation/http/guards/roles.guard";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { StorageModule } from "../storage/storage.module";

@Module({
  imports: [DatabaseModule, AuthModule, StorageModule],
  controllers: [AdminUsersController, AdminManagerApplicationsController],
  providers: [
    {
      provide: APP_LOGGER,
      useClass: PinoAppLogger,
    },
    RolesGuard,
    {
      provide: SeedAdminUseCase,
      useFactory: (
        adminSeedRepository: IAdminSeedRepository,
        passwordHasher: IPasswordHasher,
        logger: IAppLogger,
      ) => new SeedAdminUseCase(adminSeedRepository, passwordHasher, logger),
      inject: [ADMIN_SEED_REPOSITORY, PASSWORD_HASHER, APP_LOGGER],
    },
    {
      provide: AdminListUsersUseCase,
      useFactory: (
        adminUserRepository: IAdminUserRepository,
        logger: IAppLogger,
      ) => new AdminListUsersUseCase(adminUserRepository, logger),
      inject: [ADMIN_USER_REPOSITORY, APP_LOGGER],
    },
    {
      provide: AdminSuspendUserUseCase,
      useFactory: (
        adminUserRepository: IAdminUserRepository,
        authSessionStore: IAuthSessionStore,
        tokenService: ITokenService,
        logger: IAppLogger,
      ) =>
        new AdminSuspendUserUseCase(
          adminUserRepository,
          authSessionStore,
          tokenService,
          logger,
        ),
      inject: [
        ADMIN_USER_REPOSITORY,
        AUTH_SESSION_STORE,
        TOKEN_SERVICE,
        APP_LOGGER,
      ],
    },
    {
      provide: AdminReactivateUserUseCase,
      useFactory: (
        adminUserRepository: IAdminUserRepository,
        logger: IAppLogger,
      ) => new AdminReactivateUserUseCase(adminUserRepository, logger),
      inject: [ADMIN_USER_REPOSITORY, APP_LOGGER],
    },
    {
      provide: AdminListManagerApplicationsUseCase,
      useFactory: (
        managerApplicationRepository: IManagerApplicationRepository,
      ) =>
        new AdminListManagerApplicationsUseCase(managerApplicationRepository),
      inject: [MANAGER_APPLICATION_REPOSITORY],
    },
    {
      provide: AdminGetManagerApplicationDetailUseCase,
      useFactory: (
        managerApplicationRepository: IManagerApplicationRepository,
        fileStorageService: IFileStorageService,
      ) =>
        new AdminGetManagerApplicationDetailUseCase(
          managerApplicationRepository,
          fileStorageService,
        ),
      inject: [MANAGER_APPLICATION_REPOSITORY, FILE_STORAGE_SERVICE],
    },
    {
      provide: AdminApproveManagerApplicationUseCase,
      useFactory: (
        managerApplicationRepository: IManagerApplicationRepository,
        logger: IAppLogger,
      ) =>
        new AdminApproveManagerApplicationUseCase(
          managerApplicationRepository,
          logger,
        ),
      inject: [MANAGER_APPLICATION_REPOSITORY, APP_LOGGER],
    },
    {
      provide: AdminRejectManagerApplicationUseCase,
      useFactory: (
        managerApplicationRepository: IManagerApplicationRepository,
        logger: IAppLogger,
      ) =>
        new AdminRejectManagerApplicationUseCase(
          managerApplicationRepository,
          logger,
        ),
      inject: [MANAGER_APPLICATION_REPOSITORY, APP_LOGGER],
    },
  ],
  exports: [
    RolesGuard,
    SeedAdminUseCase,
    AdminListUsersUseCase,
    AdminSuspendUserUseCase,
    AdminReactivateUserUseCase,
    AdminListManagerApplicationsUseCase,
    AdminGetManagerApplicationDetailUseCase,
    AdminApproveManagerApplicationUseCase,
    AdminRejectManagerApplicationUseCase,
  ],
})
export class AdminModule {}
