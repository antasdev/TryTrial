import type { IManagerApplicationRepository } from "../../domain/repositories/manager-application.repository.interface";
import type {
  ApproveManagerApplicationCommand,
  ApproveManagerApplicationResult,
} from "../dto/manager-applications.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

export class AdminApproveManagerApplicationUseCase {
  constructor(
    private readonly managerApplicationRepository: Pick<
      IManagerApplicationRepository,
      "approveApplication"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: ApproveManagerApplicationCommand,
  ): Promise<ApproveManagerApplicationResult> {
    const approved = await this.managerApplicationRepository.approveApplication({
      applicationId: command.applicationId,
      adminUserId: command.adminUserId,
    });

    this.logger.info("Manager application approved", {
      applicationId: approved.id,
      userId: approved.userId,
      adminUserId: command.adminUserId,
    });

    return {
      id: approved.id,
      userId: approved.userId,
      status: approved.status,
      reviewedBy: approved.reviewedBy ?? command.adminUserId,
      reviewedAt: (approved.reviewedAt ?? new Date()).toISOString(),
      rejectionReason: null,
      clubId: approved.clubId,
    };
  }
}
