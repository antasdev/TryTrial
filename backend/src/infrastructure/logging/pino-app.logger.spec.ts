import { Writable } from "node:stream";
import pino from "pino";
import { PinoAppLogger } from "./pino-app.logger";

describe("PinoAppLogger", () => {
  it("redacts raw erasureActionToken across top-level and nested contexts without leaking values", () => {
    const originalEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "development";

    try {
      const appLogger = new PinoAppLogger();
      const chunks: string[] = [];
      const captureStream = new Writable({
        write(chunk, _encoding, callback) {
          chunks.push(String(chunk));
          callback();
        },
      });

      const internalLogger = Reflect.get(appLogger, "logger") as Record<
        symbol,
        unknown
      >;
      internalLogger[pino.symbols.streamSym] = captureStream;

      const secretToken = "sensitive-erasure-action-token-value";
      appLogger.info("Erasure test log", {
        erasureActionToken: secretToken,
        body: {
          erasureActionToken: secretToken,
        },
        request: {
          body: {
            erasureActionToken: secretToken,
          },
        },
      });

      const serialized = chunks.join("");
      expect(serialized).not.toContain(secretToken);

      const parsed = JSON.parse(serialized) as {
        erasureActionToken: string;
        body: { erasureActionToken: string };
        request: { body: { erasureActionToken: string } };
      };
      expect(parsed.erasureActionToken).toBe("[REDACTED]");
      expect(parsed.body.erasureActionToken).toBe("[REDACTED]");
      expect(parsed.request.body.erasureActionToken).toBe("[REDACTED]");
    } finally {
      process.env.NODE_ENV = originalEnv;
    }
  });
});
