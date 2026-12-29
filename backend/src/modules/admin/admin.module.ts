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
  PASSWORD_HASHER,
  type IPasswordHasher,
} from "../../application/interfaces/password-hasher.interface";
import {
  TOKEN_SERVICE,
  type ITokenService,
} from "../../application/interfaces/token-service.interface";
import { AdminListUsersUseCase } from "../../application/use-cases/admin-list-users.use-case";
import { AdminReactivateUserUseCase } from "../../application/use-cases/admin-reactivate-user.use-case";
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
import { PinoAppLogger } from "../../infrastructure/logging/pino-app.logger";
import { AdminUsersController } from "../../presentation/http/controllers/admin-users.controller";
import { RolesGuard } from "../../presentation/http/guards/roles.guard";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [AdminUsersController],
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
  ],
  exports: [
    RolesGuard,
    SeedAdminUseCase,
    AdminListUsersUseCase,
    AdminSuspendUserUseCase,
    AdminReactivateUserUseCase,
  ],
})
export class AdminModule {}
