import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { AuthenticatedUser } from "../../../application/dto/authenticated-user.dto";
import { UserRole } from "../../../domain/enums/user-role.enum";
import {
  AccessTokenUnauthorizedException,
  ForbiddenActionException,
} from "../../../domain/exceptions/domain.exception";
import { ROLES_KEY } from "../decorators/roles.decorator";

/**
 * Enforces platform role-based access control using @Roles(...) metadata on
 * requests authenticated by JwtAuthGuard / JwtStrategy.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser }>();

    if (!request.user) {
      throw new AccessTokenUnauthorizedException();
    }

    if (
      typeof request.user.role !== "string" ||
      !requiredRoles.includes(request.user.role)
    ) {
      throw new ForbiddenActionException();
    }

    return true;
  }
}
