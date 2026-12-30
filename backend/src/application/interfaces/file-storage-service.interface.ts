export const FILE_STORAGE_SERVICE = Symbol("FILE_STORAGE_SERVICE");

export type StorageBucketKind = "public" | "private";

export interface PresignedUploadPolicyInput {
  bucketKind: StorageBucketKind;
  objectKey: string;
  contentType: string;
  maxFileSizeBytes: number;
  expiresInSeconds: number;
  metadata: Record<string, string>;
}

export interface PresignedPostUploadResult {
  uploadMethod: "POST";
  uploadUrl: string;
  fields: Record<string, string>;
  expiresInSeconds: number;
}

export interface StoredObjectMetadata {
  contentLength: number;
  contentType?: string;
  metadata: Record<string, string>;
}

export interface PutObjectInput {
  bucketKind: StorageBucketKind;
  objectKey: string;
  body: Uint8Array;
  contentType: string;
  cacheControl?: string;
  metadata?: Record<string, string>;
}

export interface PresignedGetUrlInput {
  bucketKind: StorageBucketKind;
  objectKey: string;
  expiresInSeconds: number;
  responseContentDisposition?: string;
}

export interface PresignedGetUrlResult {
  downloadUrl: string;
  expiresInSeconds: number;
}

export interface IFileStorageService {
  createPresignedPostUpload(
    input: PresignedUploadPolicyInput,
  ): Promise<PresignedPostUploadResult>;

  createPresignedGetUrl(
    input: PresignedGetUrlInput,
  ): Promise<PresignedGetUrlResult>;

  headObject(
    bucketKind: StorageBucketKind,
    objectKey: string,
  ): Promise<StoredObjectMetadata | null>;

  readObjectBytes(
    bucketKind: StorageBucketKind,
    objectKey: string,
    maxBytes: number,
  ): Promise<Uint8Array | null>;

  putObject(input: PutObjectInput): Promise<void>;

  deleteObject(
    bucketKind: StorageBucketKind,
    objectKey: string,
  ): Promise<void>;

  resolvePublicUrl(objectKey: string): string;
}
