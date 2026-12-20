import type {
  AuthenticateAccessTokenCommand,
  AuthenticatedUser,
} from "../dto/authenticated-user.dto";

export const AUTHENTICATE_ACCESS_TOKEN_USE_CASE = Symbol(
  "AUTHENTICATE_ACCESS_TOKEN_USE_CASE",
);


export interface IAuthenticateAccessTokenUseCase {
  execute(command: AuthenticateAccessTokenCommand): Promise<AuthenticatedUser>;
}
