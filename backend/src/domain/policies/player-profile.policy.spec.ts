import { KeralaDistrict } from "../enums/kerala-district.enum";
import { PlayerProfileValidationException } from "../exceptions/domain.exception";
import {
  assertValidExperienceYears,
  assertValidInitialPositions,
  assertValidKeralaDistrict,
  assertValidUniqueIds,
} from "./player-profile.policy";

describe("player-profile.policy", () => {
  it("accepts null, undefined, 0, and positive integers for experienceYears and rejects floats/negatives", () => {
    expect(() => assertValidExperienceYears(undefined)).not.toThrow();
    expect(() => assertValidExperienceYears(null)).not.toThrow();
    expect(() => assertValidExperienceYears(0)).not.toThrow();
    expect(() => assertValidExperienceYears(15)).not.toThrow();

    for (const invalid of [-1, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => assertValidExperienceYears(invalid)).toThrow(
        PlayerProfileValidationException,
      );
    }
  });

  it("validates approved KeralaDistrict enum values", () => {
    expect(() => assertValidKeralaDistrict(undefined)).not.toThrow();
    expect(() => assertValidKeralaDistrict(null)).not.toThrow();
    expect(() =>
      assertValidKeralaDistrict(KeralaDistrict.Ernakulam),
    ).not.toThrow();

    expect(() =>
      assertValidKeralaDistrict("Mumbai" as unknown as KeralaDistrict),
    ).toThrow(PlayerProfileValidationException);
  });

  it("rejects duplicate initial positions and more than one primary position", () => {
    expect(() =>
      assertValidInitialPositions([
        { positionId: "pos-1", isPrimary: true },
        { positionId: "pos-2", isPrimary: false },
      ]),
    ).not.toThrow();

    expect(() =>
      assertValidInitialPositions([
        { positionId: "pos-1", isPrimary: true },
        { positionId: "pos-1", isPrimary: false },
      ]),
    ).toThrow(PlayerProfileValidationException);

    expect(() =>
      assertValidInitialPositions([
        { positionId: "pos-1", isPrimary: true },
        { positionId: "pos-2", isPrimary: true },
      ]),
    ).toThrow(PlayerProfileValidationException);
  });

  it("rejects duplicate IDs in skillIds", () => {
    expect(() => assertValidUniqueIds(["s1", "s2"], "skillIds")).not.toThrow();
    expect(() => assertValidUniqueIds(["s1", "s1"], "skillIds")).toThrow(
      PlayerProfileValidationException,
    );
  });
});
