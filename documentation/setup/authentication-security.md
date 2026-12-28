# TryTrial – Authentication and Security Documentation

**Document Version:** 1.0  
**Project Name:** TryTrial  
**Development Phase:** Week 1 – Authentication, Player Profiles & Club Management  
**Related Documents:** `project-requirements.md`, `use-cases-and-workflows.md`, `system-architecture.md`, `database-design.md`

---

## 1. Purpose and Scope

This document defines the authentication, session lifecycle, authorization, object-storage access control, and security failure-handling rules for TryTrial.

Detailed club-management functional workflows (manager applications, invitations, join requests, membership history, and manager transfer steps) are defined in `documentation/setup/use-cases-and-workflows.md`; this document covers their security and authorization boundaries.

---

## 2. Account Registration and Verification States

TryTrial represents account lifecycle and email verification using `User.status` combined with the nullable `User.email_verified_at` timestamp:

| `User.status` | `email_verified_at` | Access Allowed | Meaning |
|---|---|---|---|
| `PENDING_VERIFICATION` | `NULL` | OTP verify / resend only | Initial state upon registration; normal login and protected APIs are blocked. |
| `ACTIVE` | Timestamp set | Full permitted access | Email verified and account in good standing. |
| `INACTIVE` | Preserved | Blocked | Account deactivated or in 30-day erasure grace period (`erasure_requested_at` / `erasure_scheduled_at`) / completed erasure (`erasure_completed_at`). |
| `BLOCKED` | Preserved (or `NULL` if suspended prior to verification) | Blocked | Administratively suspended by an `ADMIN` (`blocked_at`, `blocked_by` recorded). |

**Consistency rules:**

- Every new registration receives `User.role = USER` and `User.status = PENDING_VERIFICATION`.
- `ACTIVE` status requires `email_verified_at` to be non-null.
- `INACTIVE` and `BLOCKED` accounts must never be misclassified as `PENDING_VERIFICATION`.

---

## 3. Password Hashing

- Passwords are hashed exclusively with **Argon2id** before persistence (`User.password_hash`).
- Plain-text passwords must never be stored, logged, or returned in API responses.
- Registration and password validation reject weak or malformed passwords before hashing.
- Login verifies the submitted password against `password_hash` in constant time via Argon2id verification and returns generic invalid-credential errors without revealing whether an email exists.

---

## 4. Email OTP Configuration and Redis Security

Temporary email verification OTP data is stored in **Redis** and must **never** be stored in a PostgreSQL OTP table.

### 4.1 Confirmed OTP Parameters

| Setting | Value | Security Rationale |
|---|---|---|
| OTP format & length | **6-digit** numeric (`crypto.randomInt`) | Standard usability with unpredictable CSPRNG generation |
| OTP expiration (TTL) | **10 minutes** (600 seconds) | Balances mobile email delivery latency with a short exposure window |
| Max verification attempts | **5 attempts** per OTP | Limits brute-force guessing probability per OTP to ≤ 0.0005% |
| Resend cooldown | **60 seconds** | Prevents email flooding and SMS/SMTP abuse |
| Max resend requests | **5 resends per hour** per user (plus IP rate limiting) | Caps sustained OTP generation abuse |
| Redis storage format | Keyed **HMAC-SHA256** hash (`otp_hash`) | Prevents plaintext OTP exposure if Redis memory/snapshots are compromised |

### 4.2 Redis Key Structure and Atomic Verification

- **Verification key (`otp:email_verify:<userId>`):** Stores `{ otp_hash, attempts, max_attempts, cooldown_until, expires_at, consumed }` with a 10-minute Redis TTL.
- **Resend quota key (`otp:email_verify:resend:<userId>`):** Tracks hourly resend count with a 3,600-second TTL.
- **Verification & concurrency handling:**
  - Constant-time comparison (`crypto.timingSafeEqual`) is used when comparing the computed HMAC of the submitted OTP against `otp_hash`.
  - An **atomic Redis operation** (Lua script) validates that the key exists, is unexpired, is not consumed, and `attempts < 5`.
  - On mismatch, `attempts` is incremented atomically; when `attempts` reaches `5`, the OTP hash is invalidated immediately so no further guesses are possible until a new OTP is requested.
  - On match, the OTP is atomically marked `consumed = true` before/with activating `User` (`status = ACTIVE`, `email_verified_at = now()`) in a PostgreSQL transaction (`WHERE id = :userId AND status = 'PENDING_VERIFICATION'`), preventing concurrent verify requests from reusing the same OTP.
  - After PostgreSQL commit, the Redis verification key is deleted/expired.

### 4.3 Verification Status Lookup & Email-Enumeration Prevention

- Unauthenticated verification-status lookups by email address (e.g., `GET .../verification-status?email=...`) are **prohibited** because they reveal whether an email is registered.
- Registration returns a short-lived, single-use `verificationToken` whose cryptographic hash is stored in Redis (`auth:verify_status:<tokenHash>`) with a 10-minute TTL.
- Verification-status checks must use `POST /api/v1/auth/verification-status` with `{ verificationToken }` in the request body (never in URLs or query strings), consume/invalidate the token on single use, and return a uniform generic error for invalid, expired, or reused tokens without revealing whether any email is registered.

### 4.4 Email Provider Failure Handling

- PostgreSQL user creation (`PENDING_VERIFICATION`) commits **before** Redis OTP creation and email dispatch; external email delivery never executes inside a PostgreSQL transaction.
- If synchronous email delivery fails during registration, the account remains `PENDING_VERIFICATION`, no plaintext OTP is logged, and the 60-second resend cooldown is cleared/not applied so the user can immediately retry via the resend OTP endpoint.
- During `POST /api/v1/auth/resend-otp`, if email delivery fails, the backend atomically rolls back only the matching resend issuance's cooldown and hourly quota increment and returns a safe `503 SERVICE_UNAVAILABLE` response without exposing SMTP credentials or internal error details. Unregistered email addresses receive a generic `200 OK` confirmation without creating Redis entries or sending mail (preventing email enumeration).
- **Development-only terminal OTP output:** Strictly when `NODE_ENV === "development"`, the email adapter prints the plaintext OTP to local stdout prior to SMTP delivery for local manual testing; this output is disabled in `production`, `test`, and unset environments and is never routed through Pino, Loki, HTTP responses, PostgreSQL, or Redis.

---

## 5. Access and Refresh Token Lifecycle

TryTrial uses short-lived JWT access tokens paired with rotating refresh tokens tailored for a React + Vite SPA and NestJS API.

### 5.1 Token Parameters

| Token | Lifetime | Client Storage | Server Storage |
|---|---|---|---|
| **Access Token (JWT)** | **15 minutes** | **In-memory** (Zustand store; never `localStorage` or `sessionStorage`) | Stateless signature verification + Redis revocation check |
| **Refresh Token** | **7 days** | **`HttpOnly`, `Secure`, `SameSite=Lax` cookie (`refreshToken`)** scoped to `/api/v1/auth` | **Keyed HMAC-SHA256** (`JWT_REFRESH_SECRET`) in **Redis** (`auth:refresh:<userId>:<familyId>`) |

### 5.2 Access Token Claims and Boundaries

- Access tokens contain only minimal identity claims: `sub` (`userId`), `role` (`User.role`), `jti`, `iat`, and `exp`.
- Club manager permissions are **not** cached as static JWT claims; they are resolved dynamically from active `ClubMembership` records in PostgreSQL so membership removals and manager transfers take effect immediately.
- Signing keys: `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` must be distinct, non-empty secrets of at least 32 characters, validated at application startup outside `NODE_ENV=test`.
- Frontend Axios interceptors attach `Authorization: Bearer <accessToken>` and transparently trigger `POST /auth/refresh` on `401 Unauthorized` expiry responses.

### 5.3 Refresh Token Rotation and Reuse Detection

1. On login, the backend atomically creates a Redis token family (`auth:refresh:<userId>:<familyId>`) storing the keyed `HMAC-SHA256` hash (`token_hash`), `"ACTIVE"` status, and 7-day TTL, and registers `familyId` in the per-user index set (`auth:user_families:<userId>`).
2. Each `POST /api/v1/auth/refresh` verifies `Origin`/`Referer` + double-submit CSRF tokens, verifies the refresh JWT (`JWT_REFRESH_SECRET`, expiry, `type === "refresh"`, `sub`, `fid`, `jti`), confirms `User.status === ACTIVE` in PostgreSQL (and uses the authoritative PostgreSQL `role`), issues a new access token and a **new** refresh token + CSRF token, and runs an atomic Redis Lua script to validate and replace the stored `token_hash` in the family.
3. **Reuse detection:** If an already-rotated or invalidated refresh token is presented (or two concurrent refresh requests race on the same token), the Redis Lua script atomically marks the family `"REVOKED"` (retaining its TTL without preserving `token_hash`), removes `familyId` from `auth:user_families:<userId>`, rejects the request with `401 REFRESH_TOKEN_REUSE_DETECTED`, clears auth cookies, and forces full re-authentication.

### 5.4 Secure Cookie and CSRF Strategy

Because the refresh token is stored in an `HttpOnly` cookie:

- Cookie parsing (`cookie-parser`) and explicit CORS (`Access-Control-Allow-Credentials: true` restricted to configured `FRONTEND_ORIGIN` entries, never wildcard `*`) are configured at application bootstrap (`app.setup.ts`).
- Cookie names and attributes: `refreshToken` (`HttpOnly; SameSite=Lax; Path=/api/v1/auth; Max-Age=604800`, `Secure` when `COOKIE_SECURE=true` or `NODE_ENV=production`, optional `COOKIE_DOMAIN`) and `XSRF-TOKEN` (non-`HttpOnly`, `SameSite=Lax; Path=/; Max-Age=604800`, matching `Secure`/`Domain`).
- **CSRF protection:** Cookie-authenticated endpoints (`POST /auth/refresh`, `POST /auth/logout`) require timing-safe **double-submit CSRF validation** (`XSRF-TOKEN` readable cookie matched against `X-CSRF-Token` request header) and `Origin` (or `Referer` fallback) validation against configured `FRONTEND_ORIGIN` values (rejecting missing/untrusted origins fail-closed with `403 CSRF_TOKEN_INVALID` without clearing cookies).
- **Selective cookie clearing:** Refresh failures caused by missing, invalid, expired, reused, suspended, or inactive sessions clear `refreshToken` and `XSRF-TOKEN` using matching attributes; CSRF/Origin rejections and `500` infrastructure errors leave existing cookies intact.

### 5.5 Logout and Immediate Suspension/Deactivation Revocation

- **Single-session logout (`POST /auth/logout`):** Requires `Origin`/`Referer` + double-submit CSRF validation, reads `refreshToken` strictly from the `HttpOnly` cookie, verifies the refresh JWT before extracting `sub`/`fid`, deletes only that session family via `REVOKE_REFRESH_FAMILY_LUA` (leaving other active sessions intact), clears `refreshToken` and `XSRF-TOKEN` cookies, and handles missing/invalid/expired refresh cookies idempotently without modifying Redis or leaving stale client cookies (while preserving cookies if CSRF/Origin fails or Redis errors).
- **Account suspension (`BLOCKED`) or deactivation (`INACTIVE`):**
  1. The backend deletes **all** Redis refresh session keys for `userId` via the per-user `auth:user_families:<userId>` set index (without Redis wildcard `KEYS`/`SCAN` deletion).
  2. The backend writes `auth:revoked_user:<userId>` to Redis with a TTL at least equal to the access token lifetime (**15 minutes**).
  3. The NestJS `JwtStrategy` and `JwtAuthGuard` delegate Bearer access-token validation to `AuthenticateAccessTokenUseCase`, which verifies signature/algorithm (`HS256` with `JWT_ACCESS_SECRET`), expiration, required claims (`sub`, `role`, `jti`, rejecting refresh tokens with `type` or `fid`), checks `auth:revoked_user:<userId>` in Redis, confirms `User.status === ACTIVE` and `email_verified_at != null` in PostgreSQL, and attaches `{ userId, email, role, status }` using PostgreSQL's current `role` onto `request.user` (failing closed with `500` on Redis/PostgreSQL outages).
  4. `POST /auth/refresh` also verifies `User.status === ACTIVE` in PostgreSQL before issuing new tokens.

---

## 6. Authorization Architecture

### 6.1 Platform Roles vs. Club Membership Roles

| Layer | Source | Values | Authorization Scope |
|---|---|---|---|
| **Platform Role** | `User.role` | `USER`, `ADMIN` | Platform access, manager application review, administrative account suspension |
| **Club Role** | Active `ClubMembership.role` (`status = ACTIVE`) | `PLAYER`, `MANAGER` | Club-specific operations (profile edits, invitations, join-request review, member removal, manager transfer) |

- There is no global `CLUB_MANAGER` role on `User`.
- Club manager authorization is enforced by verifying an active `ClubMembership` (`user_id`, `club_id`, `role = MANAGER`, `status = ACTIVE`) in backend guards/use cases.
- Resource ownership is strictly enforced (e.g., users can modify only their own `UserProfile`, `PlayerProfile`, or cancel their own `ClubJoinRequest`).

### 6.2 Administrative Account Suspension vs. Directional `UserBlock`

TryTrial strictly separates platform suspension from user-to-user blocking:

- **Administrative Suspension (`User.status = BLOCKED`):** Performed only by `ADMIN` (recording `blocked_at` and `blocked_by`). Blocks login, token refresh, and all protected API endpoints. Unblocking a `UserBlock` never reactivates an administratively suspended account.
- **Directional User Blocking (`UserBlock`):** Created and removed by users (`blocker_user_id` -> `blocked_user_id`, self-block forbidden, duplicate pairs forbidden). Does **not** modify `User.status`.

Backend authorization enforces `UserBlock` restrictions (never relying only on frontend hiding):

| Interaction | Enforcement when `UserBlock(A -> B)` Exists |
|---|---|
| 1-to-1 Direct Messages (future chat) | Blocked in both directions |
| Notifications | Suppressed from B to A; B is not notified of the block |
| Player Discovery & Search | Mutually excluded from each other's search results |
| Profile Viewing | B is denied access to A's user/player profile (`UserBlock`); A's blocked-users list exposes only minimal identifying fields (`blockId`, `blockedUserId`, `userName`, `displayName`, `profileImageUrl`, `blockedAt`) to identify and unblock B without restoring general profile access |
| Club Invitations (`ClubInvitation`) | Disallowed between A and B |
| Club Join Requests (`ClubJoinRequest`) | Disallowed when requester and target club's active `MANAGER` have a block relationship |
| Club Manager Transfers (`ClubManagerTransfer`) | Disallowed if either participant has blocked the other (`A -> B` or `B -> A`); may proceed once the block is removed |
| Existing `ClubMembership` & Public Club Info | Preserved; unrelated public club data remains accessible |

### 6.3 Non-Discoverable Player Profile Authorization (`is_discoverable = false`)

- When `PlayerProfile.is_discoverable = false`, the player is excluded from discovery/search and direct access is permitted **only** to the profile owner (`self`) and authorized **active members of the same club** (`ClubMembership.status = ACTIVE`).
- All unauthorized direct requests must return **`404 Not Found`** (preventing existence probing).
- Active club membership grants access solely to permitted football-profile fields (`experienceYears`, `district`, `positions`, `skills`, `currentClub`, and public display fields)—never private `User` fields (`email`, `password_hash`, `phone_no`, `date_of_birth`, or suspension metadata), even for the club's `MANAGER`.
- Once a player leaves (`LEFT`) or is removed (`REMOVED`), former teammates and the manager immediately lose direct access to the non-discoverable football profile.

### 6.4 Initial Admin Provisioning and Admin Route Authorization

- **No Public Admin Registration:** Neither email/password registration (`POST /api/v1/auth/register`) nor Google OAuth registration accepts a caller-supplied role or creates `ADMIN` accounts; public sign-ups always initialize `User.role = USER`.
- **Secure Idempotent Admin Seed Process:** The initial `ADMIN` account is provisioned exclusively through a controlled, idempotent backend seed process executed during environment setup/deployment:
  - Reads initial admin credentials (`SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_USERNAME`, `SEED_ADMIN_DISPLAY_NAME`) strictly from environment variables—never hardcoded in source code or committed to version control.
  - Hashes the seed password using **Argon2id** before storing `User.password_hash`.
  - Creates the account with `User.role = ADMIN`, `User.status = ACTIVE`, and `email_verified_at` populated (plus its associated `UserProfile`) if no matching admin account already exists, remaining idempotent on re-runs.
- **Shared Login & Admin Authorization:** Administrators authenticate via the shared login endpoint (`POST /api/v1/auth/login`), receiving standard 15-minute in-memory JWT access tokens (`role = ADMIN` in claims) and 7-day rotating `HttpOnly` refresh cookies with Redis session tracking, CSRF protection, and Redis logout/revocation support.
- **Strict Backend `ADMIN` Enforcement:** Every `/api/v1/admin/*` route (and `ADMIN` access to `/api/v1/manager-applications/:applicationId/proof-url`) must verify an active, non-revoked JWT (`401 Unauthorized` when missing/invalid/expired/revoked) and enforce `User.role === 'ADMIN'` (`403 Forbidden` for `USER` accounts), regardless of frontend route visibility.

*(See `use-cases-and-workflows.md` Sections 5 and 6 for detailed operational steps.)*

---

## 7. Secure Object Storage, Proof Document Access and Data Retention

- **Application-level storage abstraction:** Keep object storage behind an application-level interface (`IFileStorageService`) so providers can change without rewriting business logic. Use **AWS S3** in both development and production with separate environment buckets, least-privilege IAM policies, and lifecycle rules.
- **Public vs. private buckets:**
  - **Public assets (non-guessable UUID keys):** `UserProfile.profile_image`, `Club.logo_url`, `Club.cover_image_url`, and future social media assets.
  - **Private bucket (never publicly addressable):** `ManagerApplication.proof_document_url` (stored as a private object key in PostgreSQL, not a public URL).
- **Proof document authorization:** Only the submitting applicant (`ManagerApplication.user_id`) and `ADMIN` users may request access; the backend issues a short-lived **presigned GET URL** (2–5 minutes TTL) after verifying ownership or `ADMIN` role.
- **Upload validation:** Enforce server-side MIME type, magic-byte inspection, and file-size limits (max **5 MB** for `JPEG`/`PNG`/`WebP` profile and club images; max **10 MB** for `PDF`/`JPEG`/`PNG` proof documents) and generate server-assigned UUID object keys.
- **Replacement & proof purge (proposed operational default):** Replace public media by committing the new object key to PostgreSQL first and deleting the old object afterward. Block deletion/overwriting of `proof_document_url` objects while a `ManagerApplication` is `PENDING` or `APPROVED`, and **delete the actual proof file from object storage (not just the database key/URL) 90 days after resolution (`APPROVED` or `REJECTED`)**, unless subject to an active dispute or legal hold.
- **Account erasure grace period (proposed operational default):** User-requested account erasure enforces a **30-day grace period** (`erasure_requested_at`, `erasure_scheduled_at = now + 30 days`) during which normal login is blocked and Redis sessions are revoked. Status retrieval and cancellation (`erasure_cancelled_at`) during the grace period use a short-lived, single-purpose hashed `erasureActionToken` (without granting general login access), restoring `ACTIVE` status only if `email_verified_at` is set and the account is not administratively `BLOCKED`. After 30 days, eligible personal data is anonymized/erased (`erasure_completed_at`) while retaining documented operational, security, financial, or legal exception records (`ClubMembership` history, `ManagerApplication` cooldown/audit records, `ClubManagerTransfer` history, and moderation metadata).
- **Club identity retention:** `Club(name, district)` remains reserved while the `Club` record exists (including `INACTIVE`), and is released only after permanent club deletion once retention requirements are satisfied.

---

## 8. HTTP Hardening and Security Failure Handling

- **Transport & headers:** Enforce HTTPS in staging/production and apply `Helmet` HTTP security headers.
- **Validation:** Validate all request payloads, query filters, and params with Zod schemas before reaching use cases.
- **Rate limiting:** Apply endpoint rate limiting across authentication routes (`/auth/register`, `/auth/login`, `/auth/verify-email`, `/auth/resend-otp`, `/auth/refresh`) in addition to OTP-specific cooldowns.
- **Safe failure responses & centralized logging:**
  - Never log passwords, `password_hash`, plaintext OTPs, `otp_hash`, JWTs, refresh tokens, presigned URLs, or unnecessary personal data.
  - Return consistent, non-enumerating error responses on login and verification failures while capturing request IDs and security audit events (`Pino` / `pino-http`).
  - Retain centralized **Loki** logs for **30 days** in staging and production (proposed operational default), with log access restricted strictly to authorized administrators. *(The 90-day, 30-day, and 30-day retention defaults must be verified against applicable legal and business requirements before production.)*

---

## 9. Security Test Cases (Verification Scope)

Automated unit, integration, and API tests must cover:

1. **Password & registration:** Argon2id hashing verification; duplicate email rejection; new account initialized as `PENDING_VERIFICATION` with `USER` role and `email_verified_at = NULL`.
2. **Redis OTP & enumeration protection:** 6-digit OTP stored only as hash in Redis (no PostgreSQL OTP rows); 10-minute expiry rejection; 5-attempt lockout; 60-second resend cooldown; 5/hour resend cap; single-use atomic consumption under concurrent verify requests; email failure allowing safe retry without cooldown penalty; verification-status lookup rejects email-based probing and enforces single-use hashed `verificationToken` in POST body.
3. **JWT, session revocation & erasure grace period:** Expired access token rejection; refresh token rotation; refresh token reuse detection revoking the full token family; CSRF header validation on `/auth/refresh` and `/auth/logout`; immediate API denial for `BLOCKED`, `INACTIVE`, and pending-erasure users via Redis revocation flag; erasure cancellation restores `ACTIVE` only when not `BLOCKED`.
4. **Role & membership authorization:** `USER` denied `ADMIN` endpoints; non-manager denied club management and club deactivation endpoints; former manager (`PLAYER` after transfer) immediately denied manager actions; removed player denied club-only endpoints and immediately loses access to non-discoverable teammates' profiles.
5. **Suspension, `UserBlock`, & non-discoverable profiles:** `UserBlock` restricts discovery, B->A profile view, invitations, blocked-manager join requests, and manager transfers between blocked participants without changing `User.status`; blocked-users list exposes only minimal identifying fields; unblocking does not clear `User.status = BLOCKED`; unauthorized direct requests to `is_discoverable = false` profiles return `404 Not Found`.
6. **Proof document security:** Non-admin / non-owner denied presigned GET URL for another user's `ManagerApplication.proof_document_url`; invalid MIME/magic bytes or oversized uploads rejected.
7. **Admin authentication, seeding & data exposure:** No public `ADMIN` registration; idempotent admin seed hashes password with Argon2id and creates `role = ADMIN`, `status = ACTIVE` from environment variables; admin login and logout follow JWT/Redis revocation lifecycle; `GET /api/v1/admin/users` enforces `ADMIN` role and never leaks `password_hash`, OTPs, refresh tokens, or other secrets.

---

## 10. Google Authentication (OAuth 2.0 / OpenID Connect)

TryTrial supports **Google Authentication** using **OAuth 2.0 with OpenID Connect (OIDC)** as an additional sign-in and registration mechanism without bypassing any TryTrial account-status, authorization, or session rules.

### 10.1 OAuth 2.0 / OIDC Flow

1. **Authorization Code Flow with PKCE:** TryTrial uses the OAuth 2.0 **Authorization Code flow with PKCE (`S256`)** initiated via the backend (`GET /api/v1/auth/google`), requesting `openid`, `email`, and `profile` scopes.
2. **State, Nonce, and Cookie Binding Protection:** Before redirecting to Google, the backend generates cryptographically random `state` (CSRF / login-CSRF protection), `nonce` (OIDC ID token replay protection), PKCE `code_verifier` (`S256` challenge), and an initiating browser cookie token (`trytrial_oauth_state`, `HttpOnly; SameSite=Lax; Path=/api/v1/auth/google`), stores `stateHash`, `nonceHash`, `cookieBindingHash`, and `codeVerifier` in **Redis** (`auth:oauth:google:state:<stateHash>`) with a 10-minute TTL, and enforces single-use atomic consumption (`GET` + `DEL`) on callback.
3. **Backend Token Exchange:** On callback (`GET /api/v1/auth/google/callback`), NestJS atomically consumes `state` in Redis, timing-safely verifies the initiating `trytrial_oauth_state` cookie binding, and exchanges the authorization `code` + PKCE `code_verifier` directly with Google over a back-channel request using `GOOGLE_CLIENT_SECRET`. The frontend never receives `GOOGLE_CLIENT_SECRET` and never directly supplies trusted Google identity claims.

### 10.2 ID Token and Claim Validation

Before accepting any Google identity, the backend OAuth adapter must verify the OIDC `id_token`:

- **Cryptographic signature** against Google's official JWKS public keys.
- **Issuer (`iss`):** Must match `https://accounts.google.com` (or `accounts.google.com`).
- **Audience (`aud`):** Must match TryTrial's configured `GOOGLE_CLIENT_ID`.
- **Expiration (`exp`):** Token must not be expired.
- **Nonce (`nonce`):** Must match the single-use `nonce` hash stored in Redis for that authorization request via timing-safe comparison.
- **Verified Email (`email_verified`):** `email_verified` must be strictly `true` whenever email is used for account identification or linking.

Frontend-provided Google profile data or tokens must never be trusted without backend OIDC verification.

### 10.3 Account Resolution, Creation, and Automatic Linking (Option A)

1. **Existing Linked Identity (`(GOOGLE, sub)`):** Lookup starts with Google's immutable subject identifier (`sub`) via `external_auth_identities(provider, provider_user_id)`. When found, TryTrial authenticates the linked `User` (preserving its existing `role`, `UserProfile`, and `status` checks). An already-linked Google identity is **never** transferred automatically to another TryTrial user.
2. **Existing Verified Email/Password Account (Option A — Automatic Linking):** If no `(GOOGLE, sub)` identity exists and Google returns a verified `email` (`email_verified === true`) matching an existing `ACTIVE` TryTrial `User` (`email_verified_at != NULL`), TryTrial automatically creates `ExternalAuthIdentity(user_id, GOOGLE, sub)` in a PostgreSQL transaction while preserving the existing `user_id`, `password_hash`, `role`, `status`, and `UserProfile`. If that `User` already holds a different linked `GOOGLE` `sub`, the request is rejected (`409 GOOGLE_IDENTITY_ALREADY_LINKED`).
3. **Existing Pending Verification Account (Safe Promotion — Pre-Hijacking Mitigation):** If a verified Google email matches an existing `PENDING_VERIFICATION` account (`email_verified_at == NULL`), TryTrial atomically promotes the user inside a transaction (`status = ACTIVE`, `email_verified_at = now()`, **clearing untrusted `password_hash = NULL`** so a pre-registered unverified password cannot be used to hijack the promoted account), links `(GOOGLE, sub)`, and clears stale OTP Redis keys. If an overlapping OTP verification already activated the account milliseconds earlier, the existing `ACTIVE` account's `password_hash` is preserved and `(GOOGLE, sub)` is linked normally.
4. **New Google User Registration:** If no matching `(GOOGLE, sub)` identity or TryTrial account exists, TryTrial creates a new `User` (`role = USER`, `status = ACTIVE`, `password_hash = NULL`, `email_verified_at = now()`), creates the `UserProfile` with an auto-generated unique `user_name`, and persists `(GOOGLE, sub)` atomically in one PostgreSQL transaction—preventing duplicate accounts via database unique constraints on `(provider, provider_user_id)`, `(user_id, provider)`, `User.email`, and `UserProfile.user_name`.

### 10.4 Account Status, Token Issuance, Google Cloud Console, and Credential Hygiene

- **Account-Status & Authorization Enforcement:** Google authentication never bypasses TryTrial security checks. Accounts with `User.status = BLOCKED` (administrative suspension), `INACTIVE`, or pending 30-day erasure (`erasure_requested_at != NULL`) are rejected prior to linking or token issuance, and all platform role, `ClubMembership`, and `UserBlock` authorization rules apply identically.
- **TryTrial Token Issuance:** After successful verification and status checks, TryTrial issues its **own** 15-minute in-memory JWT access token and 7-day rotating `HttpOnly; Secure; SameSite=Lax` refresh cookie (with `XSRF-TOKEN` CSRF protection and Redis session storage), redirecting to `${FRONTEND_ORIGIN}/auth/google/callback` without placing access tokens, refresh tokens, or emails in callback URLs or query strings. On failure, cookies are cleared where appropriate and the browser is redirected to `${FRONTEND_ORIGIN}/login?oauthError=<SAFE_CODE>`.
- **Google Cloud Console Redirect URI & Secret Hygiene:** Register `GOOGLE_CALLBACK_URL` (e.g., `http://localhost:3000/api/v1/auth/google/callback` in development, `https://<api-domain>/api/v1/auth/google/callback` in production) as an exact **Authorized redirect URI** on the OAuth Web Client, add `FRONTEND_ORIGIN` to **Authorized JavaScript origins**, keep `GOOGLE_CLIENT_SECRET` strictly on the backend, do not store Google OAuth access/refresh tokens in PostgreSQL, and never log authorization codes, PKCE verifiers, Google ID tokens, client secrets, or TryTrial JWT/refresh tokens.

### 10.5 Automatic Username Generation (Google Registration)

- **No Google-Provided Username:** Google OAuth 2.0 / OIDC does not provide a dedicated TryTrial `userName`. For a **new** user registering through Google Authentication, TryTrial uses the Google `name` claim as the initial `displayName` and automatically generates a unique `userName` saved in `UserProfile`.
- **Generation & Availability Loop:** Extract the base prefix from the user's verified email address (the local-part before `@`, e.g., `rahul@example.com` → `rahul`, sanitized and bounded to fit `UserProfile.user_name` `VARCHAR(50)`). Check availability against `UserProfile.user_name`:
  1. Check `<prefix>` (e.g., `rahul`); use it if available.
  2. If taken, check zero-padded numeric suffixes sequentially: `<prefix>01`, `<prefix>02`, ... (e.g., `rahul01`, `rahul02`) until an unused username is found.
- **Existing Google User Logins:** When an existing user authenticates via Google (`(GOOGLE, sub)` already linked), TryTrial loads the existing `User` and `UserProfile` and **retains** the user's previously saved `userName` and `displayName` without regenerating them.
- **Database Uniqueness & Concurrency Safety:** Pre-checks do not eliminate race conditions under concurrent registrations. Uniqueness is enforced at the PostgreSQL level via the `UNIQUE` constraint on `UserProfile.user_name`; if a concurrent insert raises a unique-constraint conflict on `user_name`, the registration flow safely retries with the next available sequential suffix before failing.
- **User-Initiated Changes:** After registration, the user may update their `userName` at any time via existing profile settings (`PATCH /api/v1/users/me/profile`).

---

**Document Status:** Approved
