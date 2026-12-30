import type { UploadPurpose } from "../uploads/upload-policy";

export const UPLOAD_TOKEN_SERVICE = Symbol("UPLOAD_TOKEN_SERVICE");

export interface SignUploadTokenInput {
  userId: string;
  purpose: UploadPurpose;
  objectKey: string;
  contentType: string;
  maxFileSizeBytes: number;
  expiresInSeconds: number;
  clubId?: string;
}

export interface VerifiedUploadTokenClaims {
  jti: string;
  userId: string;
  purpose: UploadPurpose;
  objectKey: string;
  contentType: string;
  maxFileSizeBytes: number;
  expiresAtEpochSeconds: number;
  clubId?: string;
}

export interface IUploadTokenService {
  generateObjectId(): string;
  sign(input: SignUploadTokenInput): string;
  verify(token: string): VerifiedUploadTokenClaims | null;
}
