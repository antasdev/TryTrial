import type { S3Client } from "@aws-sdk/client-s3";
import { ConfigService } from "@nestjs/config";
import { Readable } from "node:stream";
import type { IAppLogger } from "../../application/interfaces/app-logger.interface";
import {
  FileValidationFailedException,
  StorageServiceUnavailableException,
} from "../../domain/exceptions/domain.exception";
import { S3FileStorageService } from "./s3-file-storage.service";

describe("S3FileStorageService", () => {
  let mockClient: { send: jest.Mock; destroy: jest.Mock };
  let presignPostFn: jest.Mock;
  let presignGetFn: jest.Mock;
  let logger: jest.Mocked<IAppLogger>;
  let configValues: Record<string, string | undefined>;
  let service: S3FileStorageService;

  beforeEach(() => {
    configValues = {
      STORAGE_REGION: "us-east-1",
      STORAGE_ACCESS_KEY_ID: "AKIA_TEST_KEY",
      STORAGE_SECRET_ACCESS_KEY: "test-secret-access-key",
      STORAGE_PUBLIC_BUCKET: "trytrial-dev-public",
      STORAGE_PRIVATE_BUCKET: "trytrial-dev-private",
      STORAGE_PUBLIC_BASE_URL: "https://cdn.trytrial.dev/",
    };

    mockClient = {
      send: jest.fn(),
      destroy: jest.fn(),
    };

    presignPostFn = jest.fn().mockResolvedValue({
      url: "https://trytrial-dev-public.s3.us-east-1.amazonaws.com",
      fields: {
        key: "public/users/u1/obj.webp",
        "Content-Type": "image/webp",
        Policy: "encoded-policy",
      },
    });

    presignGetFn = jest
      .fn()
      .mockResolvedValue(
        "https://trytrial-dev-private.s3.us-east-1.amazonaws.com/private/manager-proofs/u1/doc.pdf?X-Amz-Expires=300",
      );

    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    const configService = {
      get: jest.fn((key: string) => configValues[key]),
    } as unknown as ConfigService;

    service = new S3FileStorageService(
      configService,
      logger,
      presignPostFn,
      mockClient as unknown as S3Client,
      presignGetFn,
    );
  });

  it("creates a presigned POST policy with content-type, size range, and metadata conditions", async () => {
    const result = await service.createPresignedPostUpload({
      bucketKind: "public",
      objectKey: "public/users/u1/obj.webp",
      contentType: "image/webp",
      maxFileSizeBytes: 5_242_880,
      expiresInSeconds: 300,
      metadata: {
        "owner-id": "u1",
        purpose: "USER_PROFILE_IMAGE",
      },
    });

    expect(presignPostFn).toHaveBeenCalledWith(mockClient, {
      Bucket: "trytrial-dev-public",
      Key: "public/users/u1/obj.webp",
      Expires: 300,
      Fields: {
        "Content-Type": "image/webp",
        "x-amz-meta-owner-id": "u1",
        "x-amz-meta-purpose": "USER_PROFILE_IMAGE",
      },
      Conditions: [
        ["eq", "$Content-Type", "image/webp"],
        ["content-length-range", 1, 5_242_880],
        ["eq", "$x-amz-meta-owner-id", "u1"],
        ["eq", "$x-amz-meta-purpose", "USER_PROFILE_IMAGE"],
      ],
    });
    expect(result).toEqual({
      uploadMethod: "POST",
      uploadUrl: "https://trytrial-dev-public.s3.us-east-1.amazonaws.com",
      fields: {
        key: "public/users/u1/obj.webp",
        "Content-Type": "image/webp",
        Policy: "encoded-policy",
      },
      expiresInSeconds: 300,
    });
  });

  it("reads headObject metadata (lowercased) and returns null for 404/NotFound", async () => {
    mockClient.send.mockResolvedValueOnce({
      ContentLength: 2048,
      ContentType: "image/png",
      Metadata: {
        "Owner-Id": "u1",
        Purpose: "USER_PROFILE_IMAGE",
      },
    });

    const found = await service.headObject("public", "public/users/u1/a.png");
    expect(found).toEqual({
      contentLength: 2048,
      contentType: "image/png",
      metadata: {
        "owner-id": "u1",
        purpose: "USER_PROFILE_IMAGE",
      },
    });

    mockClient.send.mockRejectedValueOnce({
      name: "NotFound",
      $metadata: { httpStatusCode: 404 },
    });

    await expect(
      service.headObject("public", "public/users/u1/missing.png"),
    ).resolves.toBeNull();
    expect(mockClient.send).toHaveBeenCalledTimes(2);
  });

  it("treats HeadObject opaque 403 as missing object ONLY when GET probe confirms s3:ListBucket absence", async () => {
    mockClient.send
      .mockRejectedValueOnce({
        name: "Unknown",
        $metadata: { httpStatusCode: 403 },
      })
      .mockRejectedValueOnce({
        name: "AccessDenied",
        Code: "AccessDenied",
        $metadata: { httpStatusCode: 403 },
        message:
          'User: arn:aws:iam::536809368416:user/trytrial-dev-backend is not authorized to perform: s3:ListBucket on resource: "arn:aws:s3:::trytrial-dev-private" because no identity-based policy allows the s3:ListBucket action',
      });

    await expect(
      service.headObject("private", "staging/users/u1/missing.png"),
    ).resolves.toBeNull();
    expect(mockClient.send).toHaveBeenCalledTimes(2);
  });

  it("preserves genuine AccessDenied and permission errors as StorageServiceUnavailableException", async () => {
    // Case 1: HeadObject throws explicit AccessDenied directly
    mockClient.send.mockRejectedValueOnce({
      name: "AccessDenied",
      Code: "AccessDenied",
      $metadata: { httpStatusCode: 403 },
      message: "Access Denied",
    });

    await expect(
      service.headObject("private", "staging/users/u1/forbidden.png"),
    ).rejects.toBeInstanceOf(StorageServiceUnavailableException);

    // Case 2: HeadObject throws opaque 403, GET probe reveals s3:GetObject denial (genuine AccessDenied)
    mockClient.send
      .mockRejectedValueOnce({
        name: "Unknown",
        $metadata: { httpStatusCode: 403 },
      })
      .mockRejectedValueOnce({
        name: "AccessDenied",
        Code: "AccessDenied",
        $metadata: { httpStatusCode: 403 },
        message:
          'User: arn:aws:iam::536809368416:user/trytrial-dev-backend is not authorized to perform: s3:GetObject on resource: "arn:aws:s3:::trytrial-dev-private/other/secret.png"',
      });

    await expect(
      service.headObject("private", "other/secret.png"),
    ).rejects.toBeInstanceOf(StorageServiceUnavailableException);

    // Case 3: HeadObject throws opaque 403, GET probe reveals generic explicit deny without s3:ListBucket
    mockClient.send
      .mockRejectedValueOnce({
        name: "403",
        $metadata: { httpStatusCode: 403 },
      })
      .mockRejectedValueOnce({
        name: "AccessDenied",
        Code: "AccessDenied",
        $metadata: { httpStatusCode: 403 },
        message: "Access Denied by explicit deny in resource-based policy",
      });

    await expect(
      service.headObject("private", "staging/users/u1/denied.png"),
    ).rejects.toBeInstanceOf(StorageServiceUnavailableException);

    // Case 4: readObjectBytes returns null on missing s3:ListBucket 403, but throws on genuine s3:GetObject AccessDenied
    mockClient.send.mockRejectedValueOnce({
      name: "AccessDenied",
      Code: "AccessDenied",
      $metadata: { httpStatusCode: 403 },
      message:
        "User is not authorized to perform: s3:ListBucket because no identity-based policy allows the s3:ListBucket action",
    });
    await expect(
      service.readObjectBytes("private", "staging/users/u1/missing.png", 1024),
    ).resolves.toBeNull();

    mockClient.send.mockRejectedValueOnce({
      name: "AccessDenied",
      Code: "AccessDenied",
      $metadata: { httpStatusCode: 403 },
      message: "User is not authorized to perform: s3:GetObject on resource",
    });
    await expect(
      service.readObjectBytes("private", "other/secret.png", 1024),
    ).rejects.toBeInstanceOf(StorageServiceUnavailableException);
  });

  it("streams bounded object bytes and rejects payloads exceeding maxBytes", async () => {
    mockClient.send.mockResolvedValueOnce({
      Body: Readable.from([Buffer.from([1, 2]), Buffer.from([3, 4])]),
    });

    const bytes = await service.readObjectBytes("public", "key-1", 10);
    expect(Buffer.from(bytes ?? [])).toEqual(Buffer.from([1, 2, 3, 4]));

    mockClient.send.mockResolvedValueOnce({
      Body: Readable.from([Buffer.alloc(6), Buffer.alloc(6)]),
    });

    await expect(
      service.readObjectBytes("public", "key-too-large", 10),
    ).rejects.toBeInstanceOf(FileValidationFailedException);
  });

  it("deletes objects from the requested bucket and resolves normalized public URLs", async () => {
    mockClient.send.mockResolvedValueOnce({});

    await service.deleteObject("private", "private/proofs/1.pdf");
    const sentCommands = mockClient.send.mock.calls as Array<
      [{ input: { Bucket: string; Key: string } }]
    >;
    expect(sentCommands[0]?.[0].input).toEqual({
      Bucket: "trytrial-dev-private",
      Key: "private/proofs/1.pdf",
    });

    expect(service.resolvePublicUrl("/public/users/u1/avatar.webp")).toBe(
      "https://cdn.trytrial.dev/public/users/u1/avatar.webp",
    );

    mockClient.send.mockResolvedValueOnce({});
    await service.putObject({
      bucketKind: "public",
      objectKey: "public/users/u1/final.webp",
      body: Uint8Array.from([1, 2, 3]),
      contentType: "image/webp",
      cacheControl: "public, max-age=31536000, immutable",
      metadata: { "owner-id": "u1", purpose: "USER_PROFILE_IMAGE" },
    });
    expect(sentCommands[1]?.[0].input).toMatchObject({
      Bucket: "trytrial-dev-public",
      Key: "public/users/u1/final.webp",
      ContentType: "image/webp",
      CacheControl: "public, max-age=31536000, immutable",
    });
  });

  it("destroys oversized stream and fails closed when STORAGE_PRIVATE_BUCKET is missing", async () => {
    const oversizedStream = Readable.from([Buffer.alloc(6), Buffer.alloc(6)]);
    const destroySpy = jest.spyOn(oversizedStream, "destroy");
    mockClient.send.mockResolvedValueOnce({ Body: oversizedStream });

    await expect(
      service.readObjectBytes("private", "staging/users/u1/big.jpg", 10),
    ).rejects.toBeInstanceOf(FileValidationFailedException);
    expect(destroySpy).toHaveBeenCalled();

    delete configValues.STORAGE_PRIVATE_BUCKET;
    await expect(
      service.headObject("private", "staging/users/u1/a.png"),
    ).rejects.toBeInstanceOf(StorageServiceUnavailableException);
  });

  it("maps AWS failures and invalid configuration to StorageServiceUnavailableException without leaking secrets", async () => {
    mockClient.send.mockRejectedValueOnce(new Error("AWS networking failure"));

    await expect(
      service.deleteObject("public", "public/users/u1/avatar.webp"),
    ).rejects.toBeInstanceOf(StorageServiceUnavailableException);
    expect(logger.error).toHaveBeenCalledTimes(1);

    configValues.STORAGE_SECRET_ACCESS_KEY = undefined;
    await expect(
      service.headObject("public", "public/users/u1/avatar.webp"),
    ).rejects.toBeInstanceOf(StorageServiceUnavailableException);
  });

  it("creates short-lived presigned GET URLs for private objects and rejects invalid keys or >300s expirations", async () => {
    const result = await service.createPresignedGetUrl({
      bucketKind: "private",
      objectKey: "private/manager-proofs/u1/doc.pdf",
      expiresInSeconds: 300,
      responseContentDisposition: "inline",
    });

    expect(presignGetFn).toHaveBeenCalledWith(
      mockClient,
      expect.objectContaining({
        input: {
          Bucket: "trytrial-dev-private",
          Key: "private/manager-proofs/u1/doc.pdf",
          ResponseContentDisposition: "inline",
        },
      }),
      { expiresIn: 300 },
    );
    expect(result).toEqual({
      downloadUrl:
        "https://trytrial-dev-private.s3.us-east-1.amazonaws.com/private/manager-proofs/u1/doc.pdf?X-Amz-Expires=300",
      expiresInSeconds: 300,
    });

    await expect(
      service.createPresignedGetUrl({
        bucketKind: "private",
        objectKey: "private/manager-proofs/u1/doc.pdf",
        expiresInSeconds: 301,
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);

    await expect(
      service.createPresignedGetUrl({
        bucketKind: "private",
        objectKey: "private/manager-proofs/../secret.pdf",
        expiresInSeconds: 120,
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);

    presignGetFn.mockRejectedValueOnce(new Error("AWS signing failed"));
    await expect(
      service.createPresignedGetUrl({
        bucketKind: "private",
        objectKey: "private/manager-proofs/u1/doc.pdf",
        expiresInSeconds: 120,
      }),
    ).rejects.toBeInstanceOf(StorageServiceUnavailableException);
  });

  it("destroys the S3Client on module destroy", () => {
    service.onModuleDestroy();
    expect(mockClient.destroy).toHaveBeenCalledTimes(1);
  });
});
