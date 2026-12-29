import {
  BlockedUserIdParamsSchema,
  BlockUserRequestSchema,
  ListBlockedUsersQuerySchema,
} from "./user-block-dtos";

describe("UserBlock DTO schemas", () => {
  const validUuidUpper = "550E8400-E29B-41D4-A716-446655440001";
  const validUuidLower = "550e8400-e29b-41d4-a716-446655440001";

  describe("BlockUserRequestSchema", () => {
    it("trims and normalizes valid blockedUserId UUID", () => {
      const parsed = BlockUserRequestSchema.parse({
        blockedUserId: `  ${validUuidUpper}  `,
      });
      expect(parsed).toEqual({ blockedUserId: validUuidLower });
    });

    it("rejects extra fields such as client-supplied blockerUserId", () => {
      expect(() =>
        BlockUserRequestSchema.parse({
          blockedUserId: validUuidLower,
          blockerUserId: "550e8400-e29b-41d4-a716-446655440000",
        }),
      ).toThrow();
    });

    it("rejects invalid UUIDs and non-string values", () => {
      expect(() =>
        BlockUserRequestSchema.parse({ blockedUserId: "not-a-uuid" }),
      ).toThrow();
      expect(() =>
        BlockUserRequestSchema.parse({ blockedUserId: 12345 }),
      ).toThrow();
    });
  });

  describe("BlockedUserIdParamsSchema", () => {
    it("accepts valid UUID param and rejects malformed UUID", () => {
      expect(
        BlockedUserIdParamsSchema.parse({ blockedUserId: validUuidUpper }),
      ).toEqual({ blockedUserId: validUuidLower });

      expect(() =>
        BlockedUserIdParamsSchema.parse({ blockedUserId: "bad-id" }),
      ).toThrow();
    });
  });

  describe("ListBlockedUsersQuerySchema", () => {
    it("applies defaults and parses valid integer strings", () => {
      expect(ListBlockedUsersQuerySchema.parse({})).toEqual({
        page: 1,
        limit: 20,
      });
      expect(
        ListBlockedUsersQuerySchema.parse({ page: "2", limit: "15" }),
      ).toEqual({
        page: 2,
        limit: 15,
      });
    });

    it("rejects zero, negative, fractional, oversized limit, and unknown query params", () => {
      for (const bad of [
        { page: 0 },
        { page: "1.5" },
        { limit: 0 },
        { limit: 51 },
        { limit: "2.5" },
        { extra: "x" },
      ]) {
        expect(() => ListBlockedUsersQuerySchema.parse(bad)).toThrow();
      }
    });
  });
});
