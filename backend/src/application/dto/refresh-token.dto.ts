export interface RefreshTokenCommand {
  refreshToken: string | undefined;
}

export interface RefreshTokenExecutionResult {
  accessToken: string;
  accessExpiresInSeconds: number;
  refreshToken: string;
  refreshExpiresInSeconds: number;
  csrfToken: string;
}
