import { AccountStatus } from "../enums/account-status.enum";
import { ClubStatus } from "../enums/club-status.enum";
import { ManagerApplicationStatus } from "../enums/manager-application-status.enum";
import {
  ClubHasActivePlayersException,
  InvalidClubStateException,
  ManagerApprovalRequiredException,
  UnauthorizedClubActionException,
  UserAlreadyInClubException,
} from "../exceptions/domain.exception";
import { assertApplicantAccountIsActive } from "./manager-application.policy";

export function assertCanCreateClub(input: {
  accountStatus: AccountStatus;
  erasureCompletedAt: Date | null;
  hasActiveClubMembership: boolean;
  application: {
    userId: string;
    status: ManagerApplicationStatus;
    clubId: string | null;
  } | null;
  callerUserId: string;
}): void {
  assertApplicantAccountIsActive({
    status: input.accountStatus,
    erasureCompletedAt: input.erasureCompletedAt,
  });

  if (input.hasActiveClubMembership) {
    throw new UserAlreadyInClubException();
  }

  if (
    !input.application ||
    input.application.userId !== input.callerUserId ||
    input.application.status !== ManagerApplicationStatus.APPROVED ||
    input.application.clubId !== null
  ) {
    throw new ManagerApprovalRequiredException();
  }
}

export function assertManagerCanEditActiveClub(input: {
  clubStatus: ClubStatus;
  hasActiveManagerMembership: boolean;
}): void {
  if (!input.hasActiveManagerMembership) {
    throw new UnauthorizedClubActionException();
  }

  if (input.clubStatus !== ClubStatus.ACTIVE) {
    throw new InvalidClubStateException(
      "Only active clubs can be edited.",
    );
  }
}

export function assertClubCanDeactivate(input: {
  clubStatus: ClubStatus;
  hasActiveManagerMembership: boolean;
  hadManagerMembershipHistory: boolean;
  activePlayerCount: number;
}): void {
  if (input.clubStatus !== ClubStatus.ACTIVE) {
    if (!input.hadManagerMembershipHistory) {
      throw new UnauthorizedClubActionException();
    }
    throw new InvalidClubStateException(
      "Club is already inactive or suspended.",
    );
  }

  if (!input.hasActiveManagerMembership) {
    throw new UnauthorizedClubActionException();
  }

  if (input.activePlayerCount > 0) {
    throw new ClubHasActivePlayersException();
  }
}
