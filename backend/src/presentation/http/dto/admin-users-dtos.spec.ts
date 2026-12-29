import { AccountStatus } from "../../../domain/enums/account-status.enum";
import { UserRole } from "../../../domain/enums/user-role.enum";
import { AdminListUsersQuerySchema } from "./admin-list-users-query.dto";
import { AdminSuspendUserRequestSchema } from "./admin-suspend-user-request.dto";

describe("Admin user DTO schemas", () => {
  it("parses valid query params and applies documented defaults", () => {
    expect(AdminListUsersQuerySchema.parse({})).toEqual({
      page: 1,
      limit: 20,
      sortBy: "createdAt",
      sortOrder: "desc",
    });

    expect(
      AdminListUsersQuerySchema.parse({
        page: "3",
        limit: "50",
        role: UserRole.USER,
        status: AccountStatus.BLOCKED,
        q: "  rahul  ",
        sortBy: "status",
        sortOrder: "asc",
      }),
    ).toEqual({
      page: 3,
      limit: 50,
      role: UserRole.USER,
      status: AccountStatus.BLOCKED,
      q: "rahul",
      sortBy: "status",
      sortOrder: "asc",
    });
  });

  it("rejects out-of-range pagination, non-integers, invalid sort fields, and unknown query params", () => {
    for (const badQuery of [
      { page: "0" },
      { page: "-1" },
      { page: "1.5" },
      { page: "abc" },
      { page: "" },
      { limit: "0" },
      { limit: "51" },
      { role: "SUPERADMIN" },
      { status: "DELETED" },
      { sortBy: "passwordHash" },
      { sortOrder: "sideways" },
      { q: "a".repeat(101) },
      { unknownParam: "1" },
    ]) {
      expect(() => AdminListUsersQuerySchema.parse(badQuery)).toThrow();
    }
  });

  it("validates optional suspension reason strictly", () => {
    expect(AdminSuspendUserRequestSchema.parse({})).toEqual({});
    expect(
      AdminSuspendUserRequestSchema.parse({ reason: "  Policy violation " }),
    ).toEqual({ reason: "Policy violation" });

    expect(() =>
      AdminSuspendUserRequestSchema.parse({ reason: "a".repeat(501) }),
    ).toThrow();
    expect(() =>
      AdminSuspendUserRequestSchema.parse({ unexpected: true }),
    ).toThrow();
  });
});
