import { RegisterRequestSchema } from "./register-request.dto";

describe("RegisterRequestSchema", () => {
  const validPayload = {
    email: "  Rahul@Example.COM  ",
    password: "StrongPassword!123",
    userName: "player_123",
    displayName: "Rahul Menon",
  };

  describe("userName validation", () => {
    it("trims leading and trailing whitespace and normalizes to lowercase", () => {
      expect(
        RegisterRequestSchema.parse({
          ...validPayload,
          userName: "   Player123",
        }).userName,
      ).toBe("player123");

      expect(
        RegisterRequestSchema.parse({
          ...validPayload,
          userName: "Player123   ",
        }).userName,
      ).toBe("player123");

      expect(
        RegisterRequestSchema.parse({
          ...validPayload,
          userName: "  Player_123  ",
        }).userName,
      ).toBe("player_123");
    });

    it("enforces minimum and maximum username lengths", () => {
      expect(
        RegisterRequestSchema.safeParse({
          ...validPayload,
          userName: "a".repeat(3),
        }).success,
      ).toBe(true);

      expect(
        RegisterRequestSchema.safeParse({
          ...validPayload,
          userName: "a".repeat(50),
        }).success,
      ).toBe(true);

      expect(
        RegisterRequestSchema.safeParse({
          ...validPayload,
          userName: "ab",
        }).success,
      ).toBe(false);

      expect(
        RegisterRequestSchema.safeParse({
          ...validPayload,
          userName: "a".repeat(51),
        }).success,
      ).toBe(false);
    });

    it.each([
      ["empty string", ""],
      ["whitespace only", "   "],
      ["symbol-only", "__%^"],
      ["underscore-only", "____"],
      ["numeric-only", "123456"],
      ["digits and underscores without letters", "__123__"],
      ["internal spaces", "player 123"],
      ["hyphen not supported", "player-123"],
    ])("rejects invalid username (%s)", (_label, userName) => {
      const result = RegisterRequestSchema.safeParse({
        ...validPayload,
        userName,
      });
      expect(result.success).toBe(false);
    });
  });

  describe("displayName validation", () => {
    it("trims leading and trailing whitespace", () => {
      expect(
        RegisterRequestSchema.parse({
          ...validPayload,
          displayName: "   John Doe",
        }).displayName,
      ).toBe("John Doe");

      expect(
        RegisterRequestSchema.parse({
          ...validPayload,
          displayName: "John Doe   ",
        }).displayName,
      ).toBe("John Doe");
    });

    it.each([
      "John Doe",
      "Mary-Jane",
      "O'Connor",
      "O’Connor",
      "Dr. A. J. Silva",
      "José García",
      "രാഹുൽ മേനോൻ",
      "राम शर्मा",
    ])("accepts legitimate display name: %s", (displayName) => {
      const result = RegisterRequestSchema.safeParse({
        ...validPayload,
        displayName,
      });
      expect(result.success).toBe(true);
    });

    it("enforces minimum and maximum display name lengths", () => {
      expect(
        RegisterRequestSchema.safeParse({
          ...validPayload,
          displayName: "Ab",
        }).success,
      ).toBe(true);

      expect(
        RegisterRequestSchema.safeParse({
          ...validPayload,
          displayName: "A".repeat(100),
        }).success,
      ).toBe(true);

      expect(
        RegisterRequestSchema.safeParse({
          ...validPayload,
          displayName: "A",
        }).success,
      ).toBe(false);

      expect(
        RegisterRequestSchema.safeParse({
          ...validPayload,
          displayName: "A".repeat(101),
        }).success,
      ).toBe(false);
    });

    it.each([
      ["empty string", ""],
      ["whitespace only", "   "],
      ["symbol-only", "__%^"],
      ["punctuation-only", "---"],
      ["numeric-only", "123456"],
      ["underscore character", "John_Doe"],
      ["disallowed symbols", "John$123"],
    ])("rejects invalid display name (%s)", (_label, displayName) => {
      const result = RegisterRequestSchema.safeParse({
        ...validPayload,
        displayName,
      });
      expect(result.success).toBe(false);
    });
  });

  it("requires non-missing string fields", () => {
    const result = RegisterRequestSchema.safeParse({});
    expect(result.success).toBe(false);
    if (!result.success) {
      const fields = result.error.issues.map((issue) => issue.path.join("."));
      expect(fields).toEqual(
        expect.arrayContaining(["email", "password", "userName", "displayName"]),
      );
    }
  });
});
