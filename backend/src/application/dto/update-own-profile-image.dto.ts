export interface UpdateOwnProfileImageCommand {
  userId: string;
  objectKey: string;
  uploadToken: string;
}

export interface UpdateOwnProfileImageResult {
  profileImageKey: string;
  profileImageUrl: string;
}
