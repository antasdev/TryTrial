import { Injectable } from "@nestjs/common";
import {
  ConsumedGoogleOAuthState,
  IOAuthStateStore,
  StoreGoogleOAuthStateInput,
} from "../../application/interfaces/oauth-state-store.interface";
import { RedisClientService } from "./redis-client.service";

const OAUTH_STATE_KEY_PREFIX = "auth:oauth:google:state:";

const CONSUME_OAUTH_STATE_LUA = `
local raw = redis.call("GET", KEYS[1])
if not raw then
  return nil
end
redis.call("DEL", KEYS[1])
return raw
`;

interface StoredOAuthStateRecord {
  nonce_hash?: unknown;
  code_verifier?: unknown;
  cookie_binding_hash?: unknown;
  redirect_path?: unknown;
}

@Injectable()
export class RedisOAuthStateStore implements IOAuthStateStore {
  constructor(private readonly redisClientService: RedisClientService) {}

  async storeState(input: StoreGoogleOAuthStateInput): Promise<void> {
    const client = await this.redisClientService.getReadyClient();
    const key = this.buildKey(input.stateHash);
    const payload = JSON.stringify({
      nonce_hash: input.nonceHash,
      code_verifier: input.codeVerifier,
      cookie_binding_hash: input.cookieBindingHash,
      redirect_path: input.redirectPath,
    });

    await client.set(key, payload, "EX", input.ttlSeconds);
  }

  async consumeState(
    stateHash: string,
  ): Promise<ConsumedGoogleOAuthState | null> {
    const client = await this.redisClientService.getReadyClient();
    const key = this.buildKey(stateHash);

    const raw: unknown = await client.eval(CONSUME_OAUTH_STATE_LUA, 1, key);
    if (typeof raw !== "string" || raw.length === 0) {
      return null;
    }

    try {
      const parsed = JSON.parse(raw) as StoredOAuthStateRecord;
      if (
        typeof parsed.nonce_hash !== "string" ||
        typeof parsed.code_verifier !== "string" ||
        typeof parsed.cookie_binding_hash !== "string"
      ) {
        return null;
      }

      return {
        nonceHash: parsed.nonce_hash,
        codeVerifier: parsed.code_verifier,
        cookieBindingHash: parsed.cookie_binding_hash,
        redirectPath:
          typeof parsed.redirect_path === "string"
            ? parsed.redirect_path
            : null,
      };
    } catch {
      return null;
    }
  }

  private buildKey(stateHash: string): string {
    return `${OAUTH_STATE_KEY_PREFIX}${stateHash}`;
  }
}
