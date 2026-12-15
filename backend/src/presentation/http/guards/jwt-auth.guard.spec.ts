import { AccountStatus } from "../../../domain/enums/account-status.enum";
import { UserRole } from "../../../domain/enums/user-role.enum";
import {
  AccessTokenUnauthorizedException,
  AccountSuspendedException,
} from "../../../domain/exceptions/domain.exception";
import { JwtAuthGuard } from "./jwt-auth.guard";

describe("JwtAuthGuard", () => {
  let guard: JwtAuthGuard;

  beforeEach(() => {
    guard = new JwtAuthGuard();
  });

  it("returns authenticated user when verification succeeds", () => {
    const user = {
      userId: "550e8400-e29b-41d4-a716-446655440000",
      email: "rahul@example.com",
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
    };

    expect(guard.handleRequest(null, user)).toEqual(user);
  });

  it("preserves domain and infrastructure errors instead of converting them to 401", () => {
    const suspended = new AccountSuspendedException();
    const infraError = new Error("Redis connection failed");

    expect(() => guard.handleRequest(suspended, false)).toThrow(suspended);
    expect(() => guard.handleRequest(infraError, false)).toThrow(infraError);
  });

  it("throws AccessTokenUnauthorizedException when no error and no user are provided", () => {
    expect(() => guard.handleRequest(null, false)).toThrow(
      AccessTokenUnauthorizedException,
    );
  });
});
