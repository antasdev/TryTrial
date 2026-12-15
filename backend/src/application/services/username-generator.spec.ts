import {
  buildGoogleUsernameCandidates,
  resolveGoogleDisplayName,
} from "./username-generator";

describe("Google username-generator", () => {
  it("generates base prefix followed by zero-padded sequential candidates", () => {
    const candidates = buildGoogleUsernameCandidates("rahul@example.com");

    expect(candidates[0]).toBe("rahul");
    expect(candidates[1]).toBe("rahul01");
    expect(candidates[2]).toBe("rahul02");
    expect(candidates[10]).toBe("rahul10");
    expect(candidates).toHaveLength(100);
  });

  it("sanitizes uppercase, dots, plus tags, and special characters", () => {
    const candidates = buildGoogleUsernameCandidates(
      "Rahul.Menon+kerala@Gmail.Com",
    );

    expect(candidates[0]).toBe("rahul_menon_kerala");
    expect(candidates[1]).toBe("rahul_menon_kerala01");
  });

  it("pads very short prefixes to meet the minimum 3-character length", () => {
    const candidates = buildGoogleUsernameCandidates("a@example.com");

    expect(candidates[0]).toBe("a_user");
    expect(candidates[0].length).toBeGreaterThanOrEqual(3);
  });

  it("truncates long prefixes so suffixes never exceed 50 characters", () => {
    const longLocalPart = "a".repeat(65);
    const candidates = buildGoogleUsernameCandidates(
      `${longLocalPart}@example.com`,
    );

    for (const candidate of candidates) {
      expect(candidate.length).toBeLessThanOrEqual(50);
    }
  });

  it("normalizes display name and falls back safely when missing", () => {
    expect(resolveGoogleDisplayName("  Rahul   Menon  ", "rahul")).toBe(
      "Rahul Menon",
    );
    expect(resolveGoogleDisplayName(" ", "rahul")).toBe("rahul");
    expect(resolveGoogleDisplayName("A", "ab")).toBe("ab");
    expect(resolveGoogleDisplayName(null, "a")).toBe("TryTrial Player");
  });
});
