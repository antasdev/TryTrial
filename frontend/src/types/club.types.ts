import type { ApiMeta, ClubMembershipRole } from './auth.types';
import type { KeralaDistrict } from './player.types';

export type ManagerApplicationStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type ClubStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
export type ClubMembershipStatus = 'ACTIVE' | 'LEFT' | 'REMOVED';
export type ClubInvitationStatus =
  | 'PENDING'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'CANCELLED'
  | 'EXPIRED';
export type ClubJoinRequestStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED';
export type ClubManagerTransferStatus =
  | 'PENDING'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'EXPIRED';

export type ClubSortField = 'createdAt' | 'name';
export type ClubSortOrder = 'asc' | 'desc';

export type ClubUploadPurpose =
  | 'MANAGER_PROOF_DOCUMENT'
  | 'CLUB_LOGO'
  | 'CLUB_COVER_IMAGE';

export const PROOF_DOCUMENT_ALLOWED_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
] as const;

export const CLUB_IMAGE_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const PROOF_DOCUMENT_MAX_SIZE_BYTES = 10 * 1024 * 1024;
export const CLUB_IMAGE_MAX_SIZE_BYTES = 5 * 1024 * 1024;

export interface PresignClubUploadRequest {
  purpose: ClubUploadPurpose;
  contentType: string;
  fileSize: number;
  clubId?: string;
}

export interface StagedUploadReference {
  objectKey: string;
  uploadToken: string;
}

export interface ClubPaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface ClubPaginatedApiSuccessEnvelope<T> {
  success: true;
  data: T;
  pagination: ClubPaginationMeta;
  meta: ApiMeta;
}

export interface ClubPublicRef {
  id: string;
  name: string;
  district: KeralaDistrict;
  logoUrl: string | null;
  status: ClubStatus;
}

export interface ClubUserPublicRef {
  userId: string;
  userName: string | null;
  displayName: string | null;
  profileImageUrl: string | null;
}

export interface ManagerApplication {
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
  applications: ManagerApplication[];
}

export interface SubmitManagerApplicationRequest {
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

export interface ManagerApplicationProofUrlResult {
  downloadUrl: string;
  expiresInSeconds: number;
}

export interface AdminManagerApplicationApplicantSummary {
  userId: string;
  userName: string | null;
  displayName: string | null;
  email: string;
  status: string;
}

export interface AdminManagerApplicationSummaryItem {
  id: string;
  status: ManagerApplicationStatus;
  proposedClubName: string;
  proposedLocation: string;
  proposedDistrict: KeralaDistrict;
  createdAt: string;
  reviewedAt: string | null;
  applicant: AdminManagerApplicationApplicantSummary;
}

export interface AdminManagerApplicationDetail {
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
  applicant: AdminManagerApplicationApplicantSummary & {
    profileImageUrl: string | null;
  };
}

export interface AdminListManagerApplicationsParams {
  status?: ManagerApplicationStatus;
  q?: string;
  page?: number;
  limit?: number;
  sortOrder?: 'asc' | 'desc';
}

export interface AdminManagerApplicationReviewResult {
  id: string;
  userId: string;
  status: ManagerApplicationStatus;
  reviewedBy: string;
  reviewedAt: string;
  rejectionReason: string | null;
  clubId: string | null;
}

export interface AdminListManagerApplicationsResult {
  items: AdminManagerApplicationSummaryItem[];
  pagination: ClubPaginationMeta;
}

export interface ClubSummary {
  id: string;
  name: string;
  description: string | null;
  logoUrl: string | null;
  coverImageUrl: string | null;
  location: string;
  district: KeralaDistrict;
  status: ClubStatus;
  activeMemberCount: number;
  createdAt: string;
}

export interface ClubDetail {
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
  manager: ClubUserPublicRef | null;
  createdAt: string;
  updatedAt: string;
}

export interface ClubMembership {
  id: string;
  clubId: string;
  userId: string;
  role: ClubMembershipRole;
  status: ClubMembershipStatus;
  joinedAt: string;
  leftAt?: string | null;
  removedBy?: string | null;
  removalReason?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateClubRequest {
  applicationId: string;
  name: string;
  description?: string | null;
  location: string;
  district: KeralaDistrict;
  contactEmail?: string | null;
  contactPhone?: string | null;
  logoKey?: string;
  logoUploadToken?: string;
  coverImageKey?: string;
  coverImageUploadToken?: string;
}

export interface CreateClubResult {
  club: ClubDetail;
  membership: ClubMembership;
}

export interface UpdateClubRequest {
  description?: string | null;
  location?: string;
  contactEmail?: string | null;
  contactPhone?: string | null;
  logoKey?: string | null;
  logoUploadToken?: string;
  coverImageKey?: string | null;
  coverImageUploadToken?: string;
}

export interface DeactivateClubResult {
  clubId: string;
  status: 'INACTIVE';
  managerMembershipStatus: 'LEFT';
  cancelledInvitationsCount: number;
  cancelledJoinRequestsCount: number;
  cancelledManagerTransfersCount: number;
  nameDistrictReserved: boolean;
}

export interface DiscoverClubsParams {
  q?: string;
  district?: KeralaDistrict;
  page?: number;
  limit?: number;
  sortBy?: ClubSortField;
  sortOrder?: ClubSortOrder;
}

export interface DiscoverClubsResult {
  items: ClubSummary[];
  pagination: ClubPaginationMeta;
}

export interface ClubInvitation {
  id: string;
  clubId: string;
  invitedUserId: string;
  invitedBy: string;
  status: ClubInvitationStatus;
  expiresAt: string;
  respondedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReceivedClubInvitation extends ClubInvitation {
  club: ClubPublicRef;
  inviter: ClubUserPublicRef;
}

export interface SentClubInvitation extends ClubInvitation {
  invitedUser: ClubUserPublicRef;
}

export interface AcceptClubInvitationResult {
  invitation: ClubInvitation;
  membership: ClubMembership;
}

export interface ClubJoinRequest {
  id: string;
  clubId: string;
  userId: string;
  status: ClubJoinRequestStatus;
  reviewedBy: string | null;
  createdAt: string;
  reviewedAt: string | null;
  eligibleToRequestAt: string | null;
}

export interface OwnClubJoinRequest extends ClubJoinRequest {
  club: ClubPublicRef;
}

export interface ClubJoinRequestQueueItem extends ClubJoinRequest {
  applicant: ClubUserPublicRef;
}

export interface ApproveClubJoinRequestResult {
  joinRequest: ClubJoinRequest;
  membership: ClubMembership;
}

export interface ClubMemberPosition {
  positionId: string;
  name: string;
  code: string;
  isPrimary: boolean;
}

export interface ClubActiveMember {
  membershipId: string;
  userId: string;
  role: ClubMembershipRole;
  joinedAt: string;
  userName: string | null;
  displayName: string | null;
  profileImageUrl: string | null;
  positions: ClubMemberPosition[];
}

export interface OwnActiveMembership {
  membership: ClubMembership;
  club: ClubPublicRef;
}

export interface OwnMembershipHistoryItem {
  membership: ClubMembership;
  club: ClubPublicRef;
}

export interface ClubMembershipHistoryItem {
  membership: ClubMembership;
  member: ClubUserPublicRef;
}

export interface ClubManagerTransfer {
  id: string;
  clubId: string;
  currentManagerId: string;
  newManagerId: string;
  status: ClubManagerTransferStatus;
  requestedAt: string;
  expiresAt: string;
  respondedAt: string | null;
  completedAt: string | null;
}

export interface ClubManagerTransferDetail extends ClubManagerTransfer {
  club: ClubPublicRef;
  currentManager: ClubUserPublicRef;
  newManager: ClubUserPublicRef;
}

export interface AcceptClubManagerTransferResult {
  transfer: ClubManagerTransfer;
  newManagerMembership: ClubMembership;
  previousManagerMembership: ClubMembership;
}
