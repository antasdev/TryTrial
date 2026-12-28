import { Injectable } from "@nestjs/common";
import type {
  ConsumeUploadTokenInput,
  IUploadTokenStore,
} from "../../application/interfaces/upload-token-store.interface";
import { RedisClientService } from "./redis-client.service";

const UPLOAD_TOKEN_CONSUMED_PREFIX = "upload:consumed_jti:";

@Injectable()
export class RedisUploadTokenStore implements IUploadTokenStore {
  constructor(private readonly redisClientService: RedisClientService) {}

  async consumeOnce(input: ConsumeUploadTokenInput): Promise<boolean> {
    if (!input.jti || !input.userId) {
      return false;
    }

    const ttlSeconds = Math.max(1, Math.ceil(input.expiresInSeconds));
    const client = await this.redisClientService.getReadyClient();
    const key = this.#buildKey(input.jti);

    const outcome = await client.set(
      key,
      input.userId,
      "EX",
      ttlSeconds,
      "NX",
    );

    return outcome === "OK";
  }

  #buildKey(jti: string): string {
    return `${UPLOAD_TOKEN_CONSUMED_PREFIX}${jti}`;
  }
}
