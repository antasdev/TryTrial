import type { ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { AuthenticatedUser } from "../../../application/dto/authenticated-user.dto";
import { AccountStatus } from "../../../domain/enums/account-status.enum";
import { UserRole } from "../../../domain/enums/user-role.enum";
import {
  AccessTokenUnauthorizedException,
  ForbiddenActionException,
} from "../../../domain/exceptions/domain.exception";
import { ROLES_KEY, Roles } from "../decorators/roles.decorator";
import { RolesGuard } from "./roles.guard";

describe("RolesGuard", () => {
  const createContext = (
    user: unknown,
    handler: () => void = () => undefined,
    controllerClass: new () => unknown = class DummyController {},
  ): ExecutionContext =>
    ({
      getHandler: () => handler,
      getClass: () => controllerClass,
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    }) as unknown as ExecutionContext;

  it("allows routes with no @Roles metadata", () => {
    const guard = new RolesGuard(new Reflector());
    expect(guard.canActivate(createContext(undefined))).toBe(true);
  });

  it("allows authenticated users whose role matches @Roles metadata", () => {
    class TestController {
      @Roles(UserRole.ADMIN)
      adminOnly(): void {}
    }

    const adminUser: AuthenticatedUser = {
      userId: "550e8400-e29b-41d4-a716-446655440000",
      email: "admin@example.com",
      role: UserRole.ADMIN,
      status: AccountStatus.ACTIVE,
    };

    const guard = new RolesGuard(new Reflector());
    expect(
      guard.canActivate(
        createContext(
          adminUser,
          TestController.prototype.adminOnly,
          TestController,
        ),
      ),
    ).toBe(true);
    expect(
      Reflect.getMetadata(ROLES_KEY, TestController.prototype.adminOnly),
    ).toEqual([UserRole.ADMIN]);
  });

  it("throws AccessTokenUnauthorizedException when request.user is missing on role-protected route", () => {
    class TestController {
      @Roles(UserRole.ADMIN)
      adminOnly(): void {}
    }

    const guard = new RolesGuard(new Reflector());
    expect(() =>
      guard.canActivate(
        createContext(
          undefined,
          TestController.prototype.adminOnly,
          TestController,
        ),
      ),
    ).toThrow(AccessTokenUnauthorizedException);
  });

  it("throws ForbiddenActionException for USER accounts or missing role claims", () => {
    @Roles(UserRole.ADMIN)
    class AdminController {
      handler(): void {}
    }

    const guard = new RolesGuard(new Reflector());

    const normalUser: AuthenticatedUser = {
      userId: "550e8400-e29b-41d4-a716-446655440001",
      email: "player@example.com",
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
    };
    expect(() =>
      guard.canActivate(
        createContext(
          normalUser,
          AdminController.prototype.handler,
          AdminController,
        ),
      ),
    ).toThrow(ForbiddenActionException);

    const missingRoleUser = {
      userId: "550e8400-e29b-41d4-a716-446655440002",
      email: "broken@example.com",
      status: AccountStatus.ACTIVE,
    };
    expect(() =>
      guard.canActivate(
        createContext(
          missingRoleUser,
          AdminController.prototype.handler,
          AdminController,
        ),
      ),
    ).toThrow(ForbiddenActionException);
  });
});
