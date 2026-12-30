import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { Inject, Injectable, OnModuleDestroy, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  APP_LOGGER,
  type IAppLogger,
} from "../../application/interfaces/app-logger.interface";
import {
  IFileStorageService,
  PresignedGetUrlInput,
  PresignedGetUrlResult,
  PresignedPostUploadResult,
  PresignedUploadPolicyInput,
  PutObjectInput,
  StorageBucketKind,
  StoredObjectMetadata,
} from "../../application/interfaces/file-storage-service.interface";
import {
  PRESIGNED_GET_MAX_EXPIRES_IN_SECONDS,
  resolvePublicMediaUrl,
} from "../../application/uploads/upload-policy";
import {
  FileValidationFailedException,
  StorageServiceUnavailableException,
} from "../../domain/exceptions/domain.exception";
import {
  readValidatedStorageConfig,
  resolveStoragePublicBaseUrl,
  type StorageConfig,
} from "./storage-config.util";

type PresignedPostGenerator = typeof createPresignedPost;
type PresignedGetGenerator = typeof getSignedUrl;

@Injectable()
export class S3FileStorageService
  implements IFileStorageService, OnModuleDestroy
{
  #client: S3Client | null = null;
  #cachedClientKey: string | null = null;
  readonly #injectedClient: boolean;
  readonly #presignPostFn: PresignedPostGenerator;
  readonly #presignGetFn: PresignedGetGenerator;

  constructor(
    @Optional() private readonly configService?: ConfigService,
    @Optional() @Inject(APP_LOGGER) private readonly logger?: IAppLogger,
    @Optional() presignPostFn?: PresignedPostGenerator,
    @Optional() preconfiguredClient?: S3Client,
    @Optional() presignGetFn?: PresignedGetGenerator,
  ) {
    this.#presignPostFn = presignPostFn ?? createPresignedPost;
    this.#presignGetFn = presignGetFn ?? getSignedUrl;
    this.#injectedClient = Boolean(preconfiguredClient);
    if (preconfiguredClient) {
      this.#client = preconfiguredClient;
    }
  }

  onModuleDestroy(): void {
    if (this.#client) {
      this.#client.destroy();
      this.#client = null;
      this.#cachedClientKey = null;
    }
  }

  async createPresignedPostUpload(
    input: PresignedUploadPolicyInput,
  ): Promise<PresignedPostUploadResult> {
    const config = this.#resolveConfig();
    const client = this.#getOrCreateClient(config);
    const bucket = this.#resolveBucket(config, input.bucketKind);

    const metadataFields: Record<string, string> = {};
    const conditions: Array<
      ["eq", string, string] | ["content-length-range", number, number]
    > = [
      ["eq", "$Content-Type", input.contentType],
      ["content-length-range", 1, input.maxFileSizeBytes],
    ];

    for (const [key, value] of Object.entries(input.metadata)) {
      const fieldName = `x-amz-meta-${key.toLowerCase()}`;
      metadataFields[fieldName] = value;
      conditions.push(["eq", `$${fieldName}`, value]);
    }

    try {
      const presigned = await this.#presignPostFn(client, {
        Bucket: bucket,
        Key: input.objectKey,
        Expires: input.expiresInSeconds,
        Fields: {
          "Content-Type": input.contentType,
          ...metadataFields,
        },
        Conditions: conditions,
      });

      return {
        uploadMethod: "POST",
        uploadUrl: presigned.url,
        fields: presigned.fields,
        expiresInSeconds: input.expiresInSeconds,
      };
    } catch (error) {
      this.#logAndThrowStorageFailure(
        "Failed to create S3 presigned upload policy",
        input.objectKey,
        error,
      );
    }
  }

  async createPresignedGetUrl(
    input: PresignedGetUrlInput,
  ): Promise<PresignedGetUrlResult> {
    const objectKey = input.objectKey.trim();
    if (!objectKey || objectKey.includes("..") || objectKey.includes("\\")) {
      throw new FileValidationFailedException(
        "Requested object key is invalid.",
      );
    }

    if (
      !Number.isInteger(input.expiresInSeconds) ||
      input.expiresInSeconds < 1 ||
      input.expiresInSeconds > PRESIGNED_GET_MAX_EXPIRES_IN_SECONDS
    ) {
      throw new FileValidationFailedException(
        `Presigned download URL expiration must be between 1 and ${PRESIGNED_GET_MAX_EXPIRES_IN_SECONDS} seconds.`,
      );
    }

    const config = this.#resolveConfig();
    const client = this.#getOrCreateClient(config);
    const bucket = this.#resolveBucket(config, input.bucketKind);

    try {
      const command = new GetObjectCommand({
        Bucket: bucket,
        Key: objectKey,
        ...(input.responseContentDisposition
          ? { ResponseContentDisposition: input.responseContentDisposition }
          : {}),
      });

      const downloadUrl = await this.#presignGetFn(client, command, {
        expiresIn: input.expiresInSeconds,
      });

      return {
        downloadUrl,
        expiresInSeconds: input.expiresInSeconds,
      };
    } catch (error) {
      this.#logAndThrowStorageFailure(
        "Failed to create S3 presigned download URL",
        objectKey,
        error,
      );
    }
  }

  async headObject(
    bucketKind: StorageBucketKind,
    objectKey: string,
  ): Promise<StoredObjectMetadata | null> {
    const config = this.#resolveConfig();
    const client = this.#getOrCreateClient(config);
    const bucket = this.#resolveBucket(config, bucketKind);

    try {
      const result = await client.send(
        new HeadObjectCommand({
          Bucket: bucket,
          Key: objectKey,
        }),
      );

      return {
        contentLength:
          typeof result.ContentLength === "number" ? result.ContentLength : 0,
        contentType: result.ContentType,
        metadata: this.#normalizeMetadata(result.Metadata),
      };
    } catch (error) {
      if (this.#isNotFoundError(error)) {
        return null;
      }

      if (this.#isOpaqueHeadForbidden(error)) {
        return await this.#verifyMissingObjectAfterOpaqueHead403(
          client,
          bucket,
          objectKey,
        );
      }

      this.#logAndThrowStorageFailure(
        "Failed to inspect S3 object metadata",
        objectKey,
        error,
      );
    }
  }

  async readObjectBytes(
    bucketKind: StorageBucketKind,
    objectKey: string,
    maxBytes: number,
  ): Promise<Uint8Array | null> {
    const config = this.#resolveConfig();
    const client = this.#getOrCreateClient(config);
    const bucket = this.#resolveBucket(config, bucketKind);

    try {
      const result = await client.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: objectKey,
        }),
      );

      if (!result.Body) {
        return null;
      }

      return await this.#readBoundedBody(result.Body, maxBytes);
    } catch (error) {
      if (error instanceof FileValidationFailedException) {
        throw error;
      }
      if (
        this.#isNotFoundError(error) ||
        this.#isMissingListBucketAccessDenied(error)
      ) {
        return null;
      }

      this.#logAndThrowStorageFailure(
        "Failed to read S3 object bytes",
        objectKey,
        error,
      );
    }
  }

  async putObject(input: PutObjectInput): Promise<void> {
    const config = this.#resolveConfig();
    const client = this.#getOrCreateClient(config);
    const bucket = this.#resolveBucket(config, input.bucketKind);

    try {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: input.objectKey,
          Body: input.body,
          ContentType: input.contentType,
          ...(input.cacheControl ? { CacheControl: input.cacheControl } : {}),
          ...(input.metadata ? { Metadata: input.metadata } : {}),
        }),
      );
    } catch (error) {
      this.#logAndThrowStorageFailure(
        "Failed to upload object to S3",
        input.objectKey,
        error,
      );
    }
  }

  async deleteObject(
    bucketKind: StorageBucketKind,
    objectKey: string,
  ): Promise<void> {
    const config = this.#resolveConfig();
    const client = this.#getOrCreateClient(config);
    const bucket = this.#resolveBucket(config, bucketKind);

    try {
      await client.send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: objectKey,
        }),
      );
    } catch (error) {
      this.#logAndThrowStorageFailure(
        "Failed to delete S3 object",
        objectKey,
        error,
      );
    }
  }

  resolvePublicUrl(objectKey: string): string {
    const baseUrl = resolveStoragePublicBaseUrl(this.configService);
    return resolvePublicMediaUrl(objectKey, baseUrl) ?? objectKey;
  }

  #resolveConfig(): StorageConfig {
    try {
      return readValidatedStorageConfig(this.configService);
    } catch (error) {
      this.logger?.error("Object storage configuration error", {
        errorName: error instanceof Error ? error.name : "StorageConfigError",
        reason: error instanceof Error ? error.message : "Invalid configuration",
      });
      throw new StorageServiceUnavailableException();
    }
  }

  #getOrCreateClient(config: StorageConfig): S3Client {
    if (this.#client && this.#injectedClient) {
      return this.#client;
    }

    const clientKey = `${config.region}:${config.credentials?.accessKeyId ?? "iam-default"}`;
    if (this.#client && this.#cachedClientKey === clientKey) {
      return this.#client;
    }

    if (this.#client && this.#cachedClientKey !== null) {
      this.#client.destroy();
    }

    this.#client = new S3Client({
      region: config.region,
      ...(config.credentials ? { credentials: config.credentials } : {}),
    });
    this.#cachedClientKey = clientKey;
    return this.#client;
  }

  #resolveBucket(config: StorageConfig, bucketKind: StorageBucketKind): string {
    return bucketKind === "private"
      ? config.privateBucket
      : config.publicBucket;
  }

  #normalizeMetadata(
    metadata?: Record<string, string>,
  ): Record<string, string> {
    if (!metadata) {
      return {};
    }

    const normalized: Record<string, string> = {};
    for (const [key, value] of Object.entries(metadata)) {
      normalized[key.toLowerCase()] = value;
    }
    return normalized;
  }

  #isNotFoundError(error: unknown): boolean {
    if (!error || typeof error !== "object") {
      return false;
    }

    const record = error as {
      name?: string;
      Code?: string;
      $metadata?: { httpStatusCode?: number };
    };

    return (
      record.$metadata?.httpStatusCode === 404 ||
      record.name === "NotFound" ||
      record.name === "NoSuchKey" ||
      record.Code === "NoSuchKey"
    );
  }

  #isOpaqueHeadForbidden(error: unknown): boolean {
    if (!error || typeof error !== "object") {
      return false;
    }

    const record = error as {
      name?: string;
      Code?: string;
      $metadata?: { httpStatusCode?: number };
    };

    if (record.$metadata?.httpStatusCode !== 403) {
      return false;
    }

    if (record.Code && record.Code !== "403") {
      return false;
    }

    return (
      record.name === undefined ||
      record.name === "Unknown" ||
      record.name === "403" ||
      record.name === "Forbidden"
    );
  }

  #isMissingListBucketAccessDenied(error: unknown): boolean {
    if (!error || typeof error !== "object") {
      return false;
    }

    const record = error as {
      name?: string;
      Code?: string;
      message?: string;
      $metadata?: { httpStatusCode?: number };
    };

    const isAccessDenied =
      record.$metadata?.httpStatusCode === 403 &&
      (record.Code === "AccessDenied" || record.name === "AccessDenied");

    if (!isAccessDenied || typeof record.message !== "string") {
      return false;
    }

    return (
      /\bs3:ListBucket\b/i.test(record.message) &&
      /not authorized to perform/i.test(record.message) &&
      !/\bs3:GetObject\b/i.test(record.message) &&
      !/explicit deny/i.test(record.message)
    );
  }

  async #verifyMissingObjectAfterOpaqueHead403(
    client: S3Client,
    bucket: string,
    objectKey: string,
  ): Promise<null> {
    // HEAD returns an empty-body 403 without XML error details; probe GET 1 byte to distinguish missing ListBucket from genuine AccessDenied.
    try {
      const probe = await client.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: objectKey,
          Range: "bytes=0-0",
        }),
      );
      this.#destroyStreamSafely(probe.Body);
      this.#logAndThrowStorageFailure(
        "Unexpected S3 object availability after HeadObject 403",
        objectKey,
        new Error("HeadObject403GetObjectSucceeded"),
      );
    } catch (probeError) {
      if (probeError instanceof StorageServiceUnavailableException) {
        throw probeError;
      }
      if (
        this.#isNotFoundError(probeError) ||
        this.#isMissingListBucketAccessDenied(probeError)
      ) {
        return null;
      }

      this.#logAndThrowStorageFailure(
        "Failed to inspect S3 object metadata (AccessDenied)",
        objectKey,
        probeError,
      );
    }
  }

  async #readBoundedBody(
    body: unknown,
    maxBytes: number,
  ): Promise<Uint8Array> {
    if (this.#isAsyncIterable(body)) {
      const chunks: Buffer[] = [];
      let totalBytes = 0;

      for await (const rawChunk of body) {
        const chunk = Buffer.isBuffer(rawChunk)
          ? rawChunk
          : Buffer.from(rawChunk);
        totalBytes += chunk.byteLength;
        if (totalBytes > maxBytes) {
          this.#destroyStreamSafely(body);
          throw new FileValidationFailedException(
            "Uploaded file exceeds the maximum permitted size limit.",
          );
        }
        chunks.push(chunk);
      }

      return Buffer.concat(chunks, totalBytes);
    }

    if (
      body &&
      typeof body === "object" &&
      "transformToByteArray" in body &&
      typeof body.transformToByteArray === "function"
    ) {
      const bytes = await (
        body as { transformToByteArray(): Promise<Uint8Array> }
      ).transformToByteArray();
      if (bytes.byteLength > maxBytes) {
        throw new FileValidationFailedException(
          "Uploaded file exceeds the maximum permitted size limit.",
        );
      }
      return bytes;
    }

    throw new StorageServiceUnavailableException();
  }

  #isAsyncIterable(value: unknown): value is AsyncIterable<Uint8Array> {
    return (
      value !== null &&
      typeof value === "object" &&
      Symbol.asyncIterator in value &&
      typeof value[Symbol.asyncIterator] === "function"
    );
  }

  #destroyStreamSafely(body: unknown): void {
    if (
      body &&
      typeof body === "object" &&
      "destroy" in body &&
      typeof body.destroy === "function"
    ) {
      (body as { destroy: () => void }).destroy();
    }
  }

  #logAndThrowStorageFailure(
    message: string,
    objectKey: string,
    error: unknown,
  ): never {
    this.logger?.error(message, {
      objectKey,
      errorName: error instanceof Error ? error.name : "UnknownStorageError",
    });
    throw new StorageServiceUnavailableException();
  }
}
