import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Redis from "ioredis";
import {
  APP_LOGGER,
  type IAppLogger,
} from "../../application/interfaces/app-logger.interface";

const REDIS_CONNECT_TIMEOUT_MS = 5_000;
const REDIS_COMMAND_TIMEOUT_MS = 3_000;
const REDIS_SOCKET_TIMEOUT_MS = 10_000;
const REDIS_MAX_RECONNECT_DELAY_MS = 5_000;
const REDIS_SHUTDOWN_TIMEOUT_MS = 2_000;
const ERROR_LOG_THROTTLE_MS = 10_000;

/**
 * Shared Redis connection lifecycle manager that maintains a single lazy `ioredis`
 * client per application instance with bounded retries and redacted error logging.
 */
@Injectable()
export class RedisClientService implements OnModuleInit, OnModuleDestroy {
  private readonly client: Redis | null;
  private isShuttingDown = false;
  private lastLoggedErrorSignature: string | null = null;
  private lastLoggedErrorAt = 0;

  constructor(
    private readonly configService: ConfigService,
    @Inject(APP_LOGGER) private readonly logger: IAppLogger,
  ) {
    const redisUrl = this.configService.get<string>("REDIS_URL")?.trim();

    if (!redisUrl) {
      this.client = null;
      return;
    }

    this.client = new Redis(redisUrl, {
      lazyConnect: true,
      connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
      commandTimeout: REDIS_COMMAND_TIMEOUT_MS,
      socketTimeout: REDIS_SOCKET_TIMEOUT_MS,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: (times: number): number | null => {
        if (this.isShuttingDown) {
          return null;
        }
        return Math.min(times * 250, REDIS_MAX_RECONNECT_DELAY_MS);
      },
    });

    this.client.on("error", (error: unknown) => {
      this.handleRedisError(error);
    });

    this.client.on("ready", () => {
      this.lastLoggedErrorSignature = null;
      this.lastLoggedErrorAt = 0;
    });
  }

  onModuleInit(): void {
    const nodeEnv = this.configService.get<string>("NODE_ENV");
    if (nodeEnv !== "test" && !this.client) {
      throw new Error("REDIS_URL environment variable is required.");
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.isShuttingDown = true;

    if (!this.client) {
      return;
    }

    if (this.client.status === "wait" || this.client.status === "end") {
      this.client.disconnect();
      return;
    }

    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.client.quit(),
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(() => {
            reject(new Error("Redis quit timed out."));
          }, REDIS_SHUTDOWN_TIMEOUT_MS);
        }),
      ]);
    } catch (error) {
      this.handleRedisError(error);
      this.client.disconnect();
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
    }
  }

  async getReadyClient(): Promise<Redis> {
    if (!this.client) {
      throw new Error("REDIS_URL environment variable is required.");
    }

    if (this.client.status === "ready") {
      return this.client;
    }

    if (this.client.status === "wait" || this.client.status === "end") {
      await this.client.connect();
      return this.client;
    }

    if (
      this.client.status === "connecting" ||
      this.client.status === "connect" ||
      this.client.status === "reconnecting"
    ) {
      await this.waitForReadyOrError(this.client);
      return this.client;
    }

    await this.client.connect();
    return this.client;
  }

  private waitForReadyOrError(client: Redis): Promise<void> {
    return new Promise((resolve, reject) => {
      const cleanup = (): void => {
        clearTimeout(timeoutId);
        client.off("ready", onReady);
        client.off("error", onError);
        client.off("end", onEnd);
      };

      const onReady = (): void => {
        cleanup();
        resolve();
      };

      const onError = (error: Error): void => {
        cleanup();
        reject(error);
      };

      const onEnd = (): void => {
        cleanup();
        reject(new Error("Redis connection closed before becoming ready."));
      };

      const timeoutId = setTimeout(() => {
        cleanup();
        reject(new Error("Timed out waiting for Redis connection."));
      }, REDIS_CONNECT_TIMEOUT_MS);

      client.once("ready", onReady);
      client.once("error", onError);
      client.once("end", onEnd);
    });
  }

  private handleRedisError(error: unknown): void {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    const rawMessage =
      error instanceof Error ? error.message : "Unexpected Redis client error";
    const sanitizedMessage = rawMessage
      .replace(/rediss?:\/\/[^\s@]+@/gi, "rediss://[REDACTED]@")
      .replace(/(password|token|secret)=[^\s&]+/gi, "$1=[REDACTED]");

    const signature = `${errorName}:${sanitizedMessage}`;
    const now = Date.now();

    if (
      this.lastLoggedErrorSignature === signature &&
      now - this.lastLoggedErrorAt < ERROR_LOG_THROTTLE_MS
    ) {
      return;
    }

    this.lastLoggedErrorSignature = signature;
    this.lastLoggedErrorAt = now;

    this.logger.error("Redis client error occurred", {
      errorName,
      message: sanitizedMessage,
    });
  }
}
