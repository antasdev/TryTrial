import { randomUUID } from "node:crypto";
import type {
  ManagerApplicationAdminDetail,
  ManagerApplicationAdminSummary,
  ManagerApplicationEntity,
} from "../../src/domain/entities/manager-application.entity";
import { ManagerApplicationStatus } from "../../src/domain/enums/manager-application-status.enum";
import {
  AccessTokenUnauthorizedException,
  InvalidApplicationStateException,
  ResourceNotFoundException,
} from "../../src/domain/exceptions/domain.exception";
import { assertUserCanSubmitManagerApplication } from "../../src/domain/policies/manager-application.policy";
import type {
  AdminListManagerApplicationsFilter,
  AdminListManagerApplicationsPageResult,
  ApproveManagerApplicationInput,
  CreateManagerApplicationInput,
  IManagerApplicationRepository,
  RejectManagerApplicationInput,
} from "../../src/domain/repositories/manager-application.repository.interface";
import type { InMemoryUploadAuthorizationRepository } from "./in-memory-upload-authorization.repository";
import type { InMemoryUserRepository } from "./in-memory-user.repository";

export class InMemoryManagerApplicationRepository
  implements IManagerApplicationRepository
{
  private readonly applications = new Map<string, ManagerApplicationEntity>();
  private readonly activeManagerUserIds = new Set<string>();

  constructor(
    private readonly userRepository: InMemoryUserRepository,
    private readonly uploadAuthorizationRepository?: InMemoryUploadAuthorizationRepository,
  ) {}

  grantActiveManagerMembership(userId: string, clubId = randomUUID()): void {
    this.activeManagerUserIds.add(userId);
    this.uploadAuthorizationRepository?.grantClubManager(userId, clubId);
  }

  seedApplication(application: ManagerApplicationEntity): void {
    this.applications.set(application.id, { ...application });
  }

  linkClubToApplication(applicationId: string, clubId: string): void {
    const existing = this.applications.get(applicationId);
    if (existing) {
      this.applications.set(applicationId, {
        ...existing,
        clubId,
        updatedAt: new Date(),
      });
      this.uploadAuthorizationRepository?.revokeApprovedManagerApplicant(
        existing.userId,
      );
    }
  }

  getRawApplications(): ManagerApplicationEntity[] {
    return Array.from(this.applications.values()).map((app) => ({ ...app }));
  }

  async assertSubmissionEligible(userId: string): Promise<void> {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new AccessTokenUnauthorizedException();
    }

    const userApps = Array.from(this.applications.values()).filter(
      (app) => app.userId === userId,
    );
    const hasPending = userApps.some(
      (app) => app.status === ManagerApplicationStatus.PENDING,
    );
    const latestRejected = userApps
      .filter(
        (app) =>
          app.status === ManagerApplicationStatus.REJECTED &&
          app.reviewedAt !== null,
      )
      .sort(
        (a, b) =>
          (b.reviewedAt?.getTime() ?? 0) - (a.reviewedAt?.getTime() ?? 0) ||
          b.createdAt.getTime() - a.createdAt.getTime(),
      )[0];

    assertUserCanSubmitManagerApplication({
      accountStatus: user.status,
      erasureCompletedAt: user.erasureCompletedAt ?? null,
      hasActiveManagerMembership: this.activeManagerUserIds.has(userId),
      hasPendingApplication: hasPending,
      latestRejectedReviewedAt: latestRejected?.reviewedAt ?? null,
    });
  }

  async createApplicationAtomic(
    input: CreateManagerApplicationInput,
  ): Promise<ManagerApplicationEntity> {
    await this.assertSubmissionEligible(input.userId);

    const now = new Date();
    const created: ManagerApplicationEntity = {
      id: randomUUID(),
      userId: input.userId,
      reason: input.reason,
      proofDocumentUrl: input.proofDocumentUrl,
      proposedClubName: input.proposedClubName,
      proposedDescription: input.proposedDescription,
      proposedLocation: input.proposedLocation,
      proposedDistrict: input.proposedDistrict,
      proposedContactEmail: input.proposedContactEmail,
      proposedContactPhone: input.proposedContactPhone,
      proposedLogoUrl: input.proposedLogoUrl,
      proposedCoverImageUrl: input.proposedCoverImageUrl,
      status: ManagerApplicationStatus.PENDING,
      reviewedBy: null,
      reviewedAt: null,
      rejectionReason: null,
      clubId: null,
      createdAt: now,
      updatedAt: now,
    };

    this.applications.set(created.id, created);
    return { ...created };
  }

  listByUserId(userId: string): Promise<ManagerApplicationEntity[]> {
    return Promise.resolve(
      Array.from(this.applications.values())
        .filter((app) => app.userId === userId)
        .sort(
          (a, b) =>
            b.createdAt.getTime() - a.createdAt.getTime() ||
            b.id.localeCompare(a.id),
        )
        .map((app) => ({ ...app })),
    );
  }

  findById(applicationId: string): Promise<ManagerApplicationEntity | null> {
    const found = this.applications.get(applicationId);
    return Promise.resolve(found ? { ...found } : null);
  }

  listForAdmin(
    filter: AdminListManagerApplicationsFilter,
  ): Promise<AdminListManagerApplicationsPageResult> {
    const all = Array.from(this.applications.values());
    const filtered: ManagerApplicationAdminSummary[] = [];
    const search = filter.q?.toLowerCase();

    for (const app of all) {
      if (filter.status && app.status !== filter.status) {
        continue;
      }

      const applicant = this.userRepository.getById(app.userId);
      if (search) {
        const haystacks = [
          app.proposedClubName,
          app.proposedLocation,
          app.proposedDistrict,
          applicant?.email ?? "",
          applicant?.profile?.userName ?? "",
          applicant?.profile?.displayName ?? "",
        ].map((v) => v.toLowerCase());

        if (!haystacks.some((h) => h.includes(search))) {
          continue;
        }
      }

      filtered.push({
        id: app.id,
        status: app.status,
        proposedClubName: app.proposedClubName,
        proposedLocation: app.proposedLocation,
        proposedDistrict: app.proposedDistrict,
        createdAt: app.createdAt,
        reviewedAt: app.reviewedAt,
        applicant: {
          userId: app.userId,
          userName: applicant?.profile?.userName ?? null,
          displayName: applicant?.profile?.displayName ?? null,
        },
      });
    }

    filtered.sort((a, b) => {
      const diff = a.createdAt.getTime() - b.createdAt.getTime();
      const idCmp = a.id.localeCompare(b.id);
      return filter.sortOrder === "asc"
        ? diff || idCmp
        : -diff || -idCmp;
    });

    const totalItems = filtered.length;
    const totalPages =
      totalItems === 0 ? 0 : Math.ceil(totalItems / filter.limit);
    const start = (filter.page - 1) * filter.limit;

    return Promise.resolve({
      items: filtered.slice(start, start + filter.limit),
      pagination: {
        page: filter.page,
        limit: filter.limit,
        totalItems,
        totalPages,
        hasNextPage: filter.page < totalPages,
        hasPreviousPage: filter.page > 1 && totalPages > 0,
      },
    });
  }

  findAdminDetailById(
    applicationId: string,
  ): Promise<ManagerApplicationAdminDetail | null> {
    const app = this.applications.get(applicationId);
    if (!app) {
      return Promise.resolve(null);
    }

    const applicant = this.userRepository.getById(app.userId);
    if (!applicant) {
      return Promise.resolve(null);
    }

    return Promise.resolve({
      id: app.id,
      userId: app.userId,
      status: app.status,
      reason: app.reason,
      proofDocumentUrl: app.proofDocumentUrl,
      proposedClubName: app.proposedClubName,
      proposedDescription: app.proposedDescription,
      proposedLocation: app.proposedLocation,
      proposedDistrict: app.proposedDistrict,
      proposedContactEmail: app.proposedContactEmail,
      proposedContactPhone: app.proposedContactPhone,
      proposedLogoUrl: app.proposedLogoUrl,
      proposedCoverImageUrl: app.proposedCoverImageUrl,
      reviewedBy: app.reviewedBy,
      reviewedAt: app.reviewedAt,
      rejectionReason: app.rejectionReason,
      clubId: app.clubId,
      createdAt: app.createdAt,
      updatedAt: app.updatedAt,
      applicant: {
        userId: applicant.id,
        email: applicant.email,
        userName: applicant.profile?.userName ?? null,
        displayName: applicant.profile?.displayName ?? null,
        status: applicant.status,
      },
    });
  }

  approveApplication(
    input: ApproveManagerApplicationInput,
  ): Promise<ManagerApplicationEntity> {
    return Promise.resolve(
      this.#transitionPending(input.applicationId, {
        status: ManagerApplicationStatus.APPROVED,
        reviewedBy: input.adminUserId,
        rejectionReason: null,
      }),
    );
  }

  rejectApplication(
    input: RejectManagerApplicationInput,
  ): Promise<ManagerApplicationEntity> {
    return Promise.resolve(
      this.#transitionPending(input.applicationId, {
        status: ManagerApplicationStatus.REJECTED,
        reviewedBy: input.adminUserId,
        rejectionReason: input.rejectionReason,
      }),
    );
  }

  #transitionPending(
    applicationId: string,
    next: {
      status: ManagerApplicationStatus;
      reviewedBy: string;
      rejectionReason: string | null;
    },
  ): ManagerApplicationEntity {
    const existing = this.applications.get(applicationId);
    if (!existing) {
      throw new ResourceNotFoundException("Manager application was not found.");
    }
    if (existing.status !== ManagerApplicationStatus.PENDING) {
      throw new InvalidApplicationStateException();
    }

    const now = new Date();
    const updated: ManagerApplicationEntity = {
      ...existing,
      status: next.status,
      reviewedBy: next.reviewedBy,
      reviewedAt: now,
      rejectionReason: next.rejectionReason,
      updatedAt: now,
    };

    this.applications.set(applicationId, updated);
    if (next.status === ManagerApplicationStatus.APPROVED) {
      this.uploadAuthorizationRepository?.grantApprovedManagerApplicant(
        updated.userId,
      );
    }

    return { ...updated };
  }
}
