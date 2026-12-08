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

---

## 5. Access and Refresh Token Lifecycle

TryTrial uses short-lived JWT access tokens paired with rotating refresh tokens tailored for a React + Vite SPA and NestJS API.

### 5.1 Token Parameters

| Token | Lifetime | Client Storage | Server Storage |
|---|---|---|---|
| **Access Token (JWT)** | **15 minutes** | **In-memory** (Zustand store; never `localStorage` or `sessionStorage`) | Stateless signature verification + Redis revocation check |
| **Refresh Token** | **7 days** | **`HttpOnly`, `Secure`, `SameSite=Lax` cookie** scoped to auth refresh/logout path | **Hashed** (`SHA-256` / HMAC) in **Redis** (`auth:refresh:<userId>:<familyId>`) |

### 5.2 Access Token Claims and Boundaries

- Access tokens contain only minimal identity claims: `sub` (`userId`), `role` (`User.role`), `jti`, `iat`, and `exp`.
- Club manager permissions are **not** cached as static JWT claims; they are resolved dynamically from active `ClubMembership` records in PostgreSQL so membership removals and manager transfers take effect immediately.
- Frontend Axios interceptors attach `Authorization: Bearer <accessToken>` and transparently trigger `POST /auth/refresh` on `401 Unauthorized` expiry responses.

### 5.3 Refresh Token Rotation and Reuse Detection

1. On login or refresh, the backend creates/updates a Redis token family (`auth:refresh:<userId>:<familyId>`) storing the hashed current refresh token and 7-day TTL.
2. Each `POST /auth/refresh` verifies the incoming refresh cookie against the stored hash, confirms `User.status === ACTIVE` in PostgreSQL, issues a new access token and a **new** refresh token, and invalidates the previous refresh token hash in the family.
3. **Reuse detection:** If a previously rotated (invalidated) refresh token is presented again, the backend treats it as token theft, **immediately revokes the entire token family** in Redis, clears the refresh cookie, and forces full re-authentication.

### 5.4 Secure Cookie and CSRF Strategy

Because the refresh token is stored in an `HttpOnly` cookie:

- Cookie attributes: `HttpOnly; Secure` (enforced in HTTPS environments); `SameSite=Lax`; scoped path (e.g., `/api/v1/auth`).
- Strict CORS policy: `Access-Control-Allow-Credentials: true` restricted to explicit configured frontend origin(s), never wildcard `*`.
- **CSRF protection:** Cookie-authenticated endpoints (`POST /auth/refresh`, `POST /auth/logout`) require a **double-submit CSRF token** (`XSRF-TOKEN` readable cookie matched against `X-CSRF-Token` request header) and `Origin`/`Referer` validation.

### 5.5 Logout and Immediate Suspension/Deactivation Revocation

- **Single-session logout (`POST /auth/logout`):** Deletes the active Redis token family key, clears the `HttpOnly` refresh cookie, and clears the in-memory Zustand access token.
- **Account suspension (`BLOCKED`) or deactivation (`INACTIVE`):**
  1. The backend deletes **all** Redis refresh token keys for `userId`.
  2. The backend writes `auth:revoked_user:<userId>` to Redis with a TTL at least equal to the access token lifetime (**15 minutes**).
  3. The NestJS JWT AuthGuard checks `auth:revoked_user:<userId>` in Redis on protected requests so suspended or deactivated users lose API access **immediately**, even before their 15-minute access token expires.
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

- **Application-level storage abstraction:** Keep object storage behind an application-level interface so providers can change without rewriting business logic. Use **MinIO** in local development (S3-compatible local testing) and **AWS S3** in staging and production (mature access controls and lifecycle policies).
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

1. **Authorization Code Flow:** TryTrial uses the OAuth 2.0 **Authorization Code flow** (with PKCE recommended) initiated via the backend (`GET /api/v1/auth/google`), requesting `openid`, `email`, and `profile` scopes.
2. **State and Nonce Protection:** Before redirecting to Google, the backend generates cryptographically random `state` (CSRF / login-CSRF protection) and `nonce` (OIDC ID token replay protection) values, stores their cryptographic hashes in **Redis** with a short TTL (e.g., 10 minutes), binds `state` to the initiating browser session (`HttpOnly` state cookie), and enforces single-use atomic consumption on callback.
3. **Backend Token Exchange:** On callback (`GET /api/v1/auth/google/callback`), NestJS validates `state` against Redis and exchanges the authorization `code` directly with Google over a back-channel request using `GOOGLE_CLIENT_SECRET`. The frontend never receives `GOOGLE_CLIENT_SECRET` and never directly supplies trusted Google identity claims.

### 10.2 ID Token and Claim Validation

Before accepting any Google identity, the backend OAuth adapter must verify the OIDC `id_token`:

- **Cryptographic signature** against Google's official JWKS public keys.
- **Issuer (`iss`):** Must match `https://accounts.google.com` (or `accounts.google.com`).
- **Audience (`aud`):** Must match TryTrial's configured `GOOGLE_CLIENT_ID`.
- **Expiration (`exp`) and issued-at (`iat`):** Token must not be expired.
- **Nonce (`nonce`):** Must match the single-use `nonce` stored in Redis for that authorization request.
- **Verified Email (`email_verified`):** `email_verified` must be strictly `true` whenever email is used for account identification or linking.

Frontend-provided Google profile data or tokens must never be trusted without backend OIDC verification.

### 10.3 Account Resolution, Creation, and Secure Linking

- **Existing Linked Identity (`(GOOGLE, sub)`):** Look up the `User` linked to Google's immutable subject identifier (`sub`). Never rely on mutable email addresses alone once linked.
- **Existing Unlinked Email/Password Account (No Automatic Linking):** If Google returns a verified `email` matching an existing TryTrial `User` that does **not** have a `(GOOGLE, sub)` identity linked, TryTrial must **not** automatically link or sign into that account. The user must first authenticate to the existing TryTrial account (email + password) and explicitly initiate linking while authenticated (`POST /api/v1/auth/google/link` / authenticated link flow).
- **New Google User Registration:** If no matching `(GOOGLE, sub)` identity or TryTrial account exists, TryTrial creates a new `User` with `role = USER`, `status = ACTIVE`, and `email_verified_at = now()` (satisfied by Google's verified `email_verified = true` claim; note the proposed nullable `User.password_hash` extension in `database-design.md`), creates the `UserProfile`, and persists the `(GOOGLE, sub)` external identity atomically in one PostgreSQL transaction—preventing duplicate accounts via unique constraints on `(provider, provider_user_id)` and `User.email`.

### 10.4 Account Status, Token Issuance, and Credential Hygiene

- **Account-Status & Authorization Enforcement:** Google authentication never bypasses TryTrial security checks. Accounts with `User.status = BLOCKED` (administrative suspension), `INACTIVE`, or pending 30-day erasure (`erasure_requested_at != NULL`) are rejected, and all platform role, `ClubMembership`, and `UserBlock` authorization rules apply identically.
- **TryTrial Token Issuance:** After successful verification and status checks, TryTrial issues its **own** 15-minute in-memory JWT access token and 7-day rotating `HttpOnly; Secure; SameSite=Lax` refresh cookie (with `XSRF-TOKEN` CSRF protection and Redis session storage), without placing access tokens or refresh tokens in callback URLs or query strings.
- **Logging & Secret Hygiene:** Never expose `GOOGLE_CLIENT_SECRET` to the frontend, avoid storing Google access/refresh tokens unless explicitly justified, and never log authorization codes, Google ID tokens, client secrets, or TryTrial JWT/refresh tokens.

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
