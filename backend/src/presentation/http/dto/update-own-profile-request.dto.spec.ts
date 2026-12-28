import { UpdateOwnProfileRequestSchema } from "./update-own-profile-request.dto";

describe("UpdateOwnProfileRequestSchema", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("accepts valid full update and preserves normalization", () => {
    const parsed = UpdateOwnProfileRequestSchema.parse({
      userName: "   Rahul_Menon09   ",
      displayName: "   Mary-Jane O'Connor   ",
      phoneNo: "  +91 (987) 654-3210  ",
      dateOfBirth: "2002-05-14",
      bio: "  Attacking midfielder based in Kochi  ",
      location: "  Kochi, Kerala  ",
      showOnlineStatus: false,
    });

    expect(parsed).toEqual({
      userName: "rahul_menon09",
      displayName: "Mary-Jane O'Connor",
      phoneNo: "+91 (987) 654-3210",
      dateOfBirth: "2002-05-14",
      bio: "Attacking midfielder based in Kochi",
      location: "Kochi, Kerala",
      showOnlineStatus: false,
    });
  });

  it("accepts single-field partial updates and preserves omitted fields as undefined", () => {
    const parsed = UpdateOwnProfileRequestSchema.parse({
      location: "Thrissur, Kerala",
    });

    expect(parsed).toEqual({
      location: "Thrissur, Kerala",
    });
    expect("userName" in parsed).toBe(false);
    expect("phoneNo" in parsed).toBe(false);
    expect("dateOfBirth" in parsed).toBe(false);
  });

  it("accepts explicit null only for nullable fields and rejects null for required fields", () => {
    const cleared = UpdateOwnProfileRequestSchema.parse({
      phoneNo: null,
      dateOfBirth: null,
      bio: null,
      location: null,
    });
    expect(cleared).toEqual({
      phoneNo: null,
      dateOfBirth: null,
      bio: null,
      location: null,
    });

    expect(
      UpdateOwnProfileRequestSchema.safeParse({ userName: null }).success,
    ).toBe(false);
    expect(
      UpdateOwnProfileRequestSchema.safeParse({ displayName: null }).success,
    ).toBe(false);
    expect(
      UpdateOwnProfileRequestSchema.safeParse({ showOnlineStatus: null })
        .success,
    ).toBe(false);
  });

  it("validates userName rules consistently with registration", () => {
    expect(
      UpdateOwnProfileRequestSchema.safeParse({ userName: "player_123" })
        .success,
    ).toBe(true);
    expect(
      UpdateOwnProfileRequestSchema.safeParse({ userName: "123456" }).success,
    ).toBe(false);
    expect(
      UpdateOwnProfileRequestSchema.safeParse({ userName: "____" }).success,
    ).toBe(false);
    expect(
      UpdateOwnProfileRequestSchema.safeParse({ userName: "ab" }).success,
    ).toBe(false);
    expect(
      UpdateOwnProfileRequestSchema.safeParse({ userName: "a".repeat(51) })
        .success,
    ).toBe(false);
    expect(
      UpdateOwnProfileRequestSchema.safeParse({ userName: "player 123" })
        .success,
    ).toBe(false);
  });

  it("validates displayName including international names and rejects symbol-only/number-only values", () => {
    for (const valid of ["José García", "രാഹുൽ മേനോൻ", "O'Connor", "Mary-Jane"]) {
      expect(
        UpdateOwnProfileRequestSchema.safeParse({ displayName: valid }).success,
      ).toBe(true);
    }

    for (const invalid of ["A", "A".repeat(101), "__%^", "123456"]) {
      expect(
        UpdateOwnProfileRequestSchema.safeParse({ displayName: invalid })
          .success,
      ).toBe(false);
    }
  });

  it("validates flexible international phoneNo and rejects invalid phone formats", () => {
    for (const valid of [
      "+919876543210",
      "+1 (415) 555-0199",
      "0484-234 5678",
      "1".repeat(20),
    ]) {
      expect(
        UpdateOwnProfileRequestSchema.safeParse({ phoneNo: valid }).success,
      ).toBe(true);
    }

    for (const invalid of ["---", "abc123", "1".repeat(21)]) {
      expect(
        UpdateOwnProfileRequestSchema.safeParse({ phoneNo: invalid }).success,
      ).toBe(false);
    }
  });

  it("validates strict calendar dateOfBirth, rejects future dates, and enforces accurate 13th-birthday minimum age", () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-12-22T12:00:00.000Z"));

    // Exact 13th birthday today -> valid
    expect(
      UpdateOwnProfileRequestSchema.safeParse({ dateOfBirth: "2013-12-22" })
        .success,
    ).toBe(true);
    // Leap day valid in 2000
    expect(
      UpdateOwnProfileRequestSchema.safeParse({ dateOfBirth: "2000-02-29" })
        .success,
    ).toBe(true);

    // 1 day shy of 13th birthday -> rejected
    expect(
      UpdateOwnProfileRequestSchema.safeParse({ dateOfBirth: "2013-12-23" })
        .success,
    ).toBe(false);
    // Future date -> rejected
    expect(
      UpdateOwnProfileRequestSchema.safeParse({ dateOfBirth: "2027-01-01" })
        .success,
    ).toBe(false);
    // Invalid calendar dates and formats -> rejected
    for (const badDate of [
      "2001-02-29",
      "2026-04-31",
      "2001-5-14",
      "2001-05-14T00:00:00.000Z",
    ]) {
      expect(
        UpdateOwnProfileRequestSchema.safeParse({ dateOfBirth: badDate })
          .success,
      ).toBe(false);
    }
  });

  it("enforces bio and location lengths and rejects non-boolean showOnlineStatus", () => {
    expect(
      UpdateOwnProfileRequestSchema.safeParse({ bio: "a".repeat(500) }).success,
    ).toBe(true);
    expect(
      UpdateOwnProfileRequestSchema.safeParse({ bio: "a".repeat(501) }).success,
    ).toBe(false);

    expect(
      UpdateOwnProfileRequestSchema.safeParse({ location: "a".repeat(150) })
        .success,
    ).toBe(true);
    expect(
      UpdateOwnProfileRequestSchema.safeParse({ location: "a".repeat(151) })
        .success,
    ).toBe(false);

    expect(
      UpdateOwnProfileRequestSchema.safeParse({ showOnlineStatus: "true" })
        .success,
    ).toBe(false);
    expect(
      UpdateOwnProfileRequestSchema.safeParse({ showOnlineStatus: 1 }).success,
    ).toBe(false);
  });

  it("rejects empty strings on all string fields, empty objects, and unknown/system-managed fields", () => {
    for (const field of [
      "userName",
      "displayName",
      "phoneNo",
      "dateOfBirth",
      "bio",
      "location",
    ]) {
      expect(
        UpdateOwnProfileRequestSchema.safeParse({ [field]: "" }).success,
      ).toBe(false);
      expect(
        UpdateOwnProfileRequestSchema.safeParse({ [field]: "   " }).success,
      ).toBe(false);
    }

    expect(UpdateOwnProfileRequestSchema.safeParse({}).success).toBe(false);

    for (const forbidden of [
      { id: "uuid", displayName: "Valid Name" },
      { userId: "uuid", displayName: "Valid Name" },
      { email: "new@example.com" },
      { role: "ADMIN" },
      { status: "ACTIVE" },
      { profileImage: "https://cdn.example.com/x.png" },
      { lastSeenAt: "2026-12-20T00:00:00.000Z" },
      { createdAt: "2026-12-20T00:00:00.000Z" },
      { updatedAt: "2026-12-20T00:00:00.000Z" },
      { extraUnknownField: "nope", location: "Kochi" },
    ]) {
      expect(UpdateOwnProfileRequestSchema.safeParse(forbidden).success).toBe(
        false,
      );
    }
  });
});
