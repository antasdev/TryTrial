export const CRYPTO_SERVICE = Symbol("CRYPTO_SERVICE");


export interface ICryptoService {
  createPkceCodeChallenge(codeVerifier: string): string;
  constantTimeEquals(left: string, right: string): boolean;
}
