import { z } from "zod";

const FORBIDDEN_SENSITIVE_KEYS = new Set([
  "otp",
  "otphash",
  "otp_hash",
  "resettoken",
  "reset_token",
  "reseturl",
  "reset_url",
  "verificationtoken",
  "verification_token",
  "password",
  "passwordhash",
  "password_hash",
  "accesstoken",
  "access_token",
  "refreshtoken",
  "refresh_token",
]);

const sanitizeSingleLineText = (value: string): string =>
  value.replace(/[\r\n]+/g, " ").trim();

const safeHttpUrlSchema = z
  .string()
  .trim()
  .url()
  .max(1024)
  .refine(
    (value) => value.startsWith("https://") || value.startsWith("http://"),
    "URL must use http or https scheme.",
  );

const baseRecipientFields = {
  to: z.string().trim().email().max(255),
  displayName: z
    .string()
    .transform(sanitizeSingleLineText)
    .pipe(z.string().min(1).max(120)),
};

const accountVerifiedEmailSchema = z
  .object({
    type: z.literal("ACCOUNT_VERIFIED"),
    ...baseRecipientFields,
  })
  .strict();

const clubInvitationEmailSchema = z
  .object({
    type: z.literal("CLUB_INVITATION"),
    ...baseRecipientFields,
    clubName: z
      .string()
      .transform(sanitizeSingleLineText)
      .pipe(z.string().min(1).max(150)),
    inviterName: z
      .string()
      .transform(sanitizeSingleLineText)
      .pipe(z.string().min(1).max(120)),
    invitationUrl: safeHttpUrlSchema.optional(),
  })
  .strict();

const trialRegistrationConfirmedEmailSchema = z
  .object({
    type: z.literal("TRIAL_REGISTRATION_CONFIRMED"),
    ...baseRecipientFields,
    trialTitle: z
      .string()
      .transform(sanitizeSingleLineText)
      .pipe(z.string().min(1).max(180)),
    clubName: z
      .string()
      .transform(sanitizeSingleLineText)
      .pipe(z.string().min(1).max(150)),
    trialDateIso: z
      .string()
      .trim()
      .refine((value) => !Number.isNaN(Date.parse(value)), {
        message: "trialDateIso must be a valid ISO timestamp.",
      }),
  })
  .strict();

const trialApplicationStatusEmailSchema = z
  .object({
    type: z.literal("TRIAL_APPLICATION_STATUS"),
    ...baseRecipientFields,
    trialTitle: z
      .string()
      .transform(sanitizeSingleLineText)
      .pipe(z.string().min(1).max(180)),
    clubName: z
      .string()
      .transform(sanitizeSingleLineText)
      .pipe(z.string().min(1).max(150)),
    decision: z.enum(["SELECTED", "REJECTED", "WAITLISTED"]),
  })
  .strict();

export const transactionalEmailJobPayloadSchema = z
  .discriminatedUnion("type", [
    accountVerifiedEmailSchema,
    clubInvitationEmailSchema,
    trialRegistrationConfirmedEmailSchema,
    trialApplicationStatusEmailSchema,
  ])
  .superRefine((value, ctx) => {
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_SENSITIVE_KEYS.has(key.toLowerCase())) {
        ctx.addIssue({
          code: "custom",
          message: `Forbidden sensitive key '${key}' is not permitted in queued email payloads.`,
        });
      }
    }
  });

export type TransactionalEmailJobPayload = z.infer<
  typeof transactionalEmailJobPayloadSchema
>;

export function parseTransactionalEmailJobPayload(
  input: unknown,
): TransactionalEmailJobPayload {
  if (typeof input === "object" && input !== null) {
    for (const key of Object.keys(input)) {
      if (FORBIDDEN_SENSITIVE_KEYS.has(key.toLowerCase())) {
        throw new Error(
          `Forbidden sensitive field '${key}' is not allowed in queued email payloads.`,
        );
      }
    }
  }

  return transactionalEmailJobPayloadSchema.parse(input);
}

export function safeParseTransactionalEmailJobPayload(input: unknown): {
  success: boolean;
  data?: TransactionalEmailJobPayload;
} {
  try {
    const data = parseTransactionalEmailJobPayload(input);
    return { success: true, data };
  } catch {
    return { success: false };
  }
}
