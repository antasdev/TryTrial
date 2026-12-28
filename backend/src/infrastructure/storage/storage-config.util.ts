import type { ConfigService } from "@nestjs/config";

export interface StorageConfig {
  region: string;
  publicBucket: string;
  privateBucket: string;
  publicBaseUrl: string;
  credentials?: {
    accessKeyId: string;
    secretAccessKey: string;
  };
}

function readOptionalEnv(
  configService: ConfigService | undefined,
  key: string,
): string | undefined {
  const value = configService?.get<string>(key);
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function resolveStoragePublicBaseUrl(
  configService?: ConfigService,
): string | null {
  const explicitBaseUrl = readOptionalEnv(
    configService,
    "STORAGE_PUBLIC_BASE_URL",
  );
  if (explicitBaseUrl) {
    return explicitBaseUrl.replace(/\/+$/, "");
  }

  const publicBucket = readOptionalEnv(configService, "STORAGE_PUBLIC_BUCKET");
  const region = readOptionalEnv(configService, "STORAGE_REGION");
  if (publicBucket && region) {
    return `https://${publicBucket}.s3.${region}.amazonaws.com`;
  }

  return null;
}

export function readValidatedStorageConfig(
  configService?: ConfigService,
): StorageConfig {
  const region = readOptionalEnv(configService, "STORAGE_REGION");
  if (!region) {
    throw new Error("STORAGE_REGION environment variable is required.");
  }

  const publicBucket = readOptionalEnv(configService, "STORAGE_PUBLIC_BUCKET");
  if (!publicBucket) {
    throw new Error("STORAGE_PUBLIC_BUCKET environment variable is required.");
  }

  const privateBucket = readOptionalEnv(
    configService,
    "STORAGE_PRIVATE_BUCKET",
  );
  if (!privateBucket) {
    throw new Error("STORAGE_PRIVATE_BUCKET environment variable is required.");
  }

  const nodeEnv = readOptionalEnv(configService, "NODE_ENV");
  if (nodeEnv === "production" && privateBucket === publicBucket) {
    throw new Error(
      "STORAGE_PRIVATE_BUCKET and STORAGE_PUBLIC_BUCKET must be distinct in production.",
    );
  }

  const accessKeyId = readOptionalEnv(configService, "STORAGE_ACCESS_KEY_ID");
  const secretAccessKey = readOptionalEnv(
    configService,
    "STORAGE_SECRET_ACCESS_KEY",
  );

  if ((accessKeyId && !secretAccessKey) || (!accessKeyId && secretAccessKey)) {
    throw new Error(
      "Both STORAGE_ACCESS_KEY_ID and STORAGE_SECRET_ACCESS_KEY must be configured together.",
    );
  }

  const publicBaseUrl =
    resolveStoragePublicBaseUrl(configService) ??
    `https://${publicBucket}.s3.${region}.amazonaws.com`;

  return {
    region,
    publicBucket,
    privateBucket,
    publicBaseUrl,
    ...(accessKeyId && secretAccessKey
      ? {
          credentials: {
            accessKeyId,
            secretAccessKey,
          },
        }
      : {}),
  };
}
