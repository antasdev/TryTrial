import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaClient } from "../../../../generated/prisma/client";

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor(private readonly configService: ConfigService) {
    const connectionString =
      configService.get<string>("DATABASE_URL") ??
      "postgresql://localhost:5432/trytrial";
    const adapter = new PrismaNeon({ connectionString });
    super({ adapter });
  }

  onModuleInit(): void {
    const nodeEnv = this.configService.get<string>("NODE_ENV");
    const databaseUrl = this.configService.get<string>("DATABASE_URL");

    if (nodeEnv !== "test" && !databaseUrl) {
      throw new Error("DATABASE_URL environment variable is required.");
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
