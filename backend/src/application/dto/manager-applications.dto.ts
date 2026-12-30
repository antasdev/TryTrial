import type {
  ManagerApplicationAdminDetailApplicant,
  ManagerApplicationAdminListApplicant,
} from "../../domain/entities/manager-application.entity";
import type { KeralaDistrict } from "../../domain/enums/kerala-district.enum";
import type { ManagerApplicationStatus } from "../../domain/enums/manager-application-status.enum";
import type { UserRole } from "../../domain/enums/user-role.enum";
import type {
  AdminManagerApplicationPaginationMeta,
  ManagerApplicationSortOrder,
} from "../../domain/repositories/manager-application.repository.interface";

export interface SubmitManagerApplicationCommand {
  userId: string;
  reason?: string | null;
  proofDocumentKey: string;
  proofUploadToken: string;
  proposedClubName: string;
  proposedDescription?: string | null;
  proposedLocation: string;
  proposedDistrict: KeralaDistrict;
  proposedContactEmail?: string | null;
  proposedContactPhone?: string | null;
  proposedLogoKey?: string;
  proposedLogoUploadToken?: string;
  proposedCoverImageKey?: string;
  proposedCoverImageUploadToken?: string;
}

export interface ManagerApplicationView {
  id: string;
  userId: string;
  reason: string | null;
  hasProofDocument: boolean;
  proposedClubName: string;
  proposedDescription: string | null;
  proposedLocation: string;
  proposedDistrict: KeralaDistrict;
  proposedContactEmail: string | null;
  proposedContactPhone: string | null;
  proposedLogoUrl: string | null;
  proposedCoverImageUrl: string | null;
  status: ManagerApplicationStatus;
  reviewedAt: string | null;
  rejectionReason: string | null;
  eligibleToReapplyAt: string | null;
  clubId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OwnManagerApplicationsResult {
  currentStatus: ManagerApplicationStatus | null;
  eligibleToReapplyAt: string | null;
  applications: ManagerApplicationView[];
}

export interface GetManagerApplicationProofUrlCommand {
  applicationId: string;
  requesterUserId: string;
  requesterRole: UserRole;
}

export interface ManagerApplicationProofUrlResult {
  downloadUrl: string;
  expiresInSeconds: number;
}

export interface AdminListManagerApplicationsQuery {
  status?: ManagerApplicationStatus;
  q?: string;
  page: number;
  limit: number;
  sortOrder: ManagerApplicationSortOrder;
}

export interface AdminManagerApplicationSummaryItem {
  id: string;
  status: ManagerApplicationStatus;
  proposedClubName: string;
  proposedLocation: string;
  proposedDistrict: KeralaDistrict;
  createdAt: string;
  reviewedAt: string | null;
  applicant: ManagerApplicationAdminListApplicant;
}

export interface AdminListManagerApplicationsResult {
  items: AdminManagerApplicationSummaryItem[];
  pagination: AdminManagerApplicationPaginationMeta;
}

export interface AdminManagerApplicationDetailResult {
  id: string;
  status: ManagerApplicationStatus;
  reason: string | null;
  hasProofDocument: boolean;
  proposedClubName: string;
  proposedDescription: string | null;
  proposedLocation: string;
  proposedDistrict: KeralaDistrict;
  proposedContactEmail: string | null;
  proposedContactPhone: string | null;
  proposedLogoUrl: string | null;
  proposedCoverImageUrl: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  clubId: string | null;
  createdAt: string;
  updatedAt: string;
  applicant: ManagerApplicationAdminDetailApplicant;
}

export interface ApproveManagerApplicationCommand {
  applicationId: string;
  adminUserId: string;
}

export interface ApproveManagerApplicationResult {
  id: string;
  userId: string;
  status: ManagerApplicationStatus;
  reviewedBy: string;
  reviewedAt: string;
  rejectionReason: null;
  clubId: string | null;
}

export interface RejectManagerApplicationCommand {
  applicationId: string;
  adminUserId: string;
  rejectionReason: string;
}

export interface RejectManagerApplicationResult {
  id: string;
  userId: string;
  status: ManagerApplicationStatus;
  reviewedBy: string;
  reviewedAt: string;
  rejectionReason: string;
  eligibleToReapplyAt: string;
}
