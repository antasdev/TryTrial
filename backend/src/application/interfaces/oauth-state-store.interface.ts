export const OAUTH_STATE_STORE = Symbol("OAUTH_STATE_STORE");

export interface StoreGoogleOAuthStateInput {
  stateHash: string;
  nonceHash: string;
  codeVerifier: string;
  cookieBindingHash: string;
  redirectPath: string | null;
  ttlSeconds: number;
}

export interface ConsumedGoogleOAuthState {
  nonceHash: string;
  codeVerifier: string;
  cookieBindingHash: string;
  redirectPath: string | null;
}

export interface IOAuthStateStore {
  storeState(input: StoreGoogleOAuthStateInput): Promise<void>;
  consumeState(stateHash: string): Promise<ConsumedGoogleOAuthState | null>;
}
