import { UserRole } from "../../domain/enums/user-role.enum";

export const TOKEN_SERVICE = Symbol("TOKEN_SERVICE");

export interface IssueAuthTokensInput {
  userId: string;
  role: UserRole;
  minIssuedAtMs?: number;
}

export interface RotateAuthTokensInput {
  userId: string;
  role: UserRole;
  familyId: string;
  minIssuedAtMs?: number;
}

export interface IssuedAuthTokens {
  accessToken: string;
  accessExpiresInSeconds: number;
  refreshToken: string;
  refreshTokenHash: string;
  refreshExpiresInSeconds: number;
  familyId: string;
  csrfToken: string;
  issuedAtMs?: number;
}

export interface VerifiedAccessTokenClaims {
  userId: string;
  role: UserRole;
  tokenId: string;
  issuedAtMs?: number;
}

export type VerifyAccessTokenOutcome =
  | { status: "VALID"; claims: VerifiedAccessTokenClaims }
  | { status: "INVALID" };

export interface VerifiedRefreshTokenClaims {
  userId: string;
  familyId: string;
  tokenId: string;
  refreshTokenHash: string;
  issuedAtMs?: number;
}

export type VerifyRefreshTokenOutcome =
  | { status: "VALID"; claims: VerifiedRefreshTokenClaims }
  | { status: "INVALID" };

export interface ITokenService {
  issueAuthTokens(input: IssueAuthTokensInput): Promise<IssuedAuthTokens>;
  rotateAuthTokens(input: RotateAuthTokensInput): Promise<IssuedAuthTokens>;
  verifyAccessToken(accessToken: string): Promise<VerifyAccessTokenOutcome>;
  verifyRefreshToken(refreshToken: string): Promise<VerifyRefreshTokenOutcome>;
  getAccessTokenTtlSeconds(): number;
}
