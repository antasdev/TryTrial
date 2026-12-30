import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";
import { AdminModule } from "./modules/admin/admin.module";
import { AuthModule } from "./modules/auth/auth.module";
import { ClubsModule } from "./modules/clubs/clubs.module";
import { ManagerApplicationsModule } from "./modules/clubs/manager-applications.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { PlayersModule } from "./modules/players/players.module";
import { QueuesModule } from "./modules/queues/queues.module";
import { UploadsModule } from "./modules/uploads/uploads.module";
import { UsersModule } from "./modules/users/users.module";

const runtimeEnv = process.env.NODE_ENV ?? "development";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath:
        runtimeEnv === "production" ? [".env"] : [`.env.${runtimeEnv}`],
    }),
    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 20,
      },
    ]),
    QueuesModule.forRoot(),
    NotificationsModule,
    AuthModule,
    AdminModule,
    ManagerApplicationsModule,
    ClubsModule,
    UsersModule,
    PlayersModule,
    UploadsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
