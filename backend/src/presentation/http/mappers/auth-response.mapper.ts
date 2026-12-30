import type {
  ActiveClubMembershipPublicView,
  LoginExecutionResult,
} from "../../../application/dto/login.dto";
import type { RefreshTokenExecutionResult } from "../../../application/dto/refresh-token.dto";
import { AccountStatus } from "../../../domain/enums/account-status.enum";
import { UserRole } from "../../../domain/enums/user-role.enum";

export interface LoginUserResponseDto {
  id: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  userName: string;
  displayName: string;
  hasPlayerProfile: boolean;
  activeClubMembership: ActiveClubMembershipPublicView | null;
}

export interface LoginResponseDto {
  accessToken: string;
  expiresInSeconds: number;
  user: LoginUserResponseDto;
}

export interface RefreshResponseDto {
  accessToken: string;
  expiresInSeconds: number;
}


export class AuthResponseMapper {
  static toLoginResponse(result: LoginExecutionResult): LoginResponseDto {
    const { accessToken, expiresInSeconds, user } = result.response;

    return {
      accessToken,
      expiresInSeconds,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        status: user.status,
        userName: user.userName,
        displayName: user.displayName,
        hasPlayerProfile: user.hasPlayerProfile,
        activeClubMembership: user.activeClubMembership,
      },
    };
  }

  static toRefreshResponse(
    result: RefreshTokenExecutionResult,
  ): RefreshResponseDto {
    return {
      accessToken: result.accessToken,
      expiresInSeconds: result.accessExpiresInSeconds,
    };
  }
}
