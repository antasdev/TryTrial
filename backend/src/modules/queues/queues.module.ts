import {
  BullModule,
  BullRegistrar,
  type RegisterQueueOptions,
} from "@nestjs/bullmq";
import {
  type DynamicModule,
  Global,
  Injectable,
  Module,
  type OnApplicationBootstrap,
  Optional,
} from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_LOGGER } from "../../application/interfaces/app-logger.interface";
import { PinoAppLogger } from "../../infrastructure/logging/pino-app.logger";
import { BullmqConnectionService } from "../../infrastructure/messaging/bullmq/bullmq-connection.service";
import {
  BULLMQ_QUEUE_CONFIG_OPTIONS,
  type BullmqModuleOverrides,
} from "../../infrastructure/messaging/bullmq/bullmq-redis-config";

@Injectable()
class QueuesWorkerRegistrar implements OnApplicationBootstrap {
  constructor(
    private readonly connectionService: BullmqConnectionService,
    @Optional() private readonly bullRegistrar?: BullRegistrar,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.connectionService.isEnabled()) {
      return;
    }

    this.bullRegistrar?.register();
  }
}

@Module({})
class QueuesConfigModule {
  static register(overrides?: BullmqModuleOverrides): DynamicModule {
    return {
      module: QueuesConfigModule,
      imports: [ConfigModule],
      providers: [
        {
          provide: APP_LOGGER,
          useClass: PinoAppLogger,
        },
        {
          provide: BULLMQ_QUEUE_CONFIG_OPTIONS,
          useValue: overrides ?? {},
        },
        BullmqConnectionService,
      ],
      exports: [BullmqConnectionService],
    };
  }
}

/**
 * Infrastructure module providing dedicated BullMQ queue configuration and
 * registration without exposing BullMQ dependencies to Domain or Application.
 */
@Global()
@Module({})
export class QueuesModule {
  static forRoot(overrides?: BullmqModuleOverrides): DynamicModule {
    const configModule = QueuesConfigModule.register(overrides);

    return {
      global: true,
      module: QueuesModule,
      imports: [
        configModule,
        BullModule.forRootAsync({
          imports: [configModule],
          extraOptions: {
            manualRegistration: true,
          },
          inject: [BullmqConnectionService],
          useFactory: (connectionService: BullmqConnectionService) =>
            connectionService.createBullRootModuleOptions(),
        }),
      ],
      providers: [QueuesWorkerRegistrar],
      exports: [configModule, BullModule],
    };
  }

  static registerQueue(...options: RegisterQueueOptions[]): DynamicModule {
    return BullModule.registerQueue(
      ...options.map((option) => ({
        forceDisconnectOnShutdown: true,
        ...option,
      })),
    );
  }
}
