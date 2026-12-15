import { config as loadEnv } from "dotenv";
import * as fs from "node:fs";
import * as path from "node:path";
import { defineConfig } from "prisma/config";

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

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env["DIRECT_URL"] ?? process.env["DATABASE_URL"],
  },
});
