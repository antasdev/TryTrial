import type { ClubMembershipEntity } from "../entities/club.entity";
import type {
  ClubManagerTransferDetailRecord,
  ClubManagerTransferEntity,
} from "../entities/club-lifecycle.entity";

export const CLUB_MANAGER_TRANSFER_REPOSITORY = Symbol(
  "CLUB_MANAGER_TRANSFER_REPOSITORY",
);

export interface AcceptClubManagerTransferResult {
  transfer: ClubManagerTransferEntity;
  newManagerMembership: ClubMembershipEntity;
  previousManagerMembership: ClubMembershipEntity;
}

export interface IClubManagerTransferRepository {
  initiateTransfer(input: {
    clubId: string;
    currentManagerId: string;
    newManagerId: string;
  }): Promise<ClubManagerTransferEntity>;
  findCurrentTransfer(input: {
    clubId: string;
    requesterUserId: string;
  }): Promise<ClubManagerTransferDetailRecord>;
  acceptTransfer(input: {
    clubId: string;
    transferId: string;
    userId: string;
  }): Promise<AcceptClubManagerTransferResult>;
  rejectTransfer(input: {
    clubId: string;
    transferId: string;
    userId: string;
  }): Promise<ClubManagerTransferEntity>;
  cancelTransfer(input: {
    clubId: string;
    transferId: string;
    managerUserId: string;
  }): Promise<ClubManagerTransferEntity>;
}
