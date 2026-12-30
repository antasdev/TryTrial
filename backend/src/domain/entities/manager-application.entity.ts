import type { AccountStatus } from "../enums/account-status.enum";
import type { KeralaDistrict } from "../enums/kerala-district.enum";
import type { ManagerApplicationStatus } from "../enums/manager-application-status.enum";

export interface ManagerApplicationEntity {
  id: string;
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
  status: ManagerApplicationStatus;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  rejectionReason: string | null;
  clubId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ManagerApplicationAdminListApplicant {
  userId: string;
  userName: string | null;
  displayName: string | null;
}

export interface ManagerApplicationAdminSummary {
  id: string;
  status: ManagerApplicationStatus;
  proposedClubName: string;
  proposedLocation: string;
  proposedDistrict: KeralaDistrict;
  createdAt: Date;
  reviewedAt: Date | null;
  applicant: ManagerApplicationAdminListApplicant;
}

export interface ManagerApplicationAdminDetailApplicant {
  userId: string;
  email: string;
  userName: string | null;
  displayName: string | null;
  status: AccountStatus;
}

export interface ManagerApplicationAdminDetail {
  id: string;
  userId: string;
  status: ManagerApplicationStatus;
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
  reviewedBy: string | null;
  reviewedAt: Date | null;
  rejectionReason: string | null;
  clubId: string | null;
  createdAt: Date;
  updatedAt: Date;
  applicant: ManagerApplicationAdminDetailApplicant;
}
