import * as argon2 from "argon2";
import { Argon2PasswordHasher } from "./argon2-password-hasher";

describe("Argon2PasswordHasher", () => {
  it("hashes passwords using Argon2id and verifies against plaintext", async () => {
    const hasher = new Argon2PasswordHasher();
    const plain = "StrongPassword!123";

    const firstHash = await hasher.hash(plain);
    const secondHash = await hasher.hash(plain);

    expect(firstHash.startsWith("$argon2id$")).toBe(true);
    expect(firstHash).not.toBe(plain);
    expect(firstHash).not.toBe(secondHash);
    await expect(argon2.verify(firstHash, plain)).resolves.toBe(true);
    await expect(argon2.verify(firstHash, "WrongPassword!123")).resolves.toBe(
      false,
    );
  });

  it("verifies matching and non-matching passwords through verify()", async () => {
    const hasher = new Argon2PasswordHasher();
    const plain = "StrongPassword!123";
    const hash = await hasher.hash(plain);

    await expect(hasher.verify(hash, plain)).resolves.toBe(true);
    await expect(hasher.verify(hash, "WrongPassword!123")).resolves.toBe(false);
  });
});
