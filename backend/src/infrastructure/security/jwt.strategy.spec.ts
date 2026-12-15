import type { Request } from "express";
import type { AuthenticateAccessTokenUseCase } from "../../application/use-cases/authenticate-access-token.use-case";
import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";
import { AccessTokenUnauthorizedException } from "../../domain/exceptions/domain.exception";
import { JwtStrategy } from "./jwt.strategy";

describe("JwtStrategy", () => {
  const authenticatedUser = {
    userId: "550e8400-e29b-41d4-a716-446655440000",
    email: "rahul@example.com",
    role: UserRole.USER,
    status: AccountStatus.ACTIVE,
  };

  let useCase: jest.Mocked<Pick<AuthenticateAccessTokenUseCase, "execute">>;
  let strategy: JwtStrategy;

  beforeEach(() => {
    useCase = {
      execute: jest.fn().mockResolvedValue(authenticatedUser),
    };
    strategy = new JwtStrategy(
      useCase as unknown as AuthenticateAccessTokenUseCase,
    );
  });

  it("delegates validate() to AuthenticateAccessTokenUseCase", async () => {
    const result = await strategy.validate("bearer-access-jwt");

    expect(useCase.execute).toHaveBeenCalledWith({
      accessToken: "bearer-access-jwt",
    });
    expect(result).toEqual(authenticatedUser);
  });

  it("extracts Bearer tokens and handles missing headers, successes, and errors", async () => {
    const failSpy = jest.fn();
    const successSpy = jest.fn();
    const errorSpy = jest.fn();
    strategy.fail = failSpy;
    strategy.success = successSpy;
    strategy.error = errorSpy;

    strategy.authenticate({ headers: {} } as unknown as Request);
    expect(failSpy).toHaveBeenCalledWith(
      expect.any(AccessTokenUnauthorizedException),
    );
    expect(useCase.execute).not.toHaveBeenCalled();

    strategy.authenticate({
      headers: { authorization: "Bearer valid-jwt-token" },
    } as unknown as Request);
    await new Promise((resolve) => setImmediate(resolve));
    expect(successSpy).toHaveBeenCalledWith(authenticatedUser, undefined);

    useCase.execute.mockRejectedValueOnce(new Error("Redis unavailable"));
    strategy.authenticate({
      headers: { authorization: "Bearer valid-jwt-token" },
    } as unknown as Request);
    await new Promise((resolve) => setImmediate(resolve));
    expect(errorSpy).toHaveBeenCalledWith(expect.any(Error));
  });
});
