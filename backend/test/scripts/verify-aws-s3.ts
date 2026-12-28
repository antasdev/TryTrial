import { S3Client } from "@aws-sdk/client-s3";
import { GetCallerIdentityCommand, STSClient } from "@aws-sdk/client-sts";
import type { ConfigService } from "@nestjs/config";
import * as dotenv from "dotenv";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { IAppLogger } from "../../src/application/interfaces/app-logger.interface";
import { S3FileStorageService } from "../../src/infrastructure/storage/s3-file-storage.service";
import { readValidatedStorageConfig } from "../../src/infrastructure/storage/storage-config.util";

interface StepResult {
  step: string;
  status: "PASS" | "FAIL";
  details: string;
}

function loadEnvFromRuntimeFile(): { envFile: string; loadedKeys: string[] } {
  const runtimeEnv = (process.env.NODE_ENV ?? "development").trim();
  const envFileName =
    runtimeEnv === "production" ? ".env" : `.env.${runtimeEnv}`;
  const backendRoot = path.resolve(__dirname, "../..");
  const envFilePath = path.resolve(backendRoot, envFileName);

  if (!fs.existsSync(envFilePath)) {
    throw new Error(`Expected environment file was not found: ${envFileName}`);
  }

  const parsed = dotenv.parse(fs.readFileSync(envFilePath, "utf8"));
  for (const [key, value] of Object.entries(parsed)) {
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }

  return { envFile: envFileName, loadedKeys: Object.keys(parsed) };
}

function extractAwsErrorSummary(error: unknown): string {
  if (!error || typeof error !== "object") {
    return String(error);
  }
  const record = error as {
    name?: string;
    Code?: string;
    message?: string;
    $metadata?: { httpStatusCode?: number };
  };
  const code = record.Code ?? record.name ?? "UnknownAwsError";
  const http = record.$metadata?.httpStatusCode;
  return http ? `${code} (HTTP ${http}): ${record.message ?? ""}` : `${code}: ${record.message ?? ""}`;
}

async function main(): Promise<void> {
  const results: StepResult[] = [];
  const { envFile } = loadEnvFromRuntimeFile();

  const configService = {
    get: <T = string>(key: string): T | undefined =>
      process.env[key] as T | undefined,
  } as unknown as ConfigService;

  const capturedErrors: Array<{ message: string; errorName?: string }> = [];
  const logger: IAppLogger = {
    info: () => undefined,
    warn: () => undefined,
    error: (message, context) => {
      capturedErrors.push({
        message,
        errorName:
          typeof context?.errorName === "string"
            ? context.errorName
            : undefined,
      });
    },
  };

  let storageConfig: ReturnType<typeof readValidatedStorageConfig>;
  try {
    storageConfig = readValidatedStorageConfig(configService);
    results.push({
      step: "Load & Validate Storage Config",
      status: "PASS",
      details: `envFile=${envFile}, region=${storageConfig.region}, privateBucket=${storageConfig.privateBucket}, publicBucket=${storageConfig.publicBucket}, explicitCredentials=${Boolean(storageConfig.credentials)}`,
    });
  } catch (error) {
    results.push({
      step: "Load & Validate Storage Config",
      status: "FAIL",
      details: error instanceof Error ? error.message : String(error),
    });
    printReport(results);
    process.exitCode = 1;
    return;
  }

  // Verify STS Caller Identity
  const stsClient = new STSClient({
    region: storageConfig.region,
    ...(storageConfig.credentials
      ? { credentials: storageConfig.credentials }
      : {}),
  });

  try {
    const identity = await stsClient.send(new GetCallerIdentityCommand({}));
    results.push({
      step: "STS GetCallerIdentity",
      status: "PASS",
      details: `account=${identity.Account ?? "unknown"}, arn=${identity.Arn ?? "unknown"}`,
    });
  } catch (error) {
    results.push({
      step: "STS GetCallerIdentity",
      status: "FAIL",
      details: extractAwsErrorSummary(error),
    });
  } finally {
    stsClient.destroy();
  }

  // Reuse production S3FileStorageService + S3Client
  const s3Client = new S3Client({
    region: storageConfig.region,
    ...(storageConfig.credentials
      ? { credentials: storageConfig.credentials }
      : {}),
  });
  const s3Service = new S3FileStorageService(
    configService,
    logger,
    undefined,
    s3Client,
  );

  const syntheticUserId = randomUUID();
  const runId = randomUUID();
  const privateStagingKey = `staging/users/${syntheticUserId}/connectivity-check-${runId}.txt`;
  const publicObjectKey = `public/users/${syntheticUserId}/connectivity-check-${runId}.txt`;
  const payloadText = `trytrial-s3-connectivity-${runId}`;
  const payloadBytes = Buffer.from(payloadText, "utf8");

  let privateUploaded = false;
  let publicUploaded = false;

  let privateDeleted = false;
  try {
    await s3Service.deleteObject(
      "private",
      "staging/users/992e235b-4720-44f0-a4f4-3c9ce0d7980f/connectivity-check-b134d5af-08e8-44b9-a04f-8927e6e7ec13.txt",
    );
  } catch {
    // Ignore prior run cleanup probe error
  }

  // 1. Private staging bucket verification (PutObject, HeadObject/GetObject, GetObject body, DeleteObject)
  try {
    try {
      const presign = await s3Service.createPresignedPostUpload({
        bucketKind: "private",
        objectKey: privateStagingKey,
        contentType: "text/plain",
        maxFileSizeBytes: 1024,
        expiresInSeconds: 60,
        metadata: {
          "owner-id": syntheticUserId,
          purpose: "USER_PROFILE_IMAGE",
        },
      });
      const hasPolicy = Boolean(presign.fields.Policy && presign.fields["X-Amz-Signature"]);
      results.push({
        step: "Private Bucket: Presigned POST generation",
        status: hasPolicy ? "PASS" : "FAIL",
        details: `key=${privateStagingKey}, method=${presign.uploadMethod}, hasSignedFields=${hasPolicy}`,
      });
    } catch (error) {
      const lastErr = capturedErrors.at(-1)?.errorName;
      results.push({
        step: "Private Bucket: Presigned POST generation",
        status: "FAIL",
        details: `${extractAwsErrorSummary(error)}${lastErr ? ` [sdkError=${lastErr}]` : ""}`,
      });
    }

    try {
      await s3Service.putObject({
        bucketKind: "private",
        objectKey: privateStagingKey,
        body: payloadBytes,
        contentType: "text/plain",
        metadata: {
          "owner-id": syntheticUserId,
          purpose: "USER_PROFILE_IMAGE",
        },
      });
      privateUploaded = true;
      results.push({
        step: "Private Bucket: PutObject",
        status: "PASS",
        details: `key=${privateStagingKey}, bytes=${payloadBytes.byteLength}`,
      });
    } catch (error) {
      const lastErr = capturedErrors.at(-1)?.errorName;
      results.push({
        step: "Private Bucket: PutObject",
        status: "FAIL",
        details: `${extractAwsErrorSummary(error)}${lastErr ? ` [sdkError=${lastErr}]` : ""}`,
      });
    }

    if (privateUploaded) {
      try {
        const head = await s3Service.headObject("private", privateStagingKey);
        const headOk =
          head !== null &&
          head.contentLength === payloadBytes.byteLength &&
          head.metadata["owner-id"] === syntheticUserId;
        results.push({
          step: "Private Bucket: HeadObject (via s3:GetObject)",
          status: headOk ? "PASS" : "FAIL",
          details: `found=${head !== null}, contentLength=${head?.contentLength ?? 0}, metadataOwnerMatch=${head?.metadata["owner-id"] === syntheticUserId}`,
        });
      } catch (error) {
        const lastErr = capturedErrors.at(-1)?.errorName;
        results.push({
          step: "Private Bucket: HeadObject (via s3:GetObject)",
          status: "FAIL",
          details: `${extractAwsErrorSummary(error)}${lastErr ? ` [sdkError=${lastErr}]` : ""}`,
        });
      }

      try {
        const readBack = await s3Service.readObjectBytes(
          "private",
          privateStagingKey,
          1024,
        );
        const contentMatched =
          readBack !== null && Buffer.from(readBack).toString("utf8") === payloadText;
        results.push({
          step: "Private Bucket: GetObject (readObjectBytes)",
          status: contentMatched ? "PASS" : "FAIL",
          details: `bytesRead=${readBack?.byteLength ?? 0}, contentMatched=${contentMatched}`,
        });
      } catch (error) {
        const lastErr = capturedErrors.at(-1)?.errorName;
        results.push({
          step: "Private Bucket: GetObject (readObjectBytes)",
          status: "FAIL",
          details: `${extractAwsErrorSummary(error)}${lastErr ? ` [sdkError=${lastErr}]` : ""}`,
        });
      }
    }
  } finally {
    if (privateUploaded) {
      try {
        await s3Service.deleteObject("private", privateStagingKey);
        privateDeleted = true;
        results.push({
          step: "Private Bucket: DeleteObject",
          status: "PASS",
          details: `key=${privateStagingKey}, deleted=true`,
        });
      } catch (error) {
        const lastErr = capturedErrors.at(-1)?.errorName;
        results.push({
          step: "Private Bucket: DeleteObject",
          status: "FAIL",
          details: `${extractAwsErrorSummary(error)}${lastErr ? ` [sdkError=${lastErr}]` : ""}`,
        });
      }

      if (privateDeleted) {
        try {
          const postDeleteHead = await s3Service.headObject(
            "private",
            privateStagingKey,
          );
          const isConfirmedAbsent = postDeleteHead === null;
          results.push({
            step: "Private Bucket: Post-Delete Cleanup Verify (headObject returns null)",
            status: isConfirmedAbsent ? "PASS" : "FAIL",
            details: `key=${privateStagingKey}, headObjectReturnedNull=${isConfirmedAbsent}`,
          });
        } catch (error) {
          const lastErr = capturedErrors.at(-1)?.errorName;
          results.push({
            step: "Private Bucket: Post-Delete Cleanup Verify (headObject returns null)",
            status: "FAIL",
            details: `${extractAwsErrorSummary(error)}${lastErr ? ` [sdkError=${lastErr}]` : ""}`,
          });
        }
      }
    }
  }

  // 2. Public profile-image bucket verification (PutObject & DeleteObject only; do not assume ListBucket/HeadBucket/GetObject)
  try {
    try {
      await s3Service.putObject({
        bucketKind: "public",
        objectKey: publicObjectKey,
        body: payloadBytes,
        contentType: "text/plain",
        cacheControl: "no-store",
        metadata: {
          "owner-id": syntheticUserId,
          purpose: "USER_PROFILE_IMAGE",
        },
      });
      publicUploaded = true;
      results.push({
        step: "Public Bucket: PutObject",
        status: "PASS",
        details: `key=${publicObjectKey}, bytes=${payloadBytes.byteLength}`,
      });
    } catch (error) {
      const lastErr = capturedErrors.at(-1)?.errorName;
      results.push({
        step: "Public Bucket: PutObject",
        status: "FAIL",
        details: `${extractAwsErrorSummary(error)}${lastErr ? ` [sdkError=${lastErr}]` : ""}`,
      });
    }
  } finally {
    if (publicUploaded) {
      try {
        await s3Service.deleteObject("public", publicObjectKey);
        results.push({
          step: "Public Bucket: DeleteObject cleanup",
          status: "PASS",
          details: `key=${publicObjectKey}, deleteSucceeded=true`,
        });
      } catch (error) {
        const lastErr = capturedErrors.at(-1)?.errorName;
        results.push({
          step: "Public Bucket: DeleteObject cleanup",
          status: "FAIL",
          details: `${extractAwsErrorSummary(error)}${lastErr ? ` [sdkError=${lastErr}]` : ""}`,
        });
      }
    }
  }

  s3Service.onModuleDestroy();
  printReport(results);

  if (results.some((item) => item.status === "FAIL")) {
    process.exitCode = 1;
  }
}

function printReport(results: StepResult[]): void {
  console.log("=== TryTrial AWS S3 Connectivity Verification ===");
  for (const item of results) {
    console.log(`[${item.status}] ${item.step} :: ${item.details}`);
  }
}

void main();
