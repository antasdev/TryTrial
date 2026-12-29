import { Module } from "@nestjs/common";
import { ACCOUNT_LIFECYCLE_REPOSITORY } from "../../domain/repositories/account-lifecycle.repository.interface";
import { ADMIN_SEED_REPOSITORY } from "../../domain/repositories/admin-seed.repository.interface";
import { ADMIN_USER_REPOSITORY } from "../../domain/repositories/admin-user.repository.interface";
import { GOOGLE_AUTH_REPOSITORY } from "../../domain/repositories/google-auth.repository.interface";
import { USER_REPOSITORY } from "../../domain/repositories/user.repository.interface";
import { PrismaService } from "../../infrastructure/database/prisma/prisma.service";
import { PrismaAdminSeedRepository } from "../../infrastructure/repositories/prisma-admin-seed.repository";
import { PrismaAdminUserRepository } from "../../infrastructure/repositories/prisma-admin-user.repository";
import { PrismaUserRepository } from "../../infrastructure/repositories/prisma-user.repository";

@Module({
  providers: [
    PrismaService,
    PrismaUserRepository,
    PrismaAdminSeedRepository,
    PrismaAdminUserRepository,
    {
      provide: USER_REPOSITORY,
      useExisting: PrismaUserRepository,
    },
    {
      provide: GOOGLE_AUTH_REPOSITORY,
      useExisting: PrismaUserRepository,
    },
    {
      provide: ACCOUNT_LIFECYCLE_REPOSITORY,
      useExisting: PrismaUserRepository,
    },
    {
      provide: ADMIN_SEED_REPOSITORY,
      useExisting: PrismaAdminSeedRepository,
    },
    {
      provide: ADMIN_USER_REPOSITORY,
      useExisting: PrismaAdminUserRepository,
    },
  ],
  exports: [
    PrismaService,
    PrismaUserRepository,
    PrismaAdminSeedRepository,
    PrismaAdminUserRepository,
    USER_REPOSITORY,
    GOOGLE_AUTH_REPOSITORY,
    ACCOUNT_LIFECYCLE_REPOSITORY,
    ADMIN_SEED_REPOSITORY,
    ADMIN_USER_REPOSITORY,
  ],
})
export class DatabaseModule {}
