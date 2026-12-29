export interface BlockUserCommand {
  blockerUserId: string;
  blockedUserId: string;
}

export interface BlockUserResult {
  id: string;
  blockedUserId: string;
  blockedAt: string;
}

export interface UnblockUserCommand {
  blockerUserId: string;
  blockedUserId: string;
}

export interface UnblockUserResult {
  unblockedUserId: string;
  unblocked: true;
}

export interface ListBlockedUsersCommand {
  blockerUserId: string;
  page?: number;
  limit?: number;
}

export interface BlockedUserListItem {
  blockId: string;
  blockedUserId: string;
  userName: string | null;
  displayName: string | null;
  profileImage: string | null;
  blockedAt: string;
}

export interface UserBlockPaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface ListBlockedUsersResult {
  items: BlockedUserListItem[];
  pagination: UserBlockPaginationMeta;
}
