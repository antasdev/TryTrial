import { createHash } from "node:crypto";
import { NodeCryptoService } from "./node-crypto.service";

describe("NodeCryptoService", () => {
  let service: NodeCryptoService;

  beforeEach(() => {
    service = new NodeCryptoService();
  });

  describe("createPkceCodeChallenge", () => {
    it("computes the RFC 7636 S256 base64url digest without padding", () => {
      const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
      const expected = createHash("sha256")
        .update(verifier)
        .digest("base64url");

      const challenge = service.createPkceCodeChallenge(verifier);

      expect(challenge).toBe(expected);
      expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(challenge).not.toContain("=");
    });
  });

  describe("constantTimeEquals", () => {
    it("returns true for identical UTF-8 strings", () => {
      expect(
        service.constantTimeEquals("abc123-hash-value", "abc123-hash-value"),
      ).toBe(true);
      expect(service.constantTimeEquals("", "")).toBe(true);
    });

    it("returns false for equal-length strings that differ", () => {
      expect(
        service.constantTimeEquals("abc123-hash-value", "abc123-hash-valuf"),
      ).toBe(false);
    });

    it("returns false without throwing for strings of different byte lengths", () => {
      expect(service.constantTimeEquals("short", "much-longer-value")).toBe(
        false,
      );
      expect(service.constantTimeEquals("é", "e")).toBe(false);
    });
  });
});
