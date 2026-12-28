import { createZodDto } from "nestjs-zod";
import { z } from "zod";
import { RegisterRequestSchema } from "./register-request.dto";

const MINIMUM_PROFILE_AGE_YEARS = 13;
const ISO_DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

interface CalendarDateParts {
  year: number;
  month: number;
  day: number;
}

function parseStrictCalendarDate(value: string): CalendarDateParts | null {
  if (!ISO_DATE_ONLY_PATTERN.test(value)) {
    return null;
  }

  const [yearStr, monthStr, dayStr] = value.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

function getCurrentUtcCalendarDate(now: Date = new Date()): CalendarDateParts {
  return {
    year: now.getUTCFullYear(),
    month: now.getUTCMonth() + 1,
    day: now.getUTCDate(),
  };
}

function isFutureDate(
  dob: CalendarDateParts,
  today: CalendarDateParts,
): boolean {
  if (dob.year !== today.year) {
    return dob.year > today.year;
  }
  if (dob.month !== today.month) {
    return dob.month > today.month;
  }
  return dob.day > today.day;
}

function calculateAgeInYears(
  dob: CalendarDateParts,
  today: CalendarDateParts,
): number {
  let age = today.year - dob.year;
  if (
    today.month < dob.month ||
    (today.month === dob.month && today.day < dob.day)
  ) {
    age -= 1;
  }
  return age;
}

export const UpdateOwnProfileRequestSchema = z
  .object({
    userName: RegisterRequestSchema.shape.userName.optional(),
    displayName: RegisterRequestSchema.shape.displayName.optional(),
    phoneNo: z
      .string({ error: "Phone number must be a string." })
      .trim()
      .min(1, "Phone number must not be empty.")
      .max(20, "Phone number must not exceed 20 characters.")
      .regex(
        /^[0-9+\-\s()]+$/,
        "Phone number may contain only digits, +, spaces, hyphens, and parentheses.",
      )
      .refine((value) => /\d/.test(value), {
        message: "Phone number must contain at least one digit.",
      })
      .nullable()
      .optional(),
    dateOfBirth: z
      .string({ error: "Date of birth must be a string in YYYY-MM-DD format." })
      .superRefine((value, ctx) => {
        const parsed = parseStrictCalendarDate(value);
        if (!parsed) {
          ctx.addIssue({
            code: "custom",
            message: "Date of birth must be a valid YYYY-MM-DD calendar date.",
          });
          return;
        }

        const today = getCurrentUtcCalendarDate();
        if (isFutureDate(parsed, today)) {
          ctx.addIssue({
            code: "custom",
            message: "Date of birth cannot be in the future.",
          });
          return;
        }

        if (calculateAgeInYears(parsed, today) < MINIMUM_PROFILE_AGE_YEARS) {
          ctx.addIssue({
            code: "custom",
            message: "User must be at least 13 years old.",
          });
        }
      })
      .nullable()
      .optional(),
    bio: z
      .string({ error: "Bio must be a string." })
      .trim()
      .min(1, "Bio must not be empty.")
      .max(500, "Bio must not exceed 500 characters.")
      .nullable()
      .optional(),
    location: z
      .string({ error: "Location must be a string." })
      .trim()
      .min(1, "Location must not be empty.")
      .max(150, "Location must not exceed 150 characters.")
      .nullable()
      .optional(),
    showOnlineStatus: z
      .boolean({ error: "Show online status must be a boolean." })
      .optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.userName !== undefined ||
      data.displayName !== undefined ||
      data.phoneNo !== undefined ||
      data.dateOfBirth !== undefined ||
      data.bio !== undefined ||
      data.location !== undefined ||
      data.showOnlineStatus !== undefined,
    {
      message: "At least one profile field must be provided.",
    },
  );

export class UpdateOwnProfileRequestDto extends createZodDto(
  UpdateOwnProfileRequestSchema,
) {}
