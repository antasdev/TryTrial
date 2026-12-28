export const UPLOAD_TOKEN_STORE = Symbol("UPLOAD_TOKEN_STORE");

export interface ConsumeUploadTokenInput {
  jti: string;
  userId: string;
  expiresInSeconds: number;
}

export interface IUploadTokenStore {
  consumeOnce(input: ConsumeUploadTokenInput): Promise<boolean>;
}
