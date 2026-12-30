export const UPLOAD_AUTHORIZATION_REPOSITORY = Symbol(
  "UPLOAD_AUTHORIZATION_REPOSITORY",
);

export interface IUploadAuthorizationRepository {
  isUserEligibleForManagerApplication(userId: string): Promise<boolean>;
  canUserUploadClubMedia(userId: string, clubId?: string): Promise<boolean>;
}

