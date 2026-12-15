import type { LoginExecutionResult } from "../../../application/dto/login.dto";
import type { RefreshTokenExecutionResult } from "../../../application/dto/refresh-token.dto";
import { AccountStatus } from "../../../domain/enums/account-status.enum";
import { UserRole } from "../../../domain/enums/user-role.enum";
import { AuthResponseMapper } from "./auth-response.mapper";

describe("AuthResponseMapper", () => {
  it("maps LoginExecutionResult to LoginResponseDto without exposing refresh or CSRF tokens", () => {
    const loginResult: LoginExecutionResult = {
      response: {
        accessToken: "jwt-access-token",
        expiresInSeconds: 900,
        user: {
          id: "550e8400-e29b-41d4-a716-446655440000",
          email: "rahul@example.com",
          role: UserRole.USER,
          status: AccountStatus.ACTIVE,
          userName: "rahul_kerala",
          displayName: "Rahul Menon",
          hasPlayerProfile: false,
          activeClubMembership: null,
        },
      },
      refreshToken: "secret-refresh-jwt",
      refreshExpiresInSeconds: 604800,
      csrfToken: "secret-csrf-token",
    };

    const response = AuthResponseMapper.toLoginResponse(loginResult);

    expect(response).toEqual({
      accessToken: "jwt-access-token",
      expiresInSeconds: 900,
      user: {
        id: "550e8400-e29b-41d4-a716-446655440000",
        email: "rahul@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
        hasPlayerProfile: false,
        activeClubMembership: null,
      },
    });
    expect("refreshToken" in response).toBe(false);
    expect("refreshExpiresInSeconds" in response).toBe(false);
    expect("csrfToken" in response).toBe(false);
  });

  it("maps RefreshTokenExecutionResult to RefreshResponseDto without exposing refresh or CSRF tokens", () => {
    const refreshResult: RefreshTokenExecutionResult = {
      accessToken: "new-jwt-access-token",
      accessExpiresInSeconds: 900,
      refreshToken: "secret-rotated-refresh-jwt",
      refreshExpiresInSeconds: 604800,
      csrfToken: "secret-rotated-csrf-token",
    };

    const response = AuthResponseMapper.toRefreshResponse(refreshResult);

    expect(response).toEqual({
      accessToken: "new-jwt-access-token",
      expiresInSeconds: 900,
    });
    expect("refreshToken" in response).toBe(false);
    expect("refreshExpiresInSeconds" in response).toBe(false);
    expect("csrfToken" in response).toBe(false);
  });
});
