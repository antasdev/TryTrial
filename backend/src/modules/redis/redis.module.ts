import { Module } from "@nestjs/common";
import { APP_LOGGER } from "../../application/interfaces/app-logger.interface";
import { PinoAppLogger } from "../../infrastructure/logging/pino-app.logger";
import { RedisClientService } from "../../infrastructure/messaging/redis-client.service";

@Module({
  providers: [
    {
      provide: APP_LOGGER,
      useClass: PinoAppLogger,
    },
    RedisClientService,
  ],
  exports: [RedisClientService],
})
export class RedisModule {}
