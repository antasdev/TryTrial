export interface UpdateOwnUserProfileCommand {
  userId: string;
  userName?: string;
  displayName?: string;
  phoneNo?: string | null;
  dateOfBirth?: string | Date | null;
  bio?: string | null;
  location?: string | null;
  showOnlineStatus?: boolean;
}
