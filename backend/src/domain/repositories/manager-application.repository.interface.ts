import type {
  ManagerApplicationAdminDetail,
  ManagerApplicationAdminSummary,
  ManagerApplicationEntity,
} from "../entities/manager-application.entity";
import type { KeralaDistrict } from "../enums/kerala-district.enum";
import type { ManagerApplicationStatus } from "../enums/manager-application-status.enum";

export const MANAGER_APPLICATION_REPOSITORY = Symbol(
  "MANAGER_APPLICATION_REPOSITORY",
);

export interface CreateManagerApplicationInput {
  userId: string;
  reason: string | null;
  proofDocumentUrl: string;
  proposedClubName: string;
  proposedDescription: string | null;
  proposedLocation: string;
  proposedDistrict: KeralaDistrict;
  proposedContactEmail: string | null;
  proposedContactPhone: string | null;
  proposedLogoUrl: string | null;
  proposedCoverImageUrl: string | null;
}

export type ManagerApplicationSortOrder = "asc" | "desc";

export interface AdminListManagerApplicationsFilter {
  status?: ManagerApplicationStatus;
  q?: string;
  page: number;
  limit: number;
  sortOrder: ManagerApplicationSortOrder;
}

export interface AdminManagerApplicationPaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface AdminListManagerApplicationsPageResult {
  items: ManagerApplicationAdminSummary[];
  pagination: AdminManagerApplicationPaginationMeta;
}

export interface ApproveManagerApplicationInput {
  applicationId: string;
  adminUserId: string;
}

export interface RejectManagerApplicationInput {
  applicationId: string;
  adminUserId: string;
  rejectionReason: string;
}

export interface IManagerApplicationRepository {
  assertSubmissionEligible(userId: string): Promise<void>;
  createApplicationAtomic(
    input: CreateManagerApplicationInput,
  ): Promise<ManagerApplicationEntity>;
  listByUserId(userId: string): Promise<ManagerApplicationEntity[]>;
  findById(applicationId: string): Promise<ManagerApplicationEntity | null>;
  listForAdmin(
    filter: AdminListManagerApplicationsFilter,
  ): Promise<AdminListManagerApplicationsPageResult>;
  findAdminDetailById(
    applicationId: string,
  ): Promise<ManagerApplicationAdminDetail | null>;
  approveApplication(
    input: ApproveManagerApplicationInput,
  ): Promise<ManagerApplicationEntity>;
  rejectApplication(
    input: RejectManagerApplicationInput,
  ): Promise<ManagerApplicationEntity>;
}
