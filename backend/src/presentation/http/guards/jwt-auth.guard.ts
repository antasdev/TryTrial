import { Injectable } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import type { AuthenticatedUser } from "../../../application/dto/authenticated-user.dto";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";

/**
 * Enforces Passport `jwt` authentication on protected routes while preserving
 * domain authorization errors (401/403) and fail-closed infrastructure errors (500).
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard("jwt") {
  override handleRequest<TUser = AuthenticatedUser>(
    err: unknown,
    user: TUser | false,
  ): TUser {
    if (err instanceof Error) {
      throw err;
    }

    if (!user) {
      throw new AccessTokenUnauthorizedException();
    }

    return user;
  }
}
