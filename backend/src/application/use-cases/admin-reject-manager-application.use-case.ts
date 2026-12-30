import { computeManagerApplicationEligibleAt } from "../../domain/policies/manager-application.policy";
import type { IManagerApplicationRepository } from "../../domain/repositories/manager-application.repository.interface";
import type {
  RejectManagerApplicationCommand,
  RejectManagerApplicationResult,
} from "../dto/manager-applications.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

export class AdminRejectManagerApplicationUseCase {
  constructor(
    private readonly managerApplicationRepository: Pick<
      IManagerApplicationRepository,
      "rejectApplication"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: RejectManagerApplicationCommand,
  ): Promise<RejectManagerApplicationResult> {
    const rejected = await this.managerApplicationRepository.rejectApplication({
      applicationId: command.applicationId,
      adminUserId: command.adminUserId,
      rejectionReason: command.rejectionReason,
    });

    const reviewedAt = rejected.reviewedAt ?? new Date();
    const eligibleToReapplyAt = computeManagerApplicationEligibleAt(reviewedAt);

    this.logger.info("Manager application rejected", {
      applicationId: rejected.id,
      userId: rejected.userId,
      adminUserId: command.adminUserId,
    });

    return {
      id: rejected.id,
      userId: rejected.userId,
      status: rejected.status,
      reviewedBy: rejected.reviewedBy ?? command.adminUserId,
      reviewedAt: reviewedAt.toISOString(),
      rejectionReason: rejected.rejectionReason ?? command.rejectionReason,
      eligibleToReapplyAt: eligibleToReapplyAt.toISOString(),
    };
  }
}
