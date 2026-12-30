import { randomUUID } from "node:crypto";
import type { ClubEntity, ClubMembershipEntity } from "../../src/domain/entities/club.entity";
import type {
  ClubActiveMemberRecord,
  ClubInvitationEntity,
  ClubJoinRequestEntity,
  ClubJoinRequestQueueRecord,
  ClubManagerTransferDetailRecord,
  ClubManagerTransferEntity,
  ClubMembershipHistoryRecord,
  ClubPublicRefRecord,
  ClubUserPublicRefRecord,
  OwnActiveMembershipRecord,
  OwnClubJoinRequestRecord,
  OwnMembershipHistoryRecord,
  ReceivedClubInvitationRecord,
  SentClubInvitationRecord,
} from "../../src/domain/entities/club-lifecycle.entity";
import { ClubInvitationStatus } from "../../src/domain/enums/club-invitation-status.enum";
import { ClubJoinRequestStatus } from "../../src/domain/enums/club-join-request-status.enum";
import { ClubManagerTransferStatus } from "../../src/domain/enums/club-manager-transfer-status.enum";
import { ClubMembershipRole } from "../../src/domain/enums/club-membership-role.enum";
import { ClubMembershipStatus } from "../../src/domain/enums/club-membership-status.enum";
import { ClubStatus } from "../../src/domain/enums/club-status.enum";
import {
  ForbiddenActionException,
  InvalidClubStateException,
  InvalidTransferStateException,
  InvitationExpiredException,
  ResourceNotFoundException,
  TransferExpiredException,
  UnauthorizedClubActionException,
} from "../../src/domain/exceptions/domain.exception";
import {
  assertCanAcceptClubInvitation,
  assertCanApproveJoinRequest,
  assertCanCancelClubInvitation,
  assertCanCancelJoinRequest,
  assertCanCompleteManagerTransfer,
  assertCanCreateClubInvitation,
  assertCanDeclineClubInvitation,
  assertCanInitiateManagerTransfer,
  assertCanLeaveClub,
  assertCanRejectJoinRequest,
  assertCanRemoveClubMember,
  assertCanSubmitJoinRequest,
  computeClubInvitationExpiresAt,
  computeJoinRequestEligibleAt,
  computeManagerTransferExpiresAt,
  isTimestampExpired,
} from "../../src/domain/policies/club-lifecycle.policy";
import type { ClubPaginationMeta } from "../../src/domain/repositories/club.repository.interface";
import type {
  AcceptClubInvitationResult,
  CreateClubInvitationInput,
  IClubInvitationRepository,
  ListReceivedInvitationsFilter,
  ListReceivedInvitationsPageResult,
  ListSentInvitationsFilter,
  ListSentInvitationsPageResult,
} from "../../src/domain/repositories/club-invitation.repository.interface";
import type {
  ApproveClubJoinRequestResult,
  IClubJoinRequestRepository,
  ListClubJoinRequestsFilter,
  ListClubJoinRequestsPageResult,
  ListOwnJoinRequestsFilter,
  ListOwnJoinRequestsPageResult,
} from "../../src/domain/repositories/club-join-request.repository.interface";
import type {
  AcceptClubManagerTransferResult,
  IClubManagerTransferRepository,
} from "../../src/domain/repositories/club-manager-transfer.repository.interface";
import type {
  IClubMembershipRepository,
  ListClubActiveMembersFilter,
  ListClubActiveMembersPageResult,
  ListClubMembershipHistoryFilter,
  ListClubMembershipHistoryPageResult,
  ListOwnMembershipHistoryFilter,
  ListOwnMembershipHistoryPageResult,
} from "../../src/domain/repositories/club-membership.repository.interface";
import type { InMemoryClubRepository } from "./in-memory-club.repository";
import type { InMemoryPlayerProfileRepository } from "./in-memory-player-profile.repository";
import type { InMemoryUserBlockRepository } from "./in-memory-user-block.repository";

export class InMemoryClubLifecycleStore {
  readonly invitations = new Map<string, ClubInvitationEntity>();
  readonly joinRequests = new Map<string, ClubJoinRequestEntity>();
  readonly transfers = new Map<string, ClubManagerTransferEntity>();

  constructor(
    readonly clubRepo: InMemoryClubRepository,
    readonly userBlockRepo: InMemoryUserBlockRepository,
    readonly playerProfileRepo?: InMemoryPlayerProfileRepository,
  ) {}

  getClubPublicRef(club: ClubEntity): ClubPublicRefRecord {
    return {
      id: club.id,
      name: club.name,
      district: club.district,
      logoUrl: club.logoUrl,
      status: club.status,
    };
  }

  getUserPublicRef(userId: string): ClubUserPublicRefRecord {
    const user = this.clubRepo.userRepository.getById(userId);
    return {
      userId,
      userName: user?.profile?.userName ?? null,
      displayName: user?.profile?.displayName ?? null,
      profileImageUrl: user?.profile?.profileImage ?? null,
    };
  }

  async hasMutualBlock(userAId: string, userBId: string): Promise<boolean> {
    const [aBlocksB, bBlocksA] = await Promise.all([
      this.userBlockRepo.isBlockedBy({
        blockerUserId: userAId,
        blockedUserId: userBId,
      }),
      this.userBlockRepo.isBlockedBy({
        blockerUserId: userBId,
        blockedUserId: userAId,
      }),
    ]);
    return aBlocksB || bBlocksA;
  }

  getActiveManagerMembership(clubId: string): ClubMembershipEntity | undefined {
    for (const m of this.clubRepo.memberships.values()) {
      if (
        m.clubId === clubId &&
        m.role === ClubMembershipRole.MANAGER &&
        m.status === ClubMembershipStatus.ACTIVE
      ) {
        return m;
      }
    }
    return undefined;
  }

  getUserActiveMembership(userId: string): ClubMembershipEntity | undefined {
    for (const m of this.clubRepo.memberships.values()) {
      if (m.userId === userId && m.status === ClubMembershipStatus.ACTIVE) {
        return m;
      }
    }
    return undefined;
  }

  expireInvitations(predicate: (inv: ClubInvitationEntity) => boolean, now: Date): void {
    for (const inv of this.invitations.values()) {
      if (
        inv.status === ClubInvitationStatus.PENDING &&
        isTimestampExpired(inv.expiresAt, now) &&
        predicate(inv)
      ) {
        this.invitations.set(inv.id, {
          ...inv,
          status: ClubInvitationStatus.EXPIRED,
          respondedAt: now,
          updatedAt: now,
        });
      }
    }
  }

  expireTransfers(predicate: (t: ClubManagerTransferEntity) => boolean, now: Date): void {
    for (const t of this.transfers.values()) {
      if (
        t.status === ClubManagerTransferStatus.PENDING &&
        isTimestampExpired(t.expiresAt, now) &&
        predicate(t)
      ) {
        this.transfers.set(t.id, {
          ...t,
          status: ClubManagerTransferStatus.EXPIRED,
          respondedAt: now,
        });
      }
    }
  }

  cancelConflictingRequestsAndInvites(
    userId: string,
    keep: { invitationId?: string; joinRequestId?: string },
    now: Date,
  ): void {
    for (const inv of this.invitations.values()) {
      if (
        inv.invitedUserId === userId &&
        inv.status === ClubInvitationStatus.PENDING &&
        inv.id !== keep.invitationId
      ) {
        this.invitations.set(inv.id, {
          ...inv,
          status: ClubInvitationStatus.CANCELLED,
          respondedAt: now,
          updatedAt: now,
        });
      }
    }
    for (const req of this.joinRequests.values()) {
      if (
        req.userId === userId &&
        req.status === ClubJoinRequestStatus.PENDING &&
        req.id !== keep.joinRequestId
      ) {
        this.joinRequests.set(req.id, {
          ...req,
          status: ClubJoinRequestStatus.CANCELLED,
          reviewedAt: now,
        });
      }
    }
  }

  paginate<T>(items: T[], page: number, limit: number): { items: T[]; pagination: ClubPaginationMeta } {
    const totalItems = items.length;
    const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / limit);
    const start = (page - 1) * limit;
    return {
      items: items.slice(start, start + limit),
      pagination: {
        page,
        limit,
        totalItems,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1 && totalPages > 0,
      },
    };
  }
}

export class InMemoryClubInvitationRepository
  implements IClubInvitationRepository
{
  constructor(readonly store: InMemoryClubLifecycleStore) {}

  resolveUserIdByUsername(username: string): Promise<string | null> {
    return Promise.resolve(
      this.store.clubRepo.userRepository.getUserIdByUserName(username),
    );
  }

  async createInvitation(
    input: CreateClubInvitationInput,
  ): Promise<ClubInvitationEntity> {
    const now = new Date();
    const club = this.store.clubRepo.clubs.get(input.clubId);
    if (!club) {
      throw new ResourceNotFoundException("Club was not found.");
    }

    this.store.expireInvitations(
      (i) => i.clubId === input.clubId && i.invitedUserId === input.invitedUserId,
      now,
    );

    const activeManager = this.store.getActiveManagerMembership(input.clubId);
    const targetUser = this.store.clubRepo.userRepository.getById(
      input.invitedUserId,
    );
    const targetActiveMembership = this.store.getUserActiveMembership(
      input.invitedUserId,
    );
    const mutualBlock = await this.store.hasMutualBlock(
      input.managerUserId,
      input.invitedUserId,
    );
    const hasPendingInvite = Array.from(this.store.invitations.values()).some(
      (i) =>
        i.clubId === input.clubId &&
        i.invitedUserId === input.invitedUserId &&
        i.status === ClubInvitationStatus.PENDING,
    );
    const hasPendingJoinRequest = Array.from(
      this.store.joinRequests.values(),
    ).some(
      (r) =>
        r.clubId === input.clubId &&
        r.userId === input.invitedUserId &&
        r.status === ClubJoinRequestStatus.PENDING,
    );

    assertCanCreateClubInvitation({
      managerUserId: input.managerUserId,
      invitedUserId: input.invitedUserId,
      clubStatus: club.status,
      callerIsActiveManager: activeManager?.userId === input.managerUserId,
      targetUser: targetUser
        ? {
            status: targetUser.status,
            erasureCompletedAt: targetUser.erasureCompletedAt ?? null,
          }
        : null,
      targetHasActiveMembership: Boolean(targetActiveMembership),
      hasMutualBlock: mutualBlock,
      hasPendingInvitation: hasPendingInvite,
      hasPendingJoinRequest: hasPendingJoinRequest,
    });

    const created: ClubInvitationEntity = {
      id: randomUUID(),
      clubId: input.clubId,
      invitedUserId: input.invitedUserId,
      invitedBy: input.managerUserId,
      status: ClubInvitationStatus.PENDING,
      expiresAt: computeClubInvitationExpiresAt(now),
      respondedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.store.invitations.set(created.id, created);
    return { ...created };
  }

  listReceivedInvitations(
    filter: ListReceivedInvitationsFilter,
  ): Promise<ListReceivedInvitationsPageResult> {
    const now = new Date();
    this.store.expireInvitations((i) => i.invitedUserId === filter.userId, now);

    const matched: ReceivedClubInvitationRecord[] = Array.from(
      this.store.invitations.values(),
    )
      .filter(
        (i) =>
          i.invitedUserId === filter.userId &&
          (!filter.status || i.status === filter.status),
      )
      .sort(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() ||
          b.id.localeCompare(a.id),
      )
      .map((inv) => ({
        invitation: { ...inv },
        club: this.store.getClubPublicRef(this.store.clubRepo.clubs.get(inv.clubId)!),
        inviter: this.store.getUserPublicRef(inv.invitedBy),
      }));

    return Promise.resolve(
      this.store.paginate(matched, filter.page, filter.limit),
    );
  }

  listSentInvitations(
    filter: ListSentInvitationsFilter,
  ): Promise<ListSentInvitationsPageResult> {
    const club = this.store.clubRepo.clubs.get(filter.clubId);
    if (!club) {
      return Promise.reject(new ResourceNotFoundException("Club was not found."));
    }
    const activeManager = this.store.getActiveManagerMembership(filter.clubId);
    if (activeManager?.userId !== filter.managerUserId) {
      return Promise.reject(new UnauthorizedClubActionException());
    }

    const now = new Date();
    this.store.expireInvitations((i) => i.clubId === filter.clubId, now);

    const matched: SentClubInvitationRecord[] = Array.from(
      this.store.invitations.values(),
    )
      .filter(
        (i) =>
          i.clubId === filter.clubId &&
          (!filter.status || i.status === filter.status),
      )
      .sort(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() ||
          b.id.localeCompare(a.id),
      )
      .map((inv) => ({
        invitation: { ...inv },
        invitedUser: this.store.getUserPublicRef(inv.invitedUserId),
      }));

    return Promise.resolve(
      this.store.paginate(matched, filter.page, filter.limit),
    );
  }

  async acceptInvitation(input: {
    invitationId: string;
    userId: string;
  }): Promise<AcceptClubInvitationResult> {
    const now = new Date();
    const invitation = this.store.invitations.get(input.invitationId);
    if (!invitation) {
      throw new ResourceNotFoundException("Club invitation was not found.");
    }
    if (invitation.invitedUserId !== input.userId) {
      throw new ForbiddenActionException(
        "You are not authorized to respond to this invitation.",
      );
    }
    if (
      invitation.status === ClubInvitationStatus.PENDING &&
      isTimestampExpired(invitation.expiresAt, now)
    ) {
      this.store.invitations.set(invitation.id, {
        ...invitation,
        status: ClubInvitationStatus.EXPIRED,
        respondedAt: now,
        updatedAt: now,
      });
      throw new InvitationExpiredException();
    }
    if (invitation.status === ClubInvitationStatus.EXPIRED) {
      throw new InvitationExpiredException();
    }

    const club = this.store.clubRepo.clubs.get(invitation.clubId);
    if (!club) {
      throw new ResourceNotFoundException("Club was not found.");
    }
    const activeManager = this.store.getActiveManagerMembership(
      invitation.clubId,
    );
    const caller = this.store.clubRepo.userRepository.getById(input.userId);
    const activeMembership = this.store.getUserActiveMembership(input.userId);
    const mutualBlock = activeManager
      ? await this.store.hasMutualBlock(input.userId, activeManager.userId)
      : false;

    assertCanAcceptClubInvitation({
      callerUserId: input.userId,
      invitationInvitedUserId: invitation.invitedUserId,
      invitationStatus: invitation.status,
      clubStatus: club.status,
      clubHasActiveManager: Boolean(activeManager),
      callerAccount: caller
        ? {
            status: caller.status,
            erasureCompletedAt: caller.erasureCompletedAt ?? null,
          }
        : null,
      callerHasActiveMembership: Boolean(activeMembership),
      hasMutualBlockWithManager: mutualBlock,
    });

    const updatedInvitation: ClubInvitationEntity = {
      ...invitation,
      status: ClubInvitationStatus.ACCEPTED,
      respondedAt: now,
      updatedAt: now,
    };
    this.store.invitations.set(invitation.id, updatedInvitation);

    const membership: ClubMembershipEntity = {
      id: randomUUID(),
      clubId: invitation.clubId,
      userId: input.userId,
      role: ClubMembershipRole.PLAYER,
      status: ClubMembershipStatus.ACTIVE,
      joinedAt: now,
      leftAt: null,
      removedBy: null,
      removalReason: null,
      createdAt: now,
      updatedAt: now,
    };
    this.store.clubRepo.memberships.set(membership.id, membership);
    this.store.cancelConflictingRequestsAndInvites(
      input.userId,
      { invitationId: invitation.id },
      now,
    );

    return {
      invitation: { ...updatedInvitation },
      membership: { ...membership },
    };
  }

  declineInvitation(input: {
    invitationId: string;
    userId: string;
  }): Promise<ClubInvitationEntity> {
    const now = new Date();
    const invitation = this.store.invitations.get(input.invitationId);
    if (!invitation) {
      return Promise.reject(
        new ResourceNotFoundException("Club invitation was not found."),
      );
    }
    if (invitation.invitedUserId !== input.userId) {
      return Promise.reject(
        new ForbiddenActionException(
          "You are not authorized to respond to this invitation.",
        ),
      );
    }
    if (
      invitation.status === ClubInvitationStatus.PENDING &&
      isTimestampExpired(invitation.expiresAt, now)
    ) {
      this.store.invitations.set(invitation.id, {
        ...invitation,
        status: ClubInvitationStatus.EXPIRED,
        respondedAt: now,
        updatedAt: now,
      });
      return Promise.reject(new InvitationExpiredException());
    }
    if (invitation.status === ClubInvitationStatus.EXPIRED) {
      return Promise.reject(new InvitationExpiredException());
    }

    try {
      assertCanDeclineClubInvitation({
        callerUserId: input.userId,
        invitationInvitedUserId: invitation.invitedUserId,
        invitationStatus: invitation.status,
      });
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error(String(error)),
      );
    }

    const declined: ClubInvitationEntity = {
      ...invitation,
      status: ClubInvitationStatus.DECLINED,
      respondedAt: now,
      updatedAt: now,
    };
    this.store.invitations.set(invitation.id, declined);
    return Promise.resolve({ ...declined });
  }

  cancelInvitation(input: {
    invitationId: string;
    managerUserId: string;
  }): Promise<ClubInvitationEntity> {
    const now = new Date();
    const invitation = this.store.invitations.get(input.invitationId);
    if (!invitation) {
      return Promise.reject(
        new ResourceNotFoundException("Club invitation was not found."),
      );
    }
    const club = this.store.clubRepo.clubs.get(invitation.clubId);
    if (!club) {
      return Promise.reject(new ResourceNotFoundException("Club was not found."));
    }
    const activeManager = this.store.getActiveManagerMembership(
      invitation.clubId,
    );

    if (activeManager?.userId !== input.managerUserId) {
      return Promise.reject(new UnauthorizedClubActionException());
    }
    if (club.status !== ClubStatus.ACTIVE) {
      return Promise.reject(new InvalidClubStateException());
    }

    if (invitation.status === ClubInvitationStatus.EXPIRED) {
      return Promise.reject(new InvitationExpiredException());
    }
    if (
      invitation.status === ClubInvitationStatus.PENDING &&
      isTimestampExpired(invitation.expiresAt, now)
    ) {
      this.store.invitations.set(invitation.id, {
        ...invitation,
        status: ClubInvitationStatus.EXPIRED,
        respondedAt: now,
        updatedAt: now,
      });
      return Promise.reject(new InvitationExpiredException());
    }

    try {
      assertCanCancelClubInvitation({
        callerIsActiveManager: true,
        clubStatus: club.status,
        invitationStatus: invitation.status,
      });
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error(String(error)),
      );
    }

    const cancelled: ClubInvitationEntity = {
      ...invitation,
      status: ClubInvitationStatus.CANCELLED,
      respondedAt: now,
      updatedAt: now,
    };
    this.store.invitations.set(invitation.id, cancelled);
    return Promise.resolve({ ...cancelled });
  }
}

export class InMemoryClubJoinRequestRepository
  implements IClubJoinRequestRepository
{
  constructor(readonly store: InMemoryClubLifecycleStore) {}

  async submitJoinRequest(input: {
    clubId: string;
    userId: string;
  }): Promise<ClubJoinRequestEntity> {
    const now = new Date();
    const club = this.store.clubRepo.clubs.get(input.clubId);
    if (!club) {
      throw new ResourceNotFoundException("Club was not found.");
    }

    this.store.expireInvitations(
      (i) => i.clubId === input.clubId && i.invitedUserId === input.userId,
      now,
    );

    const activeManager = this.store.getActiveManagerMembership(input.clubId);
    const caller = this.store.clubRepo.userRepository.getById(input.userId);
    const callerActiveMembership = this.store.getUserActiveMembership(
      input.userId,
    );
    const latestClubMembership = Array.from(
      this.store.clubRepo.memberships.values(),
    )
      .filter((m) => m.clubId === input.clubId && m.userId === input.userId)
      .sort(
        (a, b) =>
          b.joinedAt.getTime() - a.joinedAt.getTime() ||
          b.createdAt.getTime() - a.createdAt.getTime(),
      )[0];
    const mutualBlock = activeManager
      ? await this.store.hasMutualBlock(input.userId, activeManager.userId)
      : false;
    const hasPendingRequest = Array.from(this.store.joinRequests.values()).some(
      (r) =>
        r.clubId === input.clubId &&
        r.userId === input.userId &&
        r.status === ClubJoinRequestStatus.PENDING,
    );
    const hasPendingInvite = Array.from(this.store.invitations.values()).some(
      (i) =>
        i.clubId === input.clubId &&
        i.invitedUserId === input.userId &&
        i.status === ClubInvitationStatus.PENDING,
    );
    const latestRejected = Array.from(this.store.joinRequests.values())
      .filter(
        (r) =>
          r.clubId === input.clubId &&
          r.userId === input.userId &&
          r.status === ClubJoinRequestStatus.REJECTED,
      )
      .sort(
        (a, b) =>
          (b.reviewedAt?.getTime() ?? 0) - (a.reviewedAt?.getTime() ?? 0) ||
          b.createdAt.getTime() - a.createdAt.getTime(),
      )[0];

    assertCanSubmitJoinRequest({
      clubStatus: club.status,
      clubHasActiveManager: Boolean(activeManager),
      callerAccount: caller
        ? {
            status: caller.status,
            erasureCompletedAt: caller.erasureCompletedAt ?? null,
          }
        : null,
      callerHasActiveMembership: Boolean(callerActiveMembership),
      latestClubMembershipStatus: latestClubMembership?.status ?? null,
      hasMutualBlockWithManager: mutualBlock,
      hasPendingJoinRequest: hasPendingRequest,
      hasPendingInvitation: hasPendingInvite,
      latestRejectedEligibleAt: latestRejected?.eligibleToRequestAt ?? null,
      now,
    });

    const created: ClubJoinRequestEntity = {
      id: randomUUID(),
      clubId: input.clubId,
      userId: input.userId,
      status: ClubJoinRequestStatus.PENDING,
      reviewedBy: null,
      createdAt: now,
      reviewedAt: null,
      eligibleToRequestAt: null,
    };
    this.store.joinRequests.set(created.id, created);
    return { ...created };
  }

  listOwnJoinRequests(
    filter: ListOwnJoinRequestsFilter,
  ): Promise<ListOwnJoinRequestsPageResult> {
    const matched: OwnClubJoinRequestRecord[] = Array.from(
      this.store.joinRequests.values(),
    )
      .filter(
        (r) =>
          r.userId === filter.userId &&
          (!filter.status || r.status === filter.status),
      )
      .sort(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() ||
          b.id.localeCompare(a.id),
      )
      .map((req) => ({
        joinRequest: { ...req },
        club: this.store.getClubPublicRef(this.store.clubRepo.clubs.get(req.clubId)!),
      }));

    return Promise.resolve(
      this.store.paginate(matched, filter.page, filter.limit),
    );
  }

  cancelJoinRequest(input: {
    requestId: string;
    userId: string;
  }): Promise<ClubJoinRequestEntity> {
    const req = this.store.joinRequests.get(input.requestId);
    if (!req) {
      return Promise.reject(
        new ResourceNotFoundException("Club join request was not found."),
      );
    }

    try {
      assertCanCancelJoinRequest({
        callerUserId: input.userId,
        requestUserId: req.userId,
        requestStatus: req.status,
      });
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error(String(error)),
      );
    }

    const cancelled: ClubJoinRequestEntity = {
      ...req,
      status: ClubJoinRequestStatus.CANCELLED,
      reviewedAt: new Date(),
    };
    this.store.joinRequests.set(req.id, cancelled);
    return Promise.resolve({ ...cancelled });
  }

  listClubJoinRequests(
    filter: ListClubJoinRequestsFilter,
  ): Promise<ListClubJoinRequestsPageResult> {
    const club = this.store.clubRepo.clubs.get(filter.clubId);
    if (!club) {
      return Promise.reject(new ResourceNotFoundException("Club was not found."));
    }
    const activeManager = this.store.getActiveManagerMembership(filter.clubId);
    if (activeManager?.userId !== filter.managerUserId) {
      return Promise.reject(new UnauthorizedClubActionException());
    }

    const matched: ClubJoinRequestQueueRecord[] = Array.from(
      this.store.joinRequests.values(),
    )
      .filter((r) => r.clubId === filter.clubId && r.status === filter.status)
      .sort(
        (a, b) =>
          a.createdAt.getTime() - b.createdAt.getTime() ||
          a.id.localeCompare(b.id),
      )
      .map((req) => ({
        joinRequest: { ...req },
        applicant: this.store.getUserPublicRef(req.userId),
      }));

    return Promise.resolve(
      this.store.paginate(matched, filter.page, filter.limit),
    );
  }

  async approveJoinRequest(input: {
    clubId: string;
    requestId: string;
    managerUserId: string;
  }): Promise<ApproveClubJoinRequestResult> {
    const club = this.store.clubRepo.clubs.get(input.clubId);
    if (!club) {
      throw new ResourceNotFoundException("Club was not found.");
    }
    const activeManager = this.store.getActiveManagerMembership(input.clubId);
    if (activeManager?.userId !== input.managerUserId) {
      throw new UnauthorizedClubActionException();
    }
    const req = this.store.joinRequests.get(input.requestId);
    if (!req || req.clubId !== input.clubId) {
      throw new ResourceNotFoundException("Club join request was not found.");
    }

    const applicant = this.store.clubRepo.userRepository.getById(req.userId);
    const activeMembership = this.store.getUserActiveMembership(req.userId);
    const mutualBlock = await this.store.hasMutualBlock(
      input.managerUserId,
      req.userId,
    );

    assertCanApproveJoinRequest({
      callerIsActiveManager: true,
      clubStatus: club.status,
      requestStatus: req.status,
      applicantAccount: applicant
        ? {
            status: applicant.status,
            erasureCompletedAt: applicant.erasureCompletedAt ?? null,
          }
        : null,
      applicantHasActiveMembership: Boolean(activeMembership),
      hasMutualBlock: mutualBlock,
    });

    const now = new Date();
    const approved: ClubJoinRequestEntity = {
      ...req,
      status: ClubJoinRequestStatus.APPROVED,
      reviewedBy: input.managerUserId,
      reviewedAt: now,
    };
    this.store.joinRequests.set(req.id, approved);

    const membership: ClubMembershipEntity = {
      id: randomUUID(),
      clubId: input.clubId,
      userId: req.userId,
      role: ClubMembershipRole.PLAYER,
      status: ClubMembershipStatus.ACTIVE,
      joinedAt: now,
      leftAt: null,
      removedBy: null,
      removalReason: null,
      createdAt: now,
      updatedAt: now,
    };
    this.store.clubRepo.memberships.set(membership.id, membership);
    this.store.cancelConflictingRequestsAndInvites(
      req.userId,
      { joinRequestId: req.id },
      now,
    );

    return {
      joinRequest: { ...approved },
      membership: { ...membership },
    };
  }

  rejectJoinRequest(input: {
    clubId: string;
    requestId: string;
    managerUserId: string;
  }): Promise<ClubJoinRequestEntity> {
    const club = this.store.clubRepo.clubs.get(input.clubId);
    if (!club) {
      return Promise.reject(new ResourceNotFoundException("Club was not found."));
    }
    const activeManager = this.store.getActiveManagerMembership(input.clubId);
    if (activeManager?.userId !== input.managerUserId) {
      return Promise.reject(new UnauthorizedClubActionException());
    }
    const req = this.store.joinRequests.get(input.requestId);
    if (!req || req.clubId !== input.clubId) {
      return Promise.reject(
        new ResourceNotFoundException("Club join request was not found."),
      );
    }

    try {
      assertCanRejectJoinRequest({
        callerIsActiveManager: true,
        clubStatus: club.status,
        requestStatus: req.status,
      });
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error(String(error)),
      );
    }

    const now = new Date();
    const rejected: ClubJoinRequestEntity = {
      ...req,
      status: ClubJoinRequestStatus.REJECTED,
      reviewedBy: input.managerUserId,
      reviewedAt: now,
      eligibleToRequestAt: computeJoinRequestEligibleAt(now),
    };
    this.store.joinRequests.set(req.id, rejected);
    return Promise.resolve({ ...rejected });
  }
}

export class InMemoryClubMembershipRepository
  implements IClubMembershipRepository
{
  constructor(readonly store: InMemoryClubLifecycleStore) {}

  listActiveClubMembers(
    filter: ListClubActiveMembersFilter,
  ): Promise<ListClubActiveMembersPageResult> {
    const club = this.store.clubRepo.clubs.get(filter.clubId);
    if (!club) {
      return Promise.reject(
        new ResourceNotFoundException("Club was not found."),
      );
    }

    const memberships = Array.from(this.store.clubRepo.memberships.values())
      .filter(
        (m) =>
          m.clubId === filter.clubId &&
          m.status === ClubMembershipStatus.ACTIVE &&
          (!filter.role || m.role === filter.role),
      )
      .sort(
        (a, b) =>
          a.role.localeCompare(b.role) ||
          a.joinedAt.getTime() - b.joinedAt.getTime() ||
          a.id.localeCompare(b.id),
      );

    const items: ClubActiveMemberRecord[] = [];
    for (const m of memberships) {
      const userRef = this.store.getUserPublicRef(m.userId);
      const playerProfile = this.store.playerProfileRepo
        ? this.store.playerProfileRepo.getByUserId(m.userId)
        : undefined;

      items.push({
        membershipId: m.id,
        userId: m.userId,
        role: m.role,
        joinedAt: m.joinedAt,
        userName: userRef.userName,
        displayName: userRef.displayName,
        profileImageUrl: userRef.profileImageUrl,
        positions:
          playerProfile?.positions.map((p) => ({
            positionId: p.positionId,
            name: p.name,
            code: p.code,
            isPrimary: p.isPrimary,
          })) ?? [],
      });
    }

    return Promise.resolve(
      this.store.paginate(items, filter.page, filter.limit),
    );
  }

  findOwnActiveMembership(
    userId: string,
  ): Promise<OwnActiveMembershipRecord | null> {
    const active = this.store.getUserActiveMembership(userId);
    if (!active) {
      return Promise.resolve(null);
    }
    const club = this.store.clubRepo.clubs.get(active.clubId);
    if (!club) {
      return Promise.resolve(null);
    }
    return Promise.resolve({
      membership: { ...active },
      club: this.store.getClubPublicRef(club),
    });
  }

  listOwnMembershipHistory(
    filter: ListOwnMembershipHistoryFilter,
  ): Promise<ListOwnMembershipHistoryPageResult> {
    const items: OwnMembershipHistoryRecord[] = Array.from(
      this.store.clubRepo.memberships.values(),
    )
      .filter((m) => m.userId === filter.userId)
      .sort(
        (a, b) =>
          b.joinedAt.getTime() - a.joinedAt.getTime() ||
          b.id.localeCompare(a.id),
      )
      .map((m) => ({
        membership: { ...m },
        club: this.store.getClubPublicRef(this.store.clubRepo.clubs.get(m.clubId)!),
      }));

    return Promise.resolve(
      this.store.paginate(items, filter.page, filter.limit),
    );
  }

  listClubMembershipHistory(
    filter: ListClubMembershipHistoryFilter,
  ): Promise<ListClubMembershipHistoryPageResult> {
    const club = this.store.clubRepo.clubs.get(filter.clubId);
    if (!club) {
      return Promise.reject(new ResourceNotFoundException("Club was not found."));
    }
    const activeManager = this.store.getActiveManagerMembership(filter.clubId);
    if (activeManager?.userId !== filter.managerUserId) {
      return Promise.reject(new UnauthorizedClubActionException());
    }

    const items: ClubMembershipHistoryRecord[] = Array.from(
      this.store.clubRepo.memberships.values(),
    )
      .filter(
        (m) =>
          m.clubId === filter.clubId &&
          (!filter.status || m.status === filter.status),
      )
      .sort(
        (a, b) =>
          b.joinedAt.getTime() - a.joinedAt.getTime() ||
          b.id.localeCompare(a.id),
      )
      .map((m) => ({
        membership: { ...m },
        member: this.store.getUserPublicRef(m.userId),
      }));

    return Promise.resolve(
      this.store.paginate(items, filter.page, filter.limit),
    );
  }

  leaveClubAtomic(input: {
    clubId: string;
    userId: string;
  }): Promise<ClubMembershipEntity> {
    const club = this.store.clubRepo.clubs.get(input.clubId);
    if (!club) {
      return Promise.reject(new ResourceNotFoundException("Club was not found."));
    }
    const active = Array.from(this.store.clubRepo.memberships.values()).find(
      (m) =>
        m.clubId === input.clubId &&
        m.userId === input.userId &&
        m.status === ClubMembershipStatus.ACTIVE,
    );

    try {
      assertCanLeaveClub({
        clubStatus: club.status,
        activeMembershipRole: active?.role ?? null,
      });
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error(String(error)),
      );
    }

    const now = new Date();
    const updated: ClubMembershipEntity = {
      ...active!,
      status: ClubMembershipStatus.LEFT,
      leftAt: now,
      updatedAt: now,
    };
    this.store.clubRepo.memberships.set(active!.id, updated);

    for (const t of this.store.transfers.values()) {
      if (
        t.clubId === input.clubId &&
        t.newManagerId === input.userId &&
        t.status === ClubManagerTransferStatus.PENDING
      ) {
        this.store.transfers.set(t.id, {
          ...t,
          status: ClubManagerTransferStatus.CANCELLED,
          respondedAt: now,
        });
      }
    }

    return Promise.resolve({ ...updated });
  }

  removeClubMemberAtomic(input: {
    clubId: string;
    managerUserId: string;
    targetUserId: string;
    removalReason?: string;
  }): Promise<ClubMembershipEntity> {
    const club = this.store.clubRepo.clubs.get(input.clubId);
    if (!club) {
      return Promise.reject(new ResourceNotFoundException("Club was not found."));
    }
    const activeManager = this.store.getActiveManagerMembership(input.clubId);
    const targetActive = Array.from(this.store.clubRepo.memberships.values()).find(
      (m) =>
        m.clubId === input.clubId &&
        m.userId === input.targetUserId &&
        m.status === ClubMembershipStatus.ACTIVE,
    );

    try {
      assertCanRemoveClubMember({
        managerUserId: input.managerUserId,
        targetUserId: input.targetUserId,
        clubStatus: club.status,
        callerIsActiveManager: activeManager?.userId === input.managerUserId,
        targetActiveRole: targetActive?.role ?? null,
      });
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error(String(error)),
      );
    }

    const now = new Date();
    const updated: ClubMembershipEntity = {
      ...targetActive!,
      status: ClubMembershipStatus.REMOVED,
      leftAt: now,
      removedBy: input.managerUserId,
      removalReason: input.removalReason ?? null,
      updatedAt: now,
    };
    this.store.clubRepo.memberships.set(targetActive!.id, updated);

    for (const t of this.store.transfers.values()) {
      if (
        t.clubId === input.clubId &&
        t.newManagerId === input.targetUserId &&
        t.status === ClubManagerTransferStatus.PENDING
      ) {
        this.store.transfers.set(t.id, {
          ...t,
          status: ClubManagerTransferStatus.CANCELLED,
          respondedAt: now,
        });
      }
    }

    return Promise.resolve({ ...updated });
  }
}

export class InMemoryClubManagerTransferRepository
  implements IClubManagerTransferRepository
{
  constructor(readonly store: InMemoryClubLifecycleStore) {}

  async initiateTransfer(input: {
    clubId: string;
    currentManagerId: string;
    newManagerId: string;
  }): Promise<ClubManagerTransferEntity> {
    const now = new Date();
    const club = this.store.clubRepo.clubs.get(input.clubId);
    if (!club) {
      throw new ResourceNotFoundException("Club was not found.");
    }

    this.store.expireTransfers((t) => t.clubId === input.clubId, now);

    const activeManager = this.store.getActiveManagerMembership(input.clubId);
    const targetAccount = this.store.clubRepo.userRepository.getById(
      input.newManagerId,
    );
    const targetMembershipInClub = Array.from(
      this.store.clubRepo.memberships.values(),
    ).find(
      (m) =>
        m.clubId === input.clubId &&
        m.userId === input.newManagerId &&
        m.status === ClubMembershipStatus.ACTIVE,
    );
    const targetManagesOther = Array.from(
      this.store.clubRepo.memberships.values(),
    ).some(
      (m) =>
        m.userId === input.newManagerId &&
        m.clubId !== input.clubId &&
        m.role === ClubMembershipRole.MANAGER &&
        m.status === ClubMembershipStatus.ACTIVE,
    );
    const mutualBlock = await this.store.hasMutualBlock(
      input.currentManagerId,
      input.newManagerId,
    );
    const hasPendingTransfer = Array.from(this.store.transfers.values()).some(
      (t) =>
        t.clubId === input.clubId &&
        t.status === ClubManagerTransferStatus.PENDING,
    );

    assertCanInitiateManagerTransfer({
      managerUserId: input.currentManagerId,
      newManagerId: input.newManagerId,
      clubStatus: club.status,
      callerIsActiveManager: activeManager?.userId === input.currentManagerId,
      targetAccount: targetAccount
        ? {
            status: targetAccount.status,
            erasureCompletedAt: targetAccount.erasureCompletedAt ?? null,
          }
        : null,
      targetActiveMembershipInClub: targetMembershipInClub?.role ?? null,
      targetManagesAnotherClub: targetManagesOther,
      hasMutualBlock: mutualBlock,
      hasPendingTransfer: hasPendingTransfer,
    });

    const created: ClubManagerTransferEntity = {
      id: randomUUID(),
      clubId: input.clubId,
      currentManagerId: input.currentManagerId,
      newManagerId: input.newManagerId,
      status: ClubManagerTransferStatus.PENDING,
      requestedAt: now,
      expiresAt: computeManagerTransferExpiresAt(now),
      respondedAt: null,
      completedAt: null,
    };
    this.store.transfers.set(created.id, created);
    return { ...created };
  }

  findCurrentTransfer(input: {
    clubId: string;
    requesterUserId: string;
  }): Promise<ClubManagerTransferDetailRecord> {
    const club = this.store.clubRepo.clubs.get(input.clubId);
    if (!club) {
      return Promise.reject(new ResourceNotFoundException("Club was not found."));
    }

    const now = new Date();
    this.store.expireTransfers((t) => t.clubId === input.clubId, now);

    const activeManager = this.store.getActiveManagerMembership(input.clubId);
    const latest = Array.from(this.store.transfers.values())
      .filter((t) => t.clubId === input.clubId)
      .sort(
        (a, b) =>
          b.requestedAt.getTime() - a.requestedAt.getTime() ||
          b.id.localeCompare(a.id),
      )[0];

    if (!latest) {
      if (activeManager?.userId !== input.requesterUserId) {
        return Promise.reject(new UnauthorizedClubActionException());
      }
      return Promise.reject(
        new ResourceNotFoundException(
          "No manager transfer request found for this club.",
        ),
      );
    }

    const isAuthorized =
      activeManager?.userId === input.requesterUserId ||
      latest.newManagerId === input.requesterUserId;
    if (!isAuthorized) {
      return Promise.reject(
        new ForbiddenActionException(
          "Only the club manager or proposed manager may inspect this transfer.",
        ),
      );
    }

    return Promise.resolve({
      transfer: { ...latest },
      club: this.store.getClubPublicRef(club),
      currentManager: this.store.getUserPublicRef(latest.currentManagerId),
      newManager: this.store.getUserPublicRef(latest.newManagerId),
    });
  }

  async acceptTransfer(input: {
    clubId: string;
    transferId: string;
    userId: string;
  }): Promise<AcceptClubManagerTransferResult> {
    const now = new Date();
    const club = this.store.clubRepo.clubs.get(input.clubId);
    if (!club) {
      throw new ResourceNotFoundException("Club was not found.");
    }
    const transfer = this.store.transfers.get(input.transferId);
    if (!transfer || transfer.clubId !== input.clubId) {
      throw new ResourceNotFoundException("Manager transfer was not found.");
    }
    if (transfer.newManagerId !== input.userId) {
      throw new ForbiddenActionException(
        "Only the proposed new manager may respond to this transfer request.",
      );
    }
    if (
      transfer.status === ClubManagerTransferStatus.PENDING &&
      isTimestampExpired(transfer.expiresAt, now)
    ) {
      this.store.transfers.set(transfer.id, {
        ...transfer,
        status: ClubManagerTransferStatus.EXPIRED,
        respondedAt: now,
      });
      throw new TransferExpiredException();
    }
    if (transfer.status === ClubManagerTransferStatus.EXPIRED) {
      throw new TransferExpiredException();
    }

    const currentMgrAcc = this.store.clubRepo.userRepository.getById(
      transfer.currentManagerId,
    );
    const newMgrAcc = this.store.clubRepo.userRepository.getById(
      transfer.newManagerId,
    );
    const currentMgrMem = Array.from(this.store.clubRepo.memberships.values()).find(
      (m) =>
        m.clubId === input.clubId &&
        m.userId === transfer.currentManagerId &&
        m.status === ClubMembershipStatus.ACTIVE,
    );
    const newMgrMem = Array.from(this.store.clubRepo.memberships.values()).find(
      (m) =>
        m.clubId === input.clubId &&
        m.userId === transfer.newManagerId &&
        m.status === ClubMembershipStatus.ACTIVE,
    );
    const newMgrOtherClub = Array.from(
      this.store.clubRepo.memberships.values(),
    ).some(
      (m) =>
        m.userId === transfer.newManagerId &&
        m.clubId !== input.clubId &&
        m.status === ClubMembershipStatus.ACTIVE,
    );
    const mutualBlock = await this.store.hasMutualBlock(
      transfer.currentManagerId,
      transfer.newManagerId,
    );

    assertCanCompleteManagerTransfer({
      callerUserId: input.userId,
      transferNewManagerId: transfer.newManagerId,
      transferCurrentManagerId: transfer.currentManagerId,
      transferStatus: transfer.status,
      clubStatus: club.status,
      currentManagerActiveRole: currentMgrMem?.role ?? null,
      newManagerActiveRole: newMgrMem?.role ?? null,
      currentManagerAccount: currentMgrAcc
        ? {
            status: currentMgrAcc.status,
            erasureCompletedAt: currentMgrAcc.erasureCompletedAt ?? null,
          }
        : null,
      newManagerAccount: newMgrAcc
        ? {
            status: newMgrAcc.status,
            erasureCompletedAt: newMgrAcc.erasureCompletedAt ?? null,
          }
        : null,
      newManagerHasOtherActiveClub: newMgrOtherClub,
      hasMutualBlock: mutualBlock,
    });

    const demotedPrev: ClubMembershipEntity = {
      ...currentMgrMem!,
      role: ClubMembershipRole.PLAYER,
      updatedAt: now,
    };
    const promotedNew: ClubMembershipEntity = {
      ...newMgrMem!,
      role: ClubMembershipRole.MANAGER,
      updatedAt: now,
    };
    this.store.clubRepo.memberships.set(demotedPrev.id, demotedPrev);
    this.store.clubRepo.memberships.set(promotedNew.id, promotedNew);

    this.store.clubRepo.uploadAuthorizationRepository?.revokeClubManager(
      transfer.currentManagerId,
      input.clubId,
    );
    this.store.clubRepo.uploadAuthorizationRepository?.grantClubManager(
      transfer.newManagerId,
      input.clubId,
    );

    const completed: ClubManagerTransferEntity = {
      ...transfer,
      status: ClubManagerTransferStatus.ACCEPTED,
      respondedAt: now,
      completedAt: now,
    };
    this.store.transfers.set(transfer.id, completed);

    return {
      transfer: { ...completed },
      newManagerMembership: { ...promotedNew },
      previousManagerMembership: { ...demotedPrev },
    };
  }

  rejectTransfer(input: {
    clubId: string;
    transferId: string;
    userId: string;
  }): Promise<ClubManagerTransferEntity> {
    const now = new Date();
    const club = this.store.clubRepo.clubs.get(input.clubId);
    if (!club) {
      return Promise.reject(new ResourceNotFoundException("Club was not found."));
    }
    const transfer = this.store.transfers.get(input.transferId);
    if (!transfer || transfer.clubId !== input.clubId) {
      return Promise.reject(
        new ResourceNotFoundException("Manager transfer was not found."),
      );
    }
    if (transfer.newManagerId !== input.userId) {
      return Promise.reject(
        new ForbiddenActionException(
          "Only the proposed new manager may reject this transfer request.",
        ),
      );
    }
    if (
      transfer.status === ClubManagerTransferStatus.PENDING &&
      isTimestampExpired(transfer.expiresAt, now)
    ) {
      this.store.transfers.set(transfer.id, {
        ...transfer,
        status: ClubManagerTransferStatus.EXPIRED,
        respondedAt: now,
      });
      return Promise.reject(new TransferExpiredException());
    }
    if (transfer.status === ClubManagerTransferStatus.EXPIRED) {
      return Promise.reject(new TransferExpiredException());
    }
    if (transfer.status !== ClubManagerTransferStatus.PENDING) {
      return Promise.reject(new InvalidTransferStateException());
    }

    const rejected: ClubManagerTransferEntity = {
      ...transfer,
      status: ClubManagerTransferStatus.REJECTED,
      respondedAt: now,
    };
    this.store.transfers.set(transfer.id, rejected);
    return Promise.resolve({ ...rejected });
  }

  cancelTransfer(input: {
    clubId: string;
    transferId: string;
    managerUserId: string;
  }): Promise<ClubManagerTransferEntity> {
    const now = new Date();
    const club = this.store.clubRepo.clubs.get(input.clubId);
    if (!club) {
      return Promise.reject(new ResourceNotFoundException("Club was not found."));
    }
    const activeManager = this.store.getActiveManagerMembership(input.clubId);
    if (activeManager?.userId !== input.managerUserId) {
      return Promise.reject(new UnauthorizedClubActionException());
    }
    const transfer = this.store.transfers.get(input.transferId);
    if (!transfer || transfer.clubId !== input.clubId) {
      return Promise.reject(
        new ResourceNotFoundException("Manager transfer was not found."),
      );
    }
    if (
      transfer.status === ClubManagerTransferStatus.PENDING &&
      isTimestampExpired(transfer.expiresAt, now)
    ) {
      this.store.transfers.set(transfer.id, {
        ...transfer,
        status: ClubManagerTransferStatus.EXPIRED,
        respondedAt: now,
      });
      return Promise.reject(new TransferExpiredException());
    }
    if (transfer.status === ClubManagerTransferStatus.EXPIRED) {
      return Promise.reject(new TransferExpiredException());
    }
    if (transfer.status !== ClubManagerTransferStatus.PENDING) {
      return Promise.reject(new InvalidTransferStateException());
    }

    const cancelled: ClubManagerTransferEntity = {
      ...transfer,
      status: ClubManagerTransferStatus.CANCELLED,
      respondedAt: now,
    };
    this.store.transfers.set(transfer.id, cancelled);
    return Promise.resolve({ ...cancelled });
  }
}
