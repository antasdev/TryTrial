import type { ConfigService } from "@nestjs/config";
import type { RedisOptions } from "bullmq";

export const BULLMQ_DEFAULT_PREFIX = "trytrial:bull";
export const BULLMQ_CONNECT_TIMEOUT_MS = 10_000;
export const BULLMQ_MAX_RECONNECT_DELAY_MS = 5_000;
export const BULLMQ_QUEUE_CONFIG_OPTIONS = Symbol(
  "BULLMQ_QUEUE_CONFIG_OPTIONS",
);

const APPROVED_LOCAL_REDIS_HOSTS = new Set(["127.0.0.1", "localhost"]);
const ERROR_URL_CREDENTIAL_PATTERN = /rediss?:\/\/[^\s@]+@/gi;
const ERROR_QUERY_SECRET_PATTERN = /(password|token|secret)=[^\s&]+/gi;

export interface BullmqModuleOverrides {
  enabled?: boolean;
  prefix?: string;
}

export interface BullmqResolvedConfig {
  enabled: boolean;
  prefix: string;
  source: "BULLMQ_REDIS_URL" | "REDIS_TEST_URL" | "DISABLED";
  connectionOptions: RedisOptions | null;
}

export function sanitizeBullmqErrorMessage(error: unknown): {
  errorName: string;
  message: string;
} {
  const errorName = error instanceof Error ? error.name : "UnknownError";
  const rawMessage =
    error instanceof Error ? error.message : "Unexpected BullMQ Redis error";

  const sanitized = rawMessage
    .replace(ERROR_URL_CREDENTIAL_PATTERN, "rediss://[REDACTED]@")
    .replace(ERROR_QUERY_SECRET_PATTERN, "$1=[REDACTED]");

  return { errorName, message: sanitized };
}

function canonicalHostForIsolation(hostname: string): string {
  return APPROVED_LOCAL_REDIS_HOSTS.has(hostname) ? "localhost" : hostname;
}

function parseRedisDbIndex(pathname: string): number | undefined {
  const trimmed = pathname.replace(/^\/+/, "").trim();
  if (!trimmed) {
    return undefined;
  }

  if (!/^\d+$/.test(trimmed)) {
    throw new Error("BullMQ Redis URL database index must be a valid integer.");
  }

  return Number.parseInt(trimmed, 10);
}

/**
 * Parses a validated Redis URL into BullMQ-compatible `ConnectionOptions`
 * (`maxRetriesPerRequest: null`, no `keyPrefix`, TLS for `rediss://`).
 */
export function parseBullmqRedisUrlToConnectionOptions(
  rawUrl: string,
  options: { requireTlsForRemote: boolean },
): RedisOptions {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("BullMQ Redis URL is not a valid URL.");
  }

  if (parsed.protocol !== "rediss:" && parsed.protocol !== "redis:") {
    throw new Error("BullMQ Redis URL must use rediss:// or redis://.");
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    throw new Error("BullMQ Redis URL must include a hostname.");
  }

  if (
    options.requireTlsForRemote &&
    parsed.protocol === "redis:" &&
    !APPROVED_LOCAL_REDIS_HOSTS.has(hostname)
  ) {
    throw new Error(
      "Plain redis:// BullMQ URL is permitted only for approved localhost addresses (127.0.0.1 or localhost). Use rediss:// for remote Redis instances.",
    );
  }

  const port = parsed.port ? Number.parseInt(parsed.port, 10) : 6379;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("BullMQ Redis URL port must be between 1 and 65535.");
  }

  const db = parseRedisDbIndex(parsed.pathname);
  const username = parsed.username
    ? decodeURIComponent(parsed.username)
    : undefined;
  const password = parsed.password
    ? decodeURIComponent(parsed.password)
    : undefined;

  return {
    host: hostname,
    port,
    ...(username !== undefined ? { username } : {}),
    ...(password !== undefined ? { password } : {}),
    ...(db !== undefined ? { db } : {}),
    ...(parsed.protocol === "rediss:" ? { tls: { servername: hostname } } : {}),
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    connectTimeout: BULLMQ_CONNECT_TIMEOUT_MS,
    retryStrategy: (times: number): number =>
      Math.min(times * 250, BULLMQ_MAX_RECONNECT_DELAY_MS),
  };
}

/**
 * Resolves dedicated BullMQ Redis connection configuration without falling back
 * to `REDIS_URL`. Uses `REDIS_TEST_URL` in test mode and `BULLMQ_REDIS_URL`
 * otherwise.
 */
export function resolveBullmqConfig(
  configService: ConfigService,
  overrides?: BullmqModuleOverrides,
): BullmqResolvedConfig {
  const nodeEnv = configService.get<string>("NODE_ENV")?.trim() || "development";
  const prefix = overrides?.prefix?.trim() || BULLMQ_DEFAULT_PREFIX;
  const enabledFlag = configService.get<string>("BULLMQ_ENABLED")?.trim();

  if (overrides?.enabled === false || enabledFlag === "false") {
    return {
      enabled: false,
      prefix,
      source: "DISABLED",
      connectionOptions: null,
    };
  }

  const bullmqRedisUrl = configService
    .get<string>("BULLMQ_REDIS_URL")
    ?.trim();
  const testRedisUrl = configService.get<string>("REDIS_TEST_URL")?.trim();
  const explicitlyEnabled =
    overrides?.enabled === true || enabledFlag === "true";

  const isTestEnv = nodeEnv === "test";
  const isEnabled = isTestEnv
    ? explicitlyEnabled
    : explicitlyEnabled || Boolean(bullmqRedisUrl);

  if (!isEnabled) {
    return {
      enabled: false,
      prefix,
      source: "DISABLED",
      connectionOptions: null,
    };
  }

  if (isTestEnv) {
    if (!testRedisUrl) {
      throw new Error(
        "REDIS_TEST_URL environment variable is required when BullMQ is enabled in test mode. Never falling back to REDIS_URL.",
      );
    }

    const connectionOptions = parseBullmqRedisUrlToConnectionOptions(
      testRedisUrl,
      { requireTlsForRemote: true },
    );

    const authRedisUrl = configService.get<string>("REDIS_URL")?.trim();
    if (authRedisUrl) {
      try {
        const authHost = new URL(authRedisUrl).hostname.toLowerCase();
        const testHost = new URL(testRedisUrl).hostname.toLowerCase();
        if (
          canonicalHostForIsolation(authHost) ===
          canonicalHostForIsolation(testHost)
        ) {
          throw new Error(
            "Refusing to run BullMQ in test mode against the development/production REDIS_URL host.",
          );
        }
      } catch (error) {
        if (
          error instanceof Error &&
          error.message.includes("Refusing to run BullMQ")
        ) {
          throw error;
        }
      }
    }

    return {
      enabled: true,
      prefix,
      source: "REDIS_TEST_URL",
      connectionOptions,
    };
  }

  if (!bullmqRedisUrl) {
    throw new Error(
      "BULLMQ_REDIS_URL environment variable is required when BullMQ is enabled. Never falling back to REDIS_URL.",
    );
  }

  const connectionOptions = parseBullmqRedisUrlToConnectionOptions(
    bullmqRedisUrl,
    { requireTlsForRemote: nodeEnv === "production" },
  );

  return {
    enabled: true,
    prefix,
    source: "BULLMQ_REDIS_URL",
    connectionOptions,
  };
}
