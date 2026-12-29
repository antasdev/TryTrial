import type { BlockedUserListItem } from "../../../application/dto/user-block.dto";
import { resolvePublicMediaUrl } from "../../../application/uploads/upload-policy";
import type { BlockedUserItemResponseDto } from "../dto/user-block-dtos";

export class UserBlockResponseMapper {
  static toBlockedUserItemResponse(
    item: BlockedUserListItem,
    storagePublicBaseUrl?: string | null,
  ): BlockedUserItemResponseDto {
    return {
      blockId: item.blockId,
      blockedUserId: item.blockedUserId,
      userName: item.userName,
      displayName: item.displayName,
      profileImageUrl: resolvePublicMediaUrl(
        item.profileImage,
        storagePublicBaseUrl,
      ),
      blockedAt: item.blockedAt,
    };
  }
}
