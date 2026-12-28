import { Module } from "@nestjs/common";
import { ACCOUNT_LIFECYCLE_REPOSITORY } from "../../domain/repositories/account-lifecycle.repository.interface";
import { GOOGLE_AUTH_REPOSITORY } from "../../domain/repositories/google-auth.repository.interface";
import { USER_REPOSITORY } from "../../domain/repositories/user.repository.interface";
import { PrismaService } from "../../infrastructure/database/prisma/prisma.service";
import { PrismaUserRepository } from "../../infrastructure/repositories/prisma-user.repository";

@Module({
  providers: [
    PrismaService,
    PrismaUserRepository,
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
  ],
  exports: [
    PrismaService,
    PrismaUserRepository,
    USER_REPOSITORY,
    GOOGLE_AUTH_REPOSITORY,
    ACCOUNT_LIFECYCLE_REPOSITORY,
  ],
})
export class DatabaseModule {}
