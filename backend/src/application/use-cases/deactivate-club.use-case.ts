import type {
  DeactivateClubCommand,
  DeactivateClubResponse,
} from "../dto/clubs.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IClubRepository } from "../../domain/repositories/club.repository.interface";

export class DeactivateClubUseCase {
  constructor(
    private readonly clubRepository: Pick<
      IClubRepository,
      "deactivateClubAtomic"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: DeactivateClubCommand,
  ): Promise<DeactivateClubResponse> {
    const result = await this.clubRepository.deactivateClubAtomic({
      clubId: command.clubId,
      userId: command.userId,
    });

    this.logger.info("Club deactivated by active manager", {
      clubId: result.clubId,
      userId: command.userId,
      cancelledInvitationsCount: result.cancelledInvitationsCount,
      cancelledJoinRequestsCount: result.cancelledJoinRequestsCount,
      cancelledManagerTransfersCount: result.cancelledManagerTransfersCount,
    });

    return result;
  }
}
