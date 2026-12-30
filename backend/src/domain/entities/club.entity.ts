import type { ClubMembershipRole } from "../enums/club-membership-role.enum";
import type { ClubMembershipStatus } from "../enums/club-membership-status.enum";
import type { ClubStatus } from "../enums/club-status.enum";
import type { KeralaDistrict } from "../enums/kerala-district.enum";

export interface ClubEntity {
  id: string;
  name: string;
  description: string | null;
  logoUrl: string | null;
  coverImageUrl: string | null;
  location: string;
  district: KeralaDistrict;
  contactEmail: string | null;
  contactPhone: string | null;
  createdBy: string;
  status: ClubStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface ClubMembershipEntity {
  id: string;
  clubId: string;
  userId: string;
  role: ClubMembershipRole;
  status: ClubMembershipStatus;
  joinedAt: Date;
  leftAt: Date | null;
  removedBy: string | null;
  removalReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ClubSummaryRecord {
  id: string;
  name: string;
  description: string | null;
  logoUrl: string | null;
  coverImageUrl: string | null;
  location: string;
  district: KeralaDistrict;
  status: ClubStatus;
  activeMemberCount: number;
  createdAt: Date;
}

export interface ClubManagerSummaryRecord {
  userId: string;
  userName: string | null;
  displayName: string | null;
  profileImageUrl: string | null;
}

export interface ClubDetailRecord {
  id: string;
  name: string;
  description: string | null;
  logoUrl: string | null;
  coverImageUrl: string | null;
  location: string;
  district: KeralaDistrict;
  contactEmail: string | null;
  contactPhone: string | null;
  status: ClubStatus;
  activeMemberCount: number;
  manager: ClubManagerSummaryRecord | null;
  createdAt: Date;
  updatedAt: Date;
}
