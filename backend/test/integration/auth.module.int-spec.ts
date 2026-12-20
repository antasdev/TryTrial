import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { AUTH_SESSION_STORE } from "../../src/application/interfaces/auth-session-store.interface";
import { OAUTH_STATE_STORE } from "../../src/application/interfaces/oauth-state-store.interface";
import { PASSWORD_RESET_STORE } from "../../src/application/interfaces/password-reset-store.interface";
import { VERIFICATION_STORE } from "../../src/application/interfaces/verification-store.interface";
import { AppModule } from "../../src/app.module";
import { RedisAuthSessionStore } from "../../src/infrastructure/messaging/redis-auth-session.store";
import { RedisClientService } from "../../src/infrastructure/messaging/redis-client.service";
import { RedisOAuthStateStore } from "../../src/infrastructure/messaging/redis-oauth-state.store";
import { RedisPasswordResetStore } from "../../src/infrastructure/messaging/redis-password-reset.store";
import { RedisVerificationStore } from "../../src/infrastructure/messaging/redis-verification.store";

describe("AuthModule Redis DI wiring", () => {
  it("provides one shared RedisClientService singleton across all four Redis stores", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) => (key === "NODE_ENV" ? "test" : undefined),
      })
      .compile();

    const sharedClientService = moduleRef.get(RedisClientService);
    const verificationStore = moduleRef.get<RedisVerificationStore>(
      VERIFICATION_STORE,
    );
    const authSessionStore =
      moduleRef.get<RedisAuthSessionStore>(AUTH_SESSION_STORE);
    const passwordResetStore =
      moduleRef.get<RedisPasswordResetStore>(PASSWORD_RESET_STORE);
    const oauthStateStore =
      moduleRef.get<RedisOAuthStateStore>(OAUTH_STATE_STORE);

    expect(verificationStore).toBeInstanceOf(RedisVerificationStore);
    expect(authSessionStore).toBeInstanceOf(RedisAuthSessionStore);
    expect(passwordResetStore).toBeInstanceOf(RedisPasswordResetStore);
    expect(oauthStateStore).toBeInstanceOf(RedisOAuthStateStore);

    expect(
      Reflect.get(verificationStore, "redisClientService") as unknown,
    ).toBe(sharedClientService);
    expect(Reflect.get(authSessionStore, "redisClientService") as unknown).toBe(
      sharedClientService,
    );
    expect(
      Reflect.get(passwordResetStore, "redisClientService") as unknown,
    ).toBe(sharedClientService);
    expect(Reflect.get(oauthStateStore, "redisClientService") as unknown).toBe(
      sharedClientService,
    );

    await moduleRef.close();
  });
});
