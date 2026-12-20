import { Injectable } from "@nestjs/common";
import { createHash, timingSafeEqual } from "node:crypto";
import type { ICryptoService } from "../../application/interfaces/crypto-service.interface";

@Injectable()
export class NodeCryptoService implements ICryptoService {
  createPkceCodeChallenge(codeVerifier: string): string {
    return createHash("sha256").update(codeVerifier).digest("base64url");
  }

  constantTimeEquals(left: string, right: string): boolean {
    const leftBuf = Buffer.from(left, "utf8");
    const rightBuf = Buffer.from(right, "utf8");
    if (leftBuf.length !== rightBuf.length) {
      return false;
    }

    return timingSafeEqual(leftBuf, rightBuf);
  }
}
