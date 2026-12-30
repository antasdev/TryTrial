import { resolveRejectionCooldownEligibleAt } from "../../domain/policies/manager-application.policy";
import type { IManagerApplicationRepository } from "../../domain/repositories/manager-application.repository.interface";
import type { OwnManagerApplicationsResult } from "../dto/manager-applications.dto";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";
import { toManagerApplicationView } from "./submit-manager-application.use-case";

export class GetOwnManagerApplicationsUseCase {
  constructor(
    private readonly managerApplicationRepository: Pick<
      IManagerApplicationRepository,
      "listByUserId"
    >,
    private readonly fileStorageService: Pick<
      IFileStorageService,
      "resolvePublicUrl"
    >,
  ) {}

  async execute(userId: string): Promise<OwnManagerApplicationsResult> {
    const applications =
      await this.managerApplicationRepository.listByUserId(userId);
    const eligibleAt = resolveRejectionCooldownEligibleAt(applications);

    return {
      currentStatus: applications[0]?.status ?? null,
      eligibleToReapplyAt: eligibleAt ? eligibleAt.toISOString() : null,
      applications: applications.map((application) =>
        toManagerApplicationView(application, this.fileStorageService),
      ),
    };
  }
}
