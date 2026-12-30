import { UserRole } from "../../domain/enums/user-role.enum";
import {
  ForbiddenActionException,
  ResourceNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IManagerApplicationRepository } from "../../domain/repositories/manager-application.repository.interface";
import type {
  GetManagerApplicationProofUrlCommand,
  ManagerApplicationProofUrlResult,
} from "../dto/manager-applications.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";
import type { ClubMediaStorageService } from "../uploads/club-media-storage.service";
import { PRESIGNED_GET_DEFAULT_EXPIRES_IN_SECONDS } from "../uploads/upload-policy";

export class GetManagerApplicationProofUrlUseCase {
  constructor(
    private readonly managerApplicationRepository: Pick<
      IManagerApplicationRepository,
      "findById"
    >,
    private readonly fileStorageService: Pick<
      IFileStorageService,
      "headObject"
    >,
    private readonly clubMediaStorageService: Pick<
      ClubMediaStorageService,
      "createPresignedProofDownloadUrl"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: GetManagerApplicationProofUrlCommand,
  ): Promise<ManagerApplicationProofUrlResult> {
    const application = await this.managerApplicationRepository.findById(
      command.applicationId,
    );

    if (!application) {
      throw new ResourceNotFoundException("Manager application was not found.");
    }

    const isOwner = application.userId === command.requesterUserId;
    const isAdmin = command.requesterRole === UserRole.ADMIN;

    if (!isOwner && !isAdmin) {
      throw new ForbiddenActionException(
        "You are not authorized to access this proof document.",
      );
    }

    const head = await this.fileStorageService.headObject(
      "private",
      application.proofDocumentUrl,
    );
    if (!head) {
      throw new ResourceNotFoundException(
        "Supporting proof document is no longer available.",
      );
    }

    const presigned =
      await this.clubMediaStorageService.createPresignedProofDownloadUrl(
        application.proofDocumentUrl,
        PRESIGNED_GET_DEFAULT_EXPIRES_IN_SECONDS,
      );

    this.logger.info("Presigned proof document download URL issued", {
      applicationId: application.id,
      requesterUserId: command.requesterUserId,
      requesterRole: command.requesterRole,
      expiresInSeconds: presigned.expiresInSeconds,
    });

    return {
      downloadUrl: presigned.downloadUrl,
      expiresInSeconds: presigned.expiresInSeconds,
    };
  }
}
