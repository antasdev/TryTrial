import { ConfigService } from "@nestjs/config";
import { readValidatedStorageConfig } from "./storage-config.util";

describe("readValidatedStorageConfig", () => {
  const createConfig = (
    values: Record<string, string | undefined>,
  ): ConfigService =>
    ({
      get: (key: string) => values[key],
    }) as unknown as ConfigService;

  it("reads valid separated public and private bucket configuration", () => {
    const config = readValidatedStorageConfig(
      createConfig({
        NODE_ENV: "production",
        STORAGE_REGION: "us-east-1",
        STORAGE_PUBLIC_BUCKET: "trytrial-prod-public",
        STORAGE_PRIVATE_BUCKET: "trytrial-prod-private",
        STORAGE_PUBLIC_BASE_URL: "https://cdn.trytrial.com/",
      }),
    );

    expect(config).toEqual({
      region: "us-east-1",
      publicBucket: "trytrial-prod-public",
      privateBucket: "trytrial-prod-private",
      publicBaseUrl: "https://cdn.trytrial.com",
    });
  });

  it("fails closed when STORAGE_PRIVATE_BUCKET is missing instead of falling back to public bucket", () => {
    expect(() =>
      readValidatedStorageConfig(
        createConfig({
          NODE_ENV: "development",
          STORAGE_REGION: "us-east-1",
          STORAGE_PUBLIC_BUCKET: "trytrial-dev-public",
        }),
      ),
    ).toThrow("STORAGE_PRIVATE_BUCKET environment variable is required.");
  });

  it("rejects identical public and private buckets in production", () => {
    expect(() =>
      readValidatedStorageConfig(
        createConfig({
          NODE_ENV: "production",
          STORAGE_REGION: "us-east-1",
          STORAGE_PUBLIC_BUCKET: "same-bucket",
          STORAGE_PRIVATE_BUCKET: "same-bucket",
        }),
      ),
    ).toThrow(
      "STORAGE_PRIVATE_BUCKET and STORAGE_PUBLIC_BUCKET must be distinct in production.",
    );
  });

  it("rejects partial AWS credentials and missing required region/bucket", () => {
    expect(() =>
      readValidatedStorageConfig(
        createConfig({
          STORAGE_PUBLIC_BUCKET: "trytrial-dev-public",
          STORAGE_PRIVATE_BUCKET: "trytrial-dev-private",
        }),
      ),
    ).toThrow("STORAGE_REGION environment variable is required.");

    expect(() =>
      readValidatedStorageConfig(
        createConfig({
          STORAGE_REGION: "us-east-1",
          STORAGE_PUBLIC_BUCKET: "trytrial-dev-public",
          STORAGE_PRIVATE_BUCKET: "trytrial-dev-private",
          STORAGE_ACCESS_KEY_ID: "AKIA_ONLY_ONE",
        }),
      ),
    ).toThrow(
      "Both STORAGE_ACCESS_KEY_ID and STORAGE_SECRET_ACCESS_KEY must be configured together.",
    );
  });
});
