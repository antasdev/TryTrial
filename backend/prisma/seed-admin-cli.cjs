"use strict";

const path = require("node:path");

const backendDir = path.resolve(__dirname, "..");
process.chdir(backendDir);

require(path.resolve(backendDir, "test/scripts/prisma-tsnode-hook.cjs"));
require("ts-node").register({
  project: path.resolve(backendDir, "tsconfig.json"),
  compilerOptions: {
    module: "commonjs",
    moduleResolution: "node",
  },
});

const { runAdminSeedCli } = require(
  path.resolve(backendDir, "src/infrastructure/database/prisma/seed-admin.ts"),
);

async function main() {
  if (process.argv.includes("--check")) {
    if (typeof runAdminSeedCli !== "function") {
      throw new Error("runAdminSeedCli export was not resolved.");
    }
    console.info("[ADMIN SEED CHECK] CLI runtime and TypeScript modules loaded successfully.");
    return;
  }

  await runAdminSeedCli();
}

main().catch((error) => {
  const message =
    error instanceof Error ? error.message : "Failed to seed initial admin.";
  console.error(`[ADMIN SEED ERROR] ${message}`);
  process.exit(1);
});
