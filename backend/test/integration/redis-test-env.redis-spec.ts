import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { resolveSafeRedisTestUrl } from "../helpers/redis-test-env";

type LoadValidatedRedisTestUrlFn = (targetBackendDir?: string) => string;

function loadCliValidator(): LoadValidatedRedisTestUrlFn {
  const req = createRequire(__filename);
  const loaded: unknown = req("../scripts/redis-test-cli.cjs");
  if (
    typeof loaded === "object" &&
    loaded !== null &&
    "loadValidatedRedisTestUrl" in loaded &&
    typeof loaded.loadValidatedRedisTestUrl === "function"
  ) {
    return loaded.loadValidatedRedisTestUrl as LoadValidatedRedisTestUrlFn;
  }
  throw new Error("redis-test-cli.cjs did not export loadValidatedRedisTestUrl");
}

const loadValidatedRedisTestUrl = loadCliValidator();

describe("Redis Test URL Validation (TS helper & CLI parity)", () => {
  let tempDir: string;
  let originalEnvRedisTestUrl: string | undefined;
  let originalEnvRedisUrl: string | undefined;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "trytrial-redis-env-"));
    originalEnvRedisTestUrl = process.env["REDIS_TEST_URL"];
    originalEnvRedisUrl = process.env["REDIS_URL"];
    delete process.env["REDIS_TEST_URL"];
    delete process.env["REDIS_URL"];
  });

  afterEach(() => {
    if (originalEnvRedisTestUrl !== undefined) {
      process.env["REDIS_TEST_URL"] = originalEnvRedisTestUrl;
    } else {
      delete process.env["REDIS_TEST_URL"];
    }

    if (originalEnvRedisUrl !== undefined) {
      process.env["REDIS_URL"] = originalEnvRedisUrl;
    } else {
      delete process.env["REDIS_URL"];
    }

    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  const expectBothAccepted = (expectedUrl: string): void => {
    expect(resolveSafeRedisTestUrl(tempDir)).toBe(expectedUrl);
    expect(loadValidatedRedisTestUrl(tempDir)).toBe(expectedUrl);
  };

  const expectBothRejected = (expectedMessageFragment: string | RegExp): void => {
    expect(() => resolveSafeRedisTestUrl(tempDir)).toThrow(
      expectedMessageFragment,
    );
    expect(() => loadValidatedRedisTestUrl(tempDir)).toThrow(
      expectedMessageFragment,
    );
  };

  it("allows plain redis:// only for approved localhost addresses (127.0.0.1 and localhost) and rediss:// for dedicated remote Redis", () => {
    fs.writeFileSync(
      path.join(tempDir, ".env.development"),
      "REDIS_URL=rediss://default:secret@dev-redis.upstash.io:6379\n",
    );

    fs.writeFileSync(
      path.join(tempDir, ".env.test"),
      "REDIS_TEST_URL=redis://127.0.0.1:6379\n",
    );
    expectBothAccepted("redis://127.0.0.1:6379");

    fs.writeFileSync(
      path.join(tempDir, ".env.test"),
      "REDIS_TEST_URL=redis://localhost:6379\n",
    );
    expectBothAccepted("redis://localhost:6379");

    fs.writeFileSync(
      path.join(tempDir, ".env.test"),
      "REDIS_TEST_URL=rediss://default:test@dedicated-test.upstash.io:6379\n",
    );
    expectBothAccepted(
      "rediss://default:test@dedicated-test.upstash.io:6379",
    );
  });

  it("rejects plain redis:// for non-localhost endpoints and invalid schemes", () => {
    fs.writeFileSync(
      path.join(tempDir, ".env.test"),
      "REDIS_TEST_URL=redis://remote-test.upstash.io:6379\n",
    );
    expectBothRejected(/approved localhost addresses/);

    fs.writeFileSync(
      path.join(tempDir, ".env.test"),
      "REDIS_TEST_URL=http://127.0.0.1:6379\n",
    );
    expectBothRejected(/must use rediss:\/\/ \(remote\) or redis:\/\//);
  });

  it("never falls back to REDIS_URL when REDIS_TEST_URL is missing", () => {
    process.env["REDIS_URL"] = "redis://127.0.0.1:6379";
    fs.writeFileSync(
      path.join(tempDir, ".env"),
      "REDIS_URL=rediss://default:secret@prod-redis.upstash.io:6379\n",
    );

    expectBothRejected(/REDIS_TEST_URL is required/);
  });

  it("rejects test URLs matching development or production Redis hosts, including loopback canonicalization", () => {
    fs.writeFileSync(
      path.join(tempDir, ".env.development"),
      "REDIS_URL=rediss://default:secret@dev-redis.upstash.io:6379\n",
    );
    fs.writeFileSync(
      path.join(tempDir, ".env"),
      "REDIS_URL=redis://localhost:6379\n",
    );

    fs.writeFileSync(
      path.join(tempDir, ".env.test"),
      "REDIS_TEST_URL=rediss://default:other@dev-redis.upstash.io:6379\n",
    );
    expectBothRejected(/production or development Redis host/);

    fs.writeFileSync(
      path.join(tempDir, ".env.test"),
      "REDIS_TEST_URL=redis://127.0.0.1:6379\n",
    );
    expectBothRejected(/production or development Redis host/);
  });
});
