-- CreateEnum
CREATE TYPE "AuthProvider" AS ENUM ('GOOGLE');

-- CreateTable
CREATE TABLE "external_auth_identities" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" "AuthProvider" NOT NULL,
    "provider_user_id" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "external_auth_identities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "external_auth_identities_user_id_idx" ON "external_auth_identities"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "external_auth_identities_provider_provider_user_id_key" ON "external_auth_identities"("provider", "provider_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "external_auth_identities_user_id_provider_key" ON "external_auth_identities"("user_id", "provider");

-- AddForeignKey
ALTER TABLE "external_auth_identities" ADD CONSTRAINT "external_auth_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
