import { Prisma } from "../../../../generated/prisma/client";
import {
  extractUniqueConstraintFields,
  isPrismaUniqueConstraintError,
} from "./prisma-error.util";

describe("prisma-error.util", () => {
  const makeKnownError = (
    code: string,
    meta?: Record<string, unknown>,
  ): Prisma.PrismaClientKnownRequestError =>
    new Prisma.PrismaClientKnownRequestError("Prisma error", {
      code,
      clientVersion: "7.10.1",
      meta,
    });

  it("identifies P2002 unique constraint errors only", () => {
    expect(isPrismaUniqueConstraintError(makeKnownError("P2002"))).toBe(true);
    expect(isPrismaUniqueConstraintError(makeKnownError("P2025"))).toBe(false);
    expect(isPrismaUniqueConstraintError(new Error("generic"))).toBe(false);
  });

  it("extracts fields from meta.target array and string", () => {
    expect(
      extractUniqueConstraintFields(
        makeKnownError("P2002", { target: ["name", "district"] }),
      ),
    ).toEqual(["name", "district"]);

    expect(
      extractUniqueConstraintFields(
        makeKnownError("P2002", { target: "users_email_key" }),
      ),
    ).toEqual(["users_email_key"]);
  });

  it("extracts fields and index from Prisma 7 Neon driverAdapterError", () => {
    const error = makeKnownError("P2002", {
      driverAdapterError: {
        cause: {
          kind: "UniqueConstraintViolation",
          constraint: {
            fields: ['"email"', '"user_name"'],
            index: "users_email_key",
          },
        },
      },
    });

    expect(extractUniqueConstraintFields(error)).toEqual([
      "email",
      "user_name",
      "users_email_key",
    ]);
  });

  it("returns empty array when meta is missing or malformed", () => {
    expect(extractUniqueConstraintFields(makeKnownError("P2002"))).toEqual([]);
    expect(
      extractUniqueConstraintFields(
        makeKnownError("P2002", { driverAdapterError: null }),
      ),
    ).toEqual([]);
  });
});
