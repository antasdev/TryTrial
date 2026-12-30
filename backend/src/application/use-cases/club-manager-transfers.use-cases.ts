import type { IClubManagerTransferRepository } from "../../domain/repositories/club-manager-transfer.repository.interface";
import type {
  AcceptClubManagerTransferView,
  ClubManagerTransferDetailView,
  ClubManagerTransferView,
} from "../dto/club-lifecycle.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";
import {
  toClubManagerTransferView,
  toClubMembershipView,
  toClubPublicRefView,
  toClubUserPublicRefView,
} from "./club-lifecycle.mappers";

export class InitiateManagerTransferUseCase {
  constructor(
    private readonly transferRepository: Pick<
      IClubManagerTransferRepository,
      "initiateTransfer"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: {
    clubId: string;
    currentManagerId: string;
    newManagerId: string;
  }): Promise<ClubManagerTransferView> {
    const transfer = await this.transferRepository.initiateTransfer(command);

    this.logger.info("Club manager transfer initiated", {
      transferId: transfer.id,
      clubId: transfer.clubId,
      currentManagerId: command.currentManagerId,
      newManagerId: command.newManagerId,
    });

    return toClubManagerTransferView(transfer);
  }
}

export class GetCurrentManagerTransferUseCase {
  constructor(
    private readonly transferRepository: Pick<
      IClubManagerTransferRepository,
      "findCurrentTransfer"
    >,
    private readonly fileStorageService: Pick<
      IFileStorageService,
      "resolvePublicUrl"
    >,
  ) {}

  async execute(query: {
    clubId: string;
    requesterUserId: string;
  }): Promise<ClubManagerTransferDetailView> {
    const detail = await this.transferRepository.findCurrentTransfer(query);

    return {
      ...toClubManagerTransferView(detail.transfer),
      club: toClubPublicRefView(detail.club, this.fileStorageService),
      currentManager: toClubUserPublicRefView(
        detail.currentManager,
        this.fileStorageService,
      ),
      newManager: toClubUserPublicRefView(
        detail.newManager,
        this.fileStorageService,
      ),
    };
  }
}

export class AcceptManagerTransferUseCase {
  constructor(
    private readonly transferRepository: Pick<
      IClubManagerTransferRepository,
      "acceptTransfer"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: {
    clubId: string;
    transferId: string;
    userId: string;
  }): Promise<AcceptClubManagerTransferView> {
    const result = await this.transferRepository.acceptTransfer(command);

    this.logger.info("Club manager transfer accepted and completed", {
      transferId: result.transfer.id,
      clubId: result.transfer.clubId,
      previousManagerId: result.previousManagerMembership.userId,
      newManagerId: result.newManagerMembership.userId,
    });

    return {
      transfer: toClubManagerTransferView(result.transfer),
      newManagerMembership: toClubMembershipView(result.newManagerMembership),
      previousManagerMembership: toClubMembershipView(
        result.previousManagerMembership,
      ),
    };
  }
}

export class RejectManagerTransferUseCase {
  constructor(
    private readonly transferRepository: Pick<
      IClubManagerTransferRepository,
      "rejectTransfer"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: {
    clubId: string;
    transferId: string;
    userId: string;
  }): Promise<ClubManagerTransferView> {
    const transfer = await this.transferRepository.rejectTransfer(command);

    this.logger.info("Club manager transfer rejected", {
      transferId: transfer.id,
      clubId: transfer.clubId,
      userId: command.userId,
    });

    return toClubManagerTransferView(transfer);
  }
}

export class CancelManagerTransferUseCase {
  constructor(
    private readonly transferRepository: Pick<
      IClubManagerTransferRepository,
      "cancelTransfer"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: {
    clubId: string;
    transferId: string;
    managerUserId: string;
  }): Promise<ClubManagerTransferView> {
    const transfer = await this.transferRepository.cancelTransfer(command);

    this.logger.info("Club manager transfer cancelled", {
      transferId: transfer.id,
      clubId: transfer.clubId,
      managerUserId: command.managerUserId,
    });

    return toClubManagerTransferView(transfer);
  }
}
