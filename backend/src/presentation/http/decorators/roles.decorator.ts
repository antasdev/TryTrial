import { SetMetadata } from "@nestjs/common";
import type { UserRole } from "../../../domain/enums/user-role.enum";

export const ROLES_KEY = "roles";

/**
 * Attaches required platform UserRole metadata to a route handler or controller
 * for enforcement by RolesGuard after JwtAuthGuard authenticates request.user.
 */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
