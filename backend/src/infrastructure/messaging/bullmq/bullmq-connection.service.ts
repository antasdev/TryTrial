import type { BullMQBackendFactory, BullRootModuleOptions } from "@nestjs/bullmq";
import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { JobsOptions } from "bullmq";
import { EventEmitter } from "node:events";
import {
  APP_LOGGER,
  type IAppLogger,
} from "../../../application/interfaces/app-logger.interface";
import {
  BULLMQ_QUEUE_CONFIG_OPTIONS,
  type BullmqModuleOverrides,
  type BullmqResolvedConfig,
  resolveBullmqConfig,
  sanitizeBullmqErrorMessage,
} from "./bullmq-redis-config";

const ERROR_LOG_THROTTLE_MS = 10_000;

function createDisabledQueueBackendFactory(
  prefix: string,
): BullMQBackendFactory {
  return (name: string) => {
    const emitter = new EventEmitter();
    return Object.assign(emitter, {
      qualifiedName: `${prefix}:${name}`,
      keys: {},
      toKey: (type: string) => `${prefix}:${name}:${type}`,
      waitUntilReady: () => Promise.resolve(),
      setQueueMeta: () => Promise.resolve(),
      close: () => Promise.resolve(),
      disconnect: () => Promise.resolve(),
      client: Promise.resolve({ status: "end" }),
    });
  };
}

export const DEFAULT_BULLMQ_JOB_OPTIONS: JobsOptions = {
  removeOnComplete: {
    age: 86_400,
    count: 1_000,
  },
  removeOnFail: {
    age: 604_800,
    count: 2_000,
  },
};

/**
 * Dedicated BullMQ configuration and lifecycle service, isolated from the
 * authentication `RedisClientService`.
 */
@Injectable()
export class BullmqConnectionService implements OnModuleInit, OnModuleDestroy {
  readonly #resolvedConfig: BullmqResolvedConfig;
  #lastLoggedErrorSignature: string | null = null;
  #lastLoggedErrorAt = 0;

  constructor(
    private readonly configService: ConfigService,
    @Inject(APP_LOGGER) private readonly logger: IAppLogger,
    @Optional()
    @Inject(BULLMQ_QUEUE_CONFIG_OPTIONS)
    overrides?: BullmqModuleOverrides,
  ) {
    this.#resolvedConfig = resolveBullmqConfig(this.configService, overrides);
  }

  onModuleInit(): void {
    if (!this.#resolvedConfig.enabled) {
      return;
    }

    this.logger.info("BullMQ queue infrastructure configured", {
      source: this.#resolvedConfig.source,
      prefix: this.#resolvedConfig.prefix,
    });
  }

  onModuleDestroy(): void {
    this.#lastLoggedErrorSignature = null;
    this.#lastLoggedErrorAt = 0;
  }

  isEnabled(): boolean {
    return this.#resolvedConfig.enabled;
  }

  getPrefix(): string {
    return this.#resolvedConfig.prefix;
  }

  getSource(): BullmqResolvedConfig["source"] {
    return this.#resolvedConfig.source;
  }

  /**
   * Produces dedicated `BullRootModuleOptions` for `@nestjs/bullmq`. When
   * BullMQ is disabled, supplies a no-op disabled backend and non-routable
   * lazy sentinel so zero Redis sockets are opened or leaked.
   */
  createBullRootModuleOptions(): BullRootModuleOptions {
    if (!this.#resolvedConfig.enabled || !this.#resolvedConfig.connectionOptions) {
      return {
        prefix: this.#resolvedConfig.prefix,
        skipMetasUpdate: true,
        connection: {
          host: "bullmq-disabled.invalid",
          port: 6379,
          maxRetriesPerRequest: null,
          lazyConnect: true,
        },
        backendFactory: createDisabledQueueBackendFactory(
          this.#resolvedConfig.prefix,
        ),
        defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS,
      };
    }

    return {
      prefix: this.#resolvedConfig.prefix,
      connection: this.#resolvedConfig.connectionOptions,
      defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS,
    };
  }

  attachErrorLogger(target: EventEmitter, contextLabel: string): void {
    target.on("error", (error: unknown) => {
      const { errorName, message } = sanitizeBullmqErrorMessage(error);
      const signature = `${contextLabel}:${errorName}:${message}`;
      const now = Date.now();

      if (
        this.#lastLoggedErrorSignature === signature &&
        now - this.#lastLoggedErrorAt < ERROR_LOG_THROTTLE_MS
      ) {
        return;
      }

      this.#lastLoggedErrorSignature = signature;
      this.#lastLoggedErrorAt = now;

      this.logger.error("BullMQ Redis error occurred", {
        context: contextLabel,
        errorName,
        message,
      });
    });
  }
}
