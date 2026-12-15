import type { LoginExecutionResult } from "./login.dto";

export interface InitiateGoogleAuthCommand {
  redirectPath?: string;
}

export interface InitiateGoogleAuthResult {
  authorizationUrl: string;
  stateCookieValue: string;
  stateCookieMaxAgeSeconds: number;
}

export interface HandleGoogleCallbackCommand {
  code?: string;
  state?: string;
  oauthError?: string;
  stateCookieValue?: string;
}

export interface GoogleCallbackExecutionResult {
  loginResult: LoginExecutionResult;
  isNewUser: boolean;
  redirectPath: string | null;
}
