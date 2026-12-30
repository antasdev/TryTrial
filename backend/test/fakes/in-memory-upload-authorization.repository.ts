import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import type { IUploadAuthorizationRepository } from "../../src/domain/repositories/upload-authorization.repository.interface";
import type { InMemoryUserRepository } from "./in-memory-user.repository";

export class InMemoryUploadAuthorizationRepository
  implements IUploadAuthorizationRepository
{
  private readonly approvedManagerApplicantIds = new Set<string>();
  private readonly pendingManagerApplicantIds = new Set<string>();
  private readonly activeManagerMemberships = new Map<string, Set<string>>();

  constructor(private readonly userRepository: InMemoryUserRepository) {}

  grantApprovedManagerApplicant(userId: string): void {
    this.approvedManagerApplicantIds.add(userId);
  }

  revokeApprovedManagerApplicant(userId: string): void {
    this.approvedManagerApplicantIds.delete(userId);
  }

  markPendingManagerApplication(userId: string): void {
    this.pendingManagerApplicantIds.add(userId);
  }

  grantClubManager(userId: string, clubId: string): void {
    const clubs = this.activeManagerMemberships.get(userId) ?? new Set<string>();
    clubs.add(clubId);
    this.activeManagerMemberships.set(userId, clubs);
  }

  revokeClubManager(userId: string, clubId: string): void {
    const clubs = this.activeManagerMemberships.get(userId);
    clubs?.delete(clubId);
  }

  async isUserEligibleForManagerApplication(userId: string): Promise<boolean> {
    const user = await this.userRepository.findById(userId);
    if (!user || user.status !== AccountStatus.ACTIVE) {
      return false;
    }

    const clubs = this.activeManagerMemberships.get(userId);
    if (clubs && clubs.size > 0) {
      return false;
    }

    return !this.pendingManagerApplicantIds.has(userId);
  }

  async canUserUploadClubMedia(
    userId: string,
    clubId?: string,
  ): Promise<boolean> {
    const user = await this.userRepository.findById(userId);
    if (!user || user.status !== AccountStatus.ACTIVE) {
      return false;
    }

    const managedClubs = this.activeManagerMemberships.get(userId);
    if (clubId) {
      return managedClubs?.has(clubId) ?? false;
    }

    return (
      this.approvedManagerApplicantIds.has(userId) &&
      (!managedClubs || managedClubs.size === 0)
    );
  }
}
