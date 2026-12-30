import type { IManagerApplicationRepository } from "../../domain/repositories/manager-application.repository.interface";
import type {
  AdminListManagerApplicationsQuery,
  AdminListManagerApplicationsResult,
} from "../dto/manager-applications.dto";

export class AdminListManagerApplicationsUseCase {
  constructor(
    private readonly managerApplicationRepository: Pick<
      IManagerApplicationRepository,
      "listForAdmin"
    >,
  ) {}

  async execute(
    query: AdminListManagerApplicationsQuery,
  ): Promise<AdminListManagerApplicationsResult> {
    const result = await this.managerApplicationRepository.listForAdmin(query);

    return {
      items: result.items.map((item) => ({
        id: item.id,
        status: item.status,
        proposedClubName: item.proposedClubName,
        proposedLocation: item.proposedLocation,
        proposedDistrict: item.proposedDistrict,
        createdAt: item.createdAt.toISOString(),
        reviewedAt: item.reviewedAt ? item.reviewedAt.toISOString() : null,
        applicant: item.applicant,
      })),
      pagination: result.pagination,
    };
  }
}
