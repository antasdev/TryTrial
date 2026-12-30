import type {
  IFileStorageService,
  PresignedGetUrlInput,
  PresignedGetUrlResult,
  PresignedPostUploadResult,
  PresignedUploadPolicyInput,
  PutObjectInput,
  StorageBucketKind,
  StoredObjectMetadata,
} from "../../src/application/interfaces/file-storage-service.interface";
import {
  PRESIGNED_GET_MAX_EXPIRES_IN_SECONDS,
  resolvePublicMediaUrl,
} from "../../src/application/uploads/upload-policy";

export interface StoredFakeObject {
  bucketKind: StorageBucketKind;
  bytes: Uint8Array;
  contentType?: string;
  cacheControl?: string;
  metadata: Record<string, string>;
}

export class FakeFileStorageService implements jest.Mocked<IFileStorageService> {
  readonly objects = new Map<string, StoredFakeObject>();
  publicBaseUrl = "https://trytrial-test-public.s3.us-east-1.amazonaws.com";
  privateBaseUrl = "https://trytrial-test-private.s3.us-east-1.amazonaws.com";

  private compositeKey(
    bucketKind: StorageBucketKind,
    objectKey: string,
  ): string {
    return `${bucketKind}:${objectKey}`;
  }

  seedObject(
    bucketKind: StorageBucketKind,
    objectKey: string,
    bytes: Uint8Array,
    options?: {
      contentType?: string;
      cacheControl?: string;
      metadata?: Record<string, string>;
    },
  ): void {
    const normalizedMetadata: Record<string, string> = {};
    for (const [k, v] of Object.entries(options?.metadata ?? {})) {
      normalizedMetadata[k.toLowerCase()] = v;
    }

    this.objects.set(this.compositeKey(bucketKind, objectKey), {
      bucketKind,
      bytes,
      contentType: options?.contentType,
      cacheControl: options?.cacheControl,
      metadata: normalizedMetadata,
    });
  }

  getObject(
    bucketKind: StorageBucketKind,
    objectKey: string,
  ): StoredFakeObject | undefined {
    return this.objects.get(this.compositeKey(bucketKind, objectKey));
  }

  hasObject(bucketKind: StorageBucketKind, objectKey: string): boolean {
    return this.objects.has(this.compositeKey(bucketKind, objectKey));
  }

  reset(): void {
    this.objects.clear();
  }

  createPresignedPostUpload: jest.MockedFunction<
    IFileStorageService["createPresignedPostUpload"]
  > = jest.fn(
    (input: PresignedUploadPolicyInput): Promise<PresignedPostUploadResult> => {
      const metadataFields: Record<string, string> = {};
      for (const [k, v] of Object.entries(input.metadata)) {
        metadataFields[`x-amz-meta-${k.toLowerCase()}`] = v;
      }

      const uploadUrl =
        input.bucketKind === "private"
          ? this.privateBaseUrl
          : this.publicBaseUrl;

      return Promise.resolve({
        uploadMethod: "POST",
        uploadUrl,
        fields: {
          key: input.objectKey,
          "Content-Type": input.contentType,
          ...metadataFields,
          Policy: "fake-policy-base64",
          "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
          "X-Amz-Credential": "fake-credential",
          "X-Amz-Date": "20261222T000000Z",
          "X-Amz-Signature": "fake-signature",
        },
        expiresInSeconds: input.expiresInSeconds,
      });
    },
  );

  createPresignedGetUrl: jest.MockedFunction<
    IFileStorageService["createPresignedGetUrl"]
  > = jest.fn(
    (input: PresignedGetUrlInput): Promise<PresignedGetUrlResult> => {
      if (
        !Number.isInteger(input.expiresInSeconds) ||
        input.expiresInSeconds < 1 ||
        input.expiresInSeconds > PRESIGNED_GET_MAX_EXPIRES_IN_SECONDS
      ) {
        return Promise.reject(
          new Error(
            `expiresInSeconds must be between 1 and ${PRESIGNED_GET_MAX_EXPIRES_IN_SECONDS}.`,
          ),
        );
      }

      const base =
        input.bucketKind === "private" ? this.privateBaseUrl : this.publicBaseUrl;
      const cleanKey = input.objectKey.replace(/^\/+/, "");
      return Promise.resolve({
        downloadUrl: `${base}/${cleanKey}?X-Amz-Expires=${input.expiresInSeconds}&X-Amz-Signature=fake-get-signature`,
        expiresInSeconds: input.expiresInSeconds,
      });
    },
  );

  headObject: jest.MockedFunction<IFileStorageService["headObject"]> = jest.fn(
    (
      bucketKind: StorageBucketKind,
      objectKey: string,
    ): Promise<StoredObjectMetadata | null> => {
      const stored = this.objects.get(this.compositeKey(bucketKind, objectKey));
      if (!stored) {
        return Promise.resolve(null);
      }

      return Promise.resolve({
        contentLength: stored.bytes.byteLength,
        contentType: stored.contentType,
        metadata: { ...stored.metadata },
      });
    },
  );

  readObjectBytes: jest.MockedFunction<IFileStorageService["readObjectBytes"]> =
    jest.fn(
      (
        bucketKind: StorageBucketKind,
        objectKey: string,
        maxBytes: number,
      ): Promise<Uint8Array | null> => {
        const stored = this.objects.get(
          this.compositeKey(bucketKind, objectKey),
        );
        if (!stored) {
          return Promise.resolve(null);
        }
        return Promise.resolve(
          stored.bytes.byteLength > maxBytes
            ? stored.bytes.slice(0, maxBytes)
            : stored.bytes,
        );
      },
    );

  putObject: jest.MockedFunction<IFileStorageService["putObject"]> = jest.fn(
    (input: PutObjectInput): Promise<void> => {
      this.seedObject(input.bucketKind, input.objectKey, input.body, {
        contentType: input.contentType,
        cacheControl: input.cacheControl,
        metadata: input.metadata,
      });
      return Promise.resolve();
    },
  );

  deleteObject: jest.MockedFunction<IFileStorageService["deleteObject"]> =
    jest.fn((bucketKind: StorageBucketKind, objectKey: string): Promise<void> => {
      this.objects.delete(this.compositeKey(bucketKind, objectKey));
      return Promise.resolve();
    });

  resolvePublicUrl: jest.MockedFunction<
    IFileStorageService["resolvePublicUrl"]
  > = jest.fn(
    (objectKey: string): string =>
      resolvePublicMediaUrl(objectKey, this.publicBaseUrl) ?? objectKey,
  );
}
