import { ConfigService } from "@nestjs/config";
import { config as loadEnv } from "dotenv";
import * as fs from "node:fs";
import * as path from "node:path";
import { SeedAdminUseCase } from "../../../application/use-cases/seed-admin.use-case";
import { PinoAppLogger } from "../../logging/pino-app.logger";
import { PrismaAdminSeedRepository } from "../../repositories/prisma-admin-seed.repository";
import { Argon2PasswordHasher } from "../../security/argon2-password-hasher";
import { PrismaService } from "./prisma.service";

export function loadAdminSeedEnv(): void {
  const runtimeEnv = process.env["NODE_ENV"] ?? "development";
  const explicitEnvPath = process.env["DOTENV_CONFIG_PATH"];
  const targetEnvFile = explicitEnvPath
    ? path.resolve(process.cwd(), explicitEnvPath)
    : path.resolve(
        process.cwd(),
        runtimeEnv === "production" ? ".env" : `.env.${runtimeEnv}`,
      );

  if (fs.existsSync(targetEnvFile)) {
    loadEnv({ path: targetEnvFile });
  }
}

export async function runAdminSeedCli(): Promise<void> {
  loadAdminSeedEnv();

  const configService = new ConfigService(process.env);
  const prismaService = new PrismaService(configService);
  const adminSeedRepository = new PrismaAdminSeedRepository(prismaService);
  const passwordHasher = new Argon2PasswordHasher();
  const logger = new PinoAppLogger();
  const seedAdminUseCase = new SeedAdminUseCase(
    adminSeedRepository,
    passwordHasher,
    logger,
  );

  try {
    prismaService.onModuleInit();
    await prismaService.$connect();

    const result = await seedAdminUseCase.execute({
      email: process.env["SEED_ADMIN_EMAIL"],
      password: process.env["SEED_ADMIN_PASSWORD"],
    });

    console.info(
      `[ADMIN SEED] outcome=${result.outcome} userId=${result.userId} email=${result.email} role=${result.role} status=${result.status}`,
    );
  } finally {
    await prismaService.$disconnect();
  }
}

if (require.main === module) {
  runAdminSeedCli().catch((error: unknown) => {
    const message =
      error instanceof Error ? error.message : "Failed to seed initial admin.";
    console.error(`[ADMIN SEED ERROR] ${message}`);
    process.exit(1);
  });
}
