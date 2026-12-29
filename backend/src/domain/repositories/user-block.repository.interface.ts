export const USER_BLOCK_REPOSITORY = Symbol("USER_BLOCK_REPOSITORY");

export interface UserBlockRecord {
  id: string;
  blockerUserId: string;
  blockedUserId: string;
  blockedAt: Date;
}

export interface CreateUserBlockInput {
  blockerUserId: string;
  blockedUserId: string;
}

export interface DeleteUserBlockInput {
  blockerUserId: string;
  blockedUserId: string;
}

export interface DeleteUserBlockResult {
  unblockedUserId: string;
  unblocked: true;
}

export interface ListBlockedUsersFilter {
  blockerUserId: string;
  page: number;
  limit: number;
}

export interface BlockedUserSummaryRecord {
  blockId: string;
  blockedUserId: string;
  userName: string | null;
  displayName: string | null;
  profileImage: string | null;
  blockedAt: Date;
}

export interface ListBlockedUsersPageResult {
  items: BlockedUserSummaryRecord[];
  totalItems: number;
}

export interface BlockedUsersPairInput {
  blockerUserId: string;
  blockedUserId: string;
}

export interface IUserBlockRepository {
  createBlock(input: CreateUserBlockInput): Promise<UserBlockRecord>;
  deleteBlock(input: DeleteUserBlockInput): Promise<DeleteUserBlockResult>;
  listBlockedUsers(
    filter: ListBlockedUsersFilter,
  ): Promise<ListBlockedUsersPageResult>;
  isBlockedBy(input: BlockedUsersPairInput): Promise<boolean>;
}
