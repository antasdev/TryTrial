import { Injectable } from "@nestjs/common";
import {
  AccountStatus,
  ClubMembershipRole,
  ClubMembershipStatus,
  ClubStatus,
  ManagerApplicationStatus,
} from "../../../generated/prisma/client";
import type { IUploadAuthorizationRepository } from "../../domain/repositories/upload-authorization.repository.interface";
import { PrismaService } from "../database/prisma/prisma.service";

@Injectable()
export class PrismaUploadAuthorizationRepository
  implements IUploadAuthorizationRepository
{
  constructor(private readonly prisma: PrismaService) {}

  async isUserEligibleForManagerApplication(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        status: true,
        erasureCompletedAt: true,
      },
    });

    if (
      !user ||
      user.status !== AccountStatus.ACTIVE ||
      user.erasureCompletedAt !== null
    ) {
      return false;
    }

    const [activeManagerMembership, pendingApplication] = await Promise.all([
      this.prisma.clubMembership.findFirst({
        where: {
          userId,
          role: ClubMembershipRole.MANAGER,
          status: ClubMembershipStatus.ACTIVE,
        },
        select: { id: true },
      }),
      this.prisma.managerApplication.findFirst({
        where: {
          userId,
          status: ManagerApplicationStatus.PENDING,
        },
        select: { id: true },
      }),
    ]);

    return !activeManagerMembership && !pendingApplication;
  }

  async canUserUploadClubMedia(
    userId: string,
    clubId?: string,
  ): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        status: true,
        erasureCompletedAt: true,
      },
    });

    if (
      !user ||
      user.status !== AccountStatus.ACTIVE ||
      user.erasureCompletedAt !== null
    ) {
      return false;
    }

    if (clubId) {
      const membership = await this.prisma.clubMembership.findFirst({
        where: {
          clubId,
          userId,
          role: ClubMembershipRole.MANAGER,
          status: ClubMembershipStatus.ACTIVE,
          club: {
            status: ClubStatus.ACTIVE,
          },
        },
        select: { id: true },
      });

      return Boolean(membership);
    }

    const [approvedApplication, activeManagerMembership] = await Promise.all([
      this.prisma.managerApplication.findFirst({
        where: {
          userId,
          status: ManagerApplicationStatus.APPROVED,
          clubId: null,
        },
        select: { id: true },
      }),
      this.prisma.clubMembership.findFirst({
        where: {
          userId,
          role: ClubMembershipRole.MANAGER,
          status: ClubMembershipStatus.ACTIVE,
        },
        select: { id: true },
      }),
    ]);

    return Boolean(approvedApplication) && !activeManagerMembership;
  }
}
