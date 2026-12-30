-- CreateEnum
CREATE TYPE "ManagerApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ClubStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "ClubMembershipRole" AS ENUM ('MANAGER', 'PLAYER');

-- CreateEnum
CREATE TYPE "ClubMembershipStatus" AS ENUM ('ACTIVE', 'LEFT', 'REMOVED');

-- CreateEnum
CREATE TYPE "ClubInvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ClubJoinRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ClubManagerTransferStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'EXPIRED');

-- CreateTable
CREATE TABLE "manager_applications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "reason" TEXT,
    "proof_document_url" TEXT NOT NULL,
    "proposed_club_name" VARCHAR(150) NOT NULL,
    "proposed_description" TEXT,
    "proposed_location" VARCHAR(150) NOT NULL,
    "proposed_district" VARCHAR(100) NOT NULL,
    "proposed_contact_email" VARCHAR(255),
    "proposed_contact_phone" VARCHAR(20),
    "proposed_logo_url" TEXT,
    "proposed_cover_image_url" TEXT,
    "status" "ManagerApplicationStatus" NOT NULL DEFAULT 'PENDING',
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMP(3),
    "rejection_reason" TEXT,
    "club_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "manager_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clubs" (
    "id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "logo_url" TEXT,
    "cover_image_url" TEXT,
    "location" VARCHAR(150) NOT NULL,
    "district" VARCHAR(100) NOT NULL,
    "contact_email" VARCHAR(255),
    "contact_phone" VARCHAR(20),
    "created_by" UUID NOT NULL,
    "status" "ClubStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clubs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "club_memberships" (
    "id" UUID NOT NULL,
    "club_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "ClubMembershipRole" NOT NULL,
    "status" "ClubMembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "left_at" TIMESTAMP(3),
    "removed_by" UUID,
    "removal_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "club_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "club_invitations" (
    "id" UUID NOT NULL,
    "club_id" UUID NOT NULL,
    "invited_user_id" UUID NOT NULL,
    "invited_by" UUID NOT NULL,
    "status" "ClubInvitationStatus" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "responded_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "club_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "club_join_requests" (
    "id" UUID NOT NULL,
    "club_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "ClubJoinRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewed_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMP(3),
    "eligible_to_request_at" TIMESTAMP(3),

    CONSTRAINT "club_join_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "club_manager_transfers" (
    "id" UUID NOT NULL,
    "club_id" UUID NOT NULL,
    "current_manager_id" UUID NOT NULL,
    "new_manager_id" UUID NOT NULL,
    "status" "ClubManagerTransferStatus" NOT NULL DEFAULT 'PENDING',
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "responded_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "club_manager_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "manager_applications_user_id_status_idx" ON "manager_applications"("user_id", "status");

-- CreateIndex
CREATE INDEX "manager_applications_status_created_at_idx" ON "manager_applications"("status", "created_at");

-- CreateIndex
CREATE INDEX "clubs_district_idx" ON "clubs"("district");

-- CreateIndex
CREATE INDEX "clubs_status_district_idx" ON "clubs"("status", "district");

-- CreateIndex
CREATE INDEX "clubs_created_by_idx" ON "clubs"("created_by");

-- CreateIndex
CREATE UNIQUE INDEX "clubs_name_district_key" ON "clubs"("name", "district");

-- CreateIndex
CREATE INDEX "club_memberships_user_id_status_idx" ON "club_memberships"("user_id", "status");

-- CreateIndex
CREATE INDEX "club_memberships_club_id_status_idx" ON "club_memberships"("club_id", "status");

-- CreateIndex
CREATE INDEX "club_invitations_invited_user_id_status_idx" ON "club_invitations"("invited_user_id", "status");

-- CreateIndex
CREATE INDEX "club_invitations_club_id_status_idx" ON "club_invitations"("club_id", "status");

-- CreateIndex
CREATE INDEX "club_join_requests_club_id_status_idx" ON "club_join_requests"("club_id", "status");

-- CreateIndex
CREATE INDEX "club_join_requests_user_id_status_idx" ON "club_join_requests"("user_id", "status");

-- CreateIndex
CREATE INDEX "club_manager_transfers_club_id_status_idx" ON "club_manager_transfers"("club_id", "status");

-- CreateIndex
CREATE INDEX "club_manager_transfers_new_manager_id_status_idx" ON "club_manager_transfers"("new_manager_id", "status");

-- AddForeignKey
ALTER TABLE "manager_applications" ADD CONSTRAINT "manager_applications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "manager_applications" ADD CONSTRAINT "manager_applications_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "manager_applications" ADD CONSTRAINT "manager_applications_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clubs" ADD CONSTRAINT "clubs_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_memberships" ADD CONSTRAINT "club_memberships_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_memberships" ADD CONSTRAINT "club_memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_memberships" ADD CONSTRAINT "club_memberships_removed_by_fkey" FOREIGN KEY ("removed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_invitations" ADD CONSTRAINT "club_invitations_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_invitations" ADD CONSTRAINT "club_invitations_invited_user_id_fkey" FOREIGN KEY ("invited_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_invitations" ADD CONSTRAINT "club_invitations_invited_by_fkey" FOREIGN KEY ("invited_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_join_requests" ADD CONSTRAINT "club_join_requests_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_join_requests" ADD CONSTRAINT "club_join_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_join_requests" ADD CONSTRAINT "club_join_requests_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_manager_transfers" ADD CONSTRAINT "club_manager_transfers_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_manager_transfers" ADD CONSTRAINT "club_manager_transfers_current_manager_id_fkey" FOREIGN KEY ("current_manager_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_manager_transfers" ADD CONSTRAINT "club_manager_transfers_new_manager_id_fkey" FOREIGN KEY ("new_manager_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CustomCheckConstraintsAndPartialIndexes
CREATE UNIQUE INDEX "club_memberships_one_active_per_user_idx" ON "club_memberships"("user_id") WHERE "status" = 'ACTIVE';

CREATE UNIQUE INDEX "club_memberships_one_active_manager_per_club_idx" ON "club_memberships"("club_id") WHERE "role" = 'MANAGER' AND "status" = 'ACTIVE';

CREATE UNIQUE INDEX "manager_applications_one_pending_per_user_idx" ON "manager_applications"("user_id") WHERE "status" = 'PENDING';

CREATE UNIQUE INDEX "manager_applications_one_club_per_application_idx" ON "manager_applications"("club_id") WHERE "club_id" IS NOT NULL;

CREATE UNIQUE INDEX "club_invitations_one_pending_per_club_user_idx" ON "club_invitations"("club_id", "invited_user_id") WHERE "status" = 'PENDING';

CREATE UNIQUE INDEX "club_join_requests_one_pending_per_club_user_idx" ON "club_join_requests"("club_id", "user_id") WHERE "status" = 'PENDING';

CREATE UNIQUE INDEX "club_manager_transfers_one_pending_per_club_idx" ON "club_manager_transfers"("club_id") WHERE "status" = 'PENDING';

ALTER TABLE "club_invitations" ADD CONSTRAINT "club_invitations_no_self_invite_chk" CHECK ("invited_user_id" <> "invited_by");

ALTER TABLE "club_invitations" ADD CONSTRAINT "club_invitations_expires_after_created_chk" CHECK ("expires_at" > "created_at");

ALTER TABLE "club_manager_transfers" ADD CONSTRAINT "club_manager_transfers_no_self_transfer_chk" CHECK ("current_manager_id" <> "new_manager_id");

ALTER TABLE "club_manager_transfers" ADD CONSTRAINT "club_manager_transfers_expires_after_requested_chk" CHECK ("expires_at" > "requested_at");
