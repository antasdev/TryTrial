import { Inject, Injectable } from "@nestjs/common";
import { PassportStrategy } from "@nestjs/passport";
import type { Request } from "express";
import { ExtractJwt } from "passport-jwt";
import type { AuthenticatedUser } from "../../application/dto/authenticated-user.dto";
import {
  AUTHENTICATE_ACCESS_TOKEN_USE_CASE,
  type IAuthenticateAccessTokenUseCase,
} from "../../application/interfaces/authenticate-access-token-use-case.interface";
import { AccessTokenUnauthorizedException } from "../../domain/exceptions/domain.exception";

type PassportVerifyDone = (
  err: unknown,
  user?: unknown,
  info?: unknown,
) => void;

class PassportBearerStrategyBase {
  name = "jwt";
  private readonly extractBearer = ExtractJwt.fromAuthHeaderAsBearerToken();

  // Passport attaches `success`, `fail`, and `error` dynamically per request clone.
  success!: (user: unknown, info?: unknown) => void;
  fail!: (challenge?: unknown, status?: number) => void;
  error!: (err: unknown) => void;

  constructor(
    private readonly verifyFn: (
      accessToken: string,
      done: PassportVerifyDone,
    ) => void,
  ) {}

  authenticate(req: Request): void {
    const accessToken = this.extractBearer(req);
    if (!accessToken) {
      this.fail(new AccessTokenUnauthorizedException());
      return;
    }

    this.verifyFn(accessToken, (err, user, info) => {
      if (err) {
        this.error(err);
        return;
      }
      if (!user) {
        this.fail(info ?? new AccessTokenUnauthorizedException());
        return;
      }
      this.success(user, info);
    });
  }
}

/**
 * Passport JWT strategy that delegates Bearer access-token verification,
 * Redis revocation lookup, and PostgreSQL status checks via IAuthenticateAccessTokenUseCase.
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(
  PassportBearerStrategyBase,
  "jwt",
) {
  constructor(
    @Inject(AUTHENTICATE_ACCESS_TOKEN_USE_CASE)
    private readonly authenticateAccessTokenUseCase: IAuthenticateAccessTokenUseCase,
  ) {
    super();
  }

  async validate(accessToken: string): Promise<AuthenticatedUser> {
    return this.authenticateAccessTokenUseCase.execute({ accessToken });
  }
}
