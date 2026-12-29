import { Prisma } from "../../../../generated/prisma/client";
import {
  extractForeignKeyConstraintTokens,
  extractUniqueConstraintFields,
  isPrismaForeignKeyConstraintError,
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

  it("identifies P2003 foreign key constraint errors and extracts constraint tokens", () => {
    const fkError = makeKnownError("P2003", {
      field_name: "user_blocks_blocked_user_id_fkey",
      driverAdapterError: {
        cause: {
          kind: "ForeignKeyConstraintViolation",
          constraint: {
            index: "user_blocks_blocked_user_id_fkey",
          },
        },
      },
    });

    expect(isPrismaForeignKeyConstraintError(fkError)).toBe(true);
    expect(isPrismaForeignKeyConstraintError(makeKnownError("P2002"))).toBe(
      false,
    );
    expect(extractForeignKeyConstraintTokens(fkError)).toEqual([
      "user_blocks_blocked_user_id_fkey",
    ]);
  });
});
