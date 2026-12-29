import {
  KERALA_DISTRICTS,
  type KeralaDistrict,
} from "../enums/kerala-district.enum";
import { PlayerProfileValidationException } from "../exceptions/domain.exception";

export const MAX_PG_INT32 = 2_147_483_647;

export interface InitialPlayerPositionInput {
  positionId: string;
  isPrimary: boolean;
}

export function assertValidExperienceYears(
  experienceYears: number | null | undefined,
): void {
  if (experienceYears === undefined || experienceYears === null) {
    return;
  }

  if (
    typeof experienceYears !== "number" ||
    !Number.isFinite(experienceYears) ||
    !Number.isInteger(experienceYears)
  ) {
    throw new PlayerProfileValidationException(
      "Experience years must be a whole integer.",
      "experienceYears",
    );
  }

  if (experienceYears < 0 || experienceYears > MAX_PG_INT32) {
    throw new PlayerProfileValidationException(
      "Experience years must be a non-negative integer.",
      "experienceYears",
    );
  }
}

export function assertValidKeralaDistrict(
  district: KeralaDistrict | null | undefined,
): void {
  if (district === undefined || district === null) {
    return;
  }

  if (!KERALA_DISTRICTS.includes(district)) {
    throw new PlayerProfileValidationException(
      "District must be one of the 14 approved Kerala districts.",
      "district",
    );
  }
}

export function assertValidInitialPositions(
  positions: readonly InitialPlayerPositionInput[] | undefined,
): void {
  if (!positions || positions.length === 0) {
    return;
  }

  const seenIds = new Set<string>();
  let primaryCount = 0;

  for (const item of positions) {
    if (seenIds.has(item.positionId)) {
      throw new PlayerProfileValidationException(
        "Duplicate positionId values are not allowed.",
        "positions",
      );
    }
    seenIds.add(item.positionId);

    if (item.isPrimary) {
      primaryCount += 1;
      if (primaryCount > 1) {
        throw new PlayerProfileValidationException(
          "At most one primary playing position may be specified.",
          "positions",
        );
      }
    }
  }
}

export function assertValidUniqueIds(
  ids: readonly string[] | undefined,
  field: string,
): void {
  if (!ids || ids.length === 0) {
    return;
  }

  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) {
      throw new PlayerProfileValidationException(
        `Duplicate ${field} entries are not allowed.`,
        field,
      );
    }
    seen.add(id);
  }
}

export function assertValidExperienceRange(
  minExperience: number | undefined,
  maxExperience: number | undefined,
): void {
  assertValidExperienceYears(minExperience);
  assertValidExperienceYears(maxExperience);

  if (
    minExperience !== undefined &&
    maxExperience !== undefined &&
    minExperience > maxExperience
  ) {
    throw new PlayerProfileValidationException(
      "minExperience must not exceed maxExperience.",
      "minExperience",
    );
  }
}
