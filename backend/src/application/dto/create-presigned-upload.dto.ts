import type { UploadPurpose } from "../uploads/upload-policy";

export interface CreatePresignedUploadCommand {
  userId: string;
  purpose: UploadPurpose;
  contentType: string;
  fileSize: number;
  clubId?: string;
}

export interface CreatePresignedUploadResult {
  uploadMethod: "POST";
  uploadUrl: string;
  fields: Record<string, string>;
  objectKey: string;
  uploadToken: string;
  expiresInSeconds: number;
}
