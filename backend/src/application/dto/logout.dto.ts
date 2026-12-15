export interface LogoutCommand {
  refreshToken: string | undefined;
}

export interface LogoutResult {
  loggedOut: boolean;
}
