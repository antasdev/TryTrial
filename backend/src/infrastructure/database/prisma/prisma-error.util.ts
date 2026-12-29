import { Prisma } from "../../../../generated/prisma/client";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function collectConstraintTokens(value: unknown, target: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === "string") {
        target.add(item.replace(/["`]/g, "").trim());
      }
    }
    return;
  }

  if (typeof value === "string") {
    target.add(value.replace(/["`]/g, "").trim());
  }
}

export function isPrismaUniqueConstraintError(
  error: unknown,
): error is Prisma.PrismaClientKnownRequestError {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

export function isPrismaRecordNotFoundError(
  error: unknown,
): error is Prisma.PrismaClientKnownRequestError {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2025"
  );
}

export function isPrismaForeignKeyConstraintError(
  error: unknown,
): error is Prisma.PrismaClientKnownRequestError {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2003"
  );
}

/**
 * Extracts unique-constraint field and index identifiers from both standard
 * Prisma `meta.target` and Prisma 7 Neon driver-adapter `meta.driverAdapterError`.
 */
export function extractUniqueConstraintFields(
  error: Prisma.PrismaClientKnownRequestError,
): string[] {
  const fields = new Set<string>();
  const meta: unknown = error.meta;

  if (!isRecord(meta)) {
    return [];
  }

  collectConstraintTokens(meta["target"], fields);
  collectDriverAdapterConstraintTokens(meta, fields);

  return Array.from(fields);
}

/**
 * Extracts foreign-key field and constraint identifiers from standard Prisma
 * `meta.field_name` / `meta.constraint` and Neon adapter `meta.driverAdapterError`.
 */
export function extractForeignKeyConstraintTokens(
  error: Prisma.PrismaClientKnownRequestError,
): string[] {
  const tokens = new Set<string>();
  const meta: unknown = error.meta;

  if (!isRecord(meta)) {
    return [];
  }

  collectConstraintTokens(meta["field_name"], tokens);
  collectConstraintTokens(meta["constraint"], tokens);
  collectDriverAdapterConstraintTokens(meta, tokens);

  return Array.from(tokens);
}

function collectDriverAdapterConstraintTokens(
  meta: Record<string, unknown>,
  target: Set<string>,
): void {
  const driverAdapterError = meta["driverAdapterError"];
  if (!isRecord(driverAdapterError)) {
    return;
  }

  const cause = driverAdapterError["cause"];
  if (!isRecord(cause)) {
    return;
  }

  const constraint = cause["constraint"];
  if (!isRecord(constraint)) {
    return;
  }

  collectConstraintTokens(constraint["fields"], target);
  collectConstraintTokens(constraint["index"], target);
}
