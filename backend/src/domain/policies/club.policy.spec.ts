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
import {
  assertCanCreateClub,
  assertClubCanDeactivate,
  assertManagerCanEditActiveClub,
} from "./club.policy";

describe("club.policy", () => {
  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const otherUserId = "660e8400-e29b-41d4-a716-446655440001";

  it("permits club creation only for active users with no active membership and an unlinked APPROVED application", () => {
    expect(() =>
      assertCanCreateClub({
        accountStatus: AccountStatus.ACTIVE,
        erasureCompletedAt: null,
        hasActiveClubMembership: false,
        application: {
          userId,
          status: ManagerApplicationStatus.APPROVED,
          clubId: null,
        },
        callerUserId: userId,
      }),
    ).not.toThrow();

    expect(() =>
      assertCanCreateClub({
        accountStatus: AccountStatus.ACTIVE,
        erasureCompletedAt: null,
        hasActiveClubMembership: true,
        application: {
          userId,
          status: ManagerApplicationStatus.APPROVED,
          clubId: null,
        },
        callerUserId: userId,
      }),
    ).toThrow(UserAlreadyInClubException);

    for (const invalidApp of [
      null,
      {
        userId: otherUserId,
        status: ManagerApplicationStatus.APPROVED,
        clubId: null,
      },
      {
        userId,
        status: ManagerApplicationStatus.PENDING,
        clubId: null,
      },
      {
        userId,
        status: ManagerApplicationStatus.APPROVED,
        clubId: "club-uuid-1",
      },
    ]) {
      expect(() =>
        assertCanCreateClub({
          accountStatus: AccountStatus.ACTIVE,
          erasureCompletedAt: null,
          hasActiveClubMembership: false,
          application: invalidApp,
          callerUserId: userId,
        }),
      ).toThrow(ManagerApprovalRequiredException);
    }
  });

  it("enforces active manager membership and active club state for editing and deactivation", () => {
    expect(() =>
      assertManagerCanEditActiveClub({
        clubStatus: ClubStatus.ACTIVE,
        hasActiveManagerMembership: true,
      }),
    ).not.toThrow();

    expect(() =>
      assertManagerCanEditActiveClub({
        clubStatus: ClubStatus.ACTIVE,
        hasActiveManagerMembership: false,
      }),
    ).toThrow(UnauthorizedClubActionException);

    expect(() =>
      assertManagerCanEditActiveClub({
        clubStatus: ClubStatus.INACTIVE,
        hasActiveManagerMembership: true,
      }),
    ).toThrow(InvalidClubStateException);

    expect(() =>
      assertClubCanDeactivate({
        clubStatus: ClubStatus.ACTIVE,
        hasActiveManagerMembership: true,
        hadManagerMembershipHistory: true,
        activePlayerCount: 0,
      }),
    ).not.toThrow();

    expect(() =>
      assertClubCanDeactivate({
        clubStatus: ClubStatus.ACTIVE,
        hasActiveManagerMembership: true,
        hadManagerMembershipHistory: true,
        activePlayerCount: 2,
      }),
    ).toThrow(ClubHasActivePlayersException);

    expect(() =>
      assertClubCanDeactivate({
        clubStatus: ClubStatus.INACTIVE,
        hasActiveManagerMembership: false,
        hadManagerMembershipHistory: true,
        activePlayerCount: 0,
      }),
    ).toThrow(InvalidClubStateException);

    expect(() =>
      assertClubCanDeactivate({
        clubStatus: ClubStatus.INACTIVE,
        hasActiveManagerMembership: false,
        hadManagerMembershipHistory: false,
        activePlayerCount: 0,
      }),
    ).toThrow(UnauthorizedClubActionException);
  });
});
