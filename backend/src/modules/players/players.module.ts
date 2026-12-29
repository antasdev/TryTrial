import { Module } from "@nestjs/common";
import {
  APP_LOGGER,
  type IAppLogger,
} from "../../application/interfaces/app-logger.interface";
import { AddPlayerPositionUseCase } from "../../application/use-cases/add-player-position.use-case";
import { AddPlayerSkillUseCase } from "../../application/use-cases/add-player-skill.use-case";
import { CreatePlayerProfileUseCase } from "../../application/use-cases/create-player-profile.use-case";
import { DiscoverPlayersUseCase } from "../../application/use-cases/discover-players.use-case";
import { GetOwnPlayerProfileUseCase } from "../../application/use-cases/get-own-player-profile.use-case";
import { GetPublicPlayerProfileUseCase } from "../../application/use-cases/get-public-player-profile.use-case";
import { ListPositionsUseCase } from "../../application/use-cases/list-positions.use-case";
import { ListSkillsUseCase } from "../../application/use-cases/list-skills.use-case";
import { RemovePlayerPositionUseCase } from "../../application/use-cases/remove-player-position.use-case";
import { RemovePlayerSkillUseCase } from "../../application/use-cases/remove-player-skill.use-case";
import { UpdateOwnPlayerProfileUseCase } from "../../application/use-cases/update-own-player-profile.use-case";
import { UpdatePlayerVisibilityUseCase } from "../../application/use-cases/update-player-visibility.use-case";
import {
  type IPlayerProfileRepository,
  PLAYER_PROFILE_REPOSITORY,
} from "../../domain/repositories/player-profile.repository.interface";
import { PinoAppLogger } from "../../infrastructure/logging/pino-app.logger";
import { PlayersController } from "../../presentation/http/controllers/players.controller";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [PlayersController],
  providers: [
    {
      provide: APP_LOGGER,
      useClass: PinoAppLogger,
    },
    {
      provide: CreatePlayerProfileUseCase,
      useFactory: (
        playerProfileRepository: IPlayerProfileRepository,
        logger: IAppLogger,
      ) => new CreatePlayerProfileUseCase(playerProfileRepository, logger),
      inject: [PLAYER_PROFILE_REPOSITORY, APP_LOGGER],
    },
    {
      provide: GetOwnPlayerProfileUseCase,
      useFactory: (
        playerProfileRepository: IPlayerProfileRepository,
        logger: IAppLogger,
      ) => new GetOwnPlayerProfileUseCase(playerProfileRepository, logger),
      inject: [PLAYER_PROFILE_REPOSITORY, APP_LOGGER],
    },
    {
      provide: UpdateOwnPlayerProfileUseCase,
      useFactory: (
        playerProfileRepository: IPlayerProfileRepository,
        logger: IAppLogger,
      ) => new UpdateOwnPlayerProfileUseCase(playerProfileRepository, logger),
      inject: [PLAYER_PROFILE_REPOSITORY, APP_LOGGER],
    },
    {
      provide: UpdatePlayerVisibilityUseCase,
      useFactory: (
        playerProfileRepository: IPlayerProfileRepository,
        logger: IAppLogger,
      ) => new UpdatePlayerVisibilityUseCase(playerProfileRepository, logger),
      inject: [PLAYER_PROFILE_REPOSITORY, APP_LOGGER],
    },
    {
      provide: ListPositionsUseCase,
      useFactory: (
        playerProfileRepository: IPlayerProfileRepository,
        logger: IAppLogger,
      ) => new ListPositionsUseCase(playerProfileRepository, logger),
      inject: [PLAYER_PROFILE_REPOSITORY, APP_LOGGER],
    },
    {
      provide: AddPlayerPositionUseCase,
      useFactory: (
        playerProfileRepository: IPlayerProfileRepository,
        logger: IAppLogger,
      ) => new AddPlayerPositionUseCase(playerProfileRepository, logger),
      inject: [PLAYER_PROFILE_REPOSITORY, APP_LOGGER],
    },
    {
      provide: RemovePlayerPositionUseCase,
      useFactory: (
        playerProfileRepository: IPlayerProfileRepository,
        logger: IAppLogger,
      ) => new RemovePlayerPositionUseCase(playerProfileRepository, logger),
      inject: [PLAYER_PROFILE_REPOSITORY, APP_LOGGER],
    },
    {
      provide: ListSkillsUseCase,
      useFactory: (
        playerProfileRepository: IPlayerProfileRepository,
        logger: IAppLogger,
      ) => new ListSkillsUseCase(playerProfileRepository, logger),
      inject: [PLAYER_PROFILE_REPOSITORY, APP_LOGGER],
    },
    {
      provide: AddPlayerSkillUseCase,
      useFactory: (
        playerProfileRepository: IPlayerProfileRepository,
        logger: IAppLogger,
      ) => new AddPlayerSkillUseCase(playerProfileRepository, logger),
      inject: [PLAYER_PROFILE_REPOSITORY, APP_LOGGER],
    },
    {
      provide: RemovePlayerSkillUseCase,
      useFactory: (
        playerProfileRepository: IPlayerProfileRepository,
        logger: IAppLogger,
      ) => new RemovePlayerSkillUseCase(playerProfileRepository, logger),
      inject: [PLAYER_PROFILE_REPOSITORY, APP_LOGGER],
    },
    {
      provide: GetPublicPlayerProfileUseCase,
      useFactory: (
        playerProfileRepository: IPlayerProfileRepository,
        logger: IAppLogger,
      ) => new GetPublicPlayerProfileUseCase(playerProfileRepository, logger),
      inject: [PLAYER_PROFILE_REPOSITORY, APP_LOGGER],
    },
    {
      provide: DiscoverPlayersUseCase,
      useFactory: (
        playerProfileRepository: IPlayerProfileRepository,
        logger: IAppLogger,
      ) => new DiscoverPlayersUseCase(playerProfileRepository, logger),
      inject: [PLAYER_PROFILE_REPOSITORY, APP_LOGGER],
    },
  ],
  exports: [
    CreatePlayerProfileUseCase,
    GetOwnPlayerProfileUseCase,
    GetPublicPlayerProfileUseCase,
    DiscoverPlayersUseCase,
    UpdateOwnPlayerProfileUseCase,
    UpdatePlayerVisibilityUseCase,
    ListPositionsUseCase,
    AddPlayerPositionUseCase,
    RemovePlayerPositionUseCase,
    ListSkillsUseCase,
    AddPlayerSkillUseCase,
    RemovePlayerSkillUseCase,
  ],
})
export class PlayersModule {}
