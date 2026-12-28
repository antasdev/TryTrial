export interface OwnUserProfileResponseDto {
  id: string;
  userName: string;
  displayName: string;
  phoneNo: string | null;
  dateOfBirth: string | null;
  profileImage: string | null;
  bio: string | null;
  location: string | null;
  showOnlineStatus: boolean;
  lastSeenAt: string | null;
}
