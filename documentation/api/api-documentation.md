# TryTrial – Week 1 API Documentation

**Document Version:** 1.0  
**Project Name:** TryTrial  
**API Base Path:** `/api/v1`  
**Architecture:** NestJS + TypeScript (Clean Architecture – Presentation Layer Contracts)  
**Scope:** Week 1 Only (Authentication & User Management, Player Profiles & Discovery, Club Management)  
**Source Documents:** `project-requirements.md`, `use-cases-and-workflows.md`, `system-architecture.md`, `database-design.md`, `authentication-security.md`

---

## 1. Purpose and Scope

This document defines the RESTful API contracts for **Week 1** of TryTrial. It covers exactly three core modules:

1. **Authentication and User Management** (including User Blocking and Admin Account Suspension)
2. **Player Profiles and Discovery**
3. **Club Management** (Manager Applications, Clubs, Invitations, Join Requests, Memberships, and Manager Transfers)

### Out of Scope (Not Documented Here)

In accordance with Week 1 scope restrictions, this document intentionally excludes all Week 2–4 features and removed concepts:

- Football social media posts, feeds, likes, comments, or saved posts
- AI opportunity discovery and AI content moderation
- Individual and club real-time chat (only membership revocation side effects are noted)
- Live streaming and streaming payments
- Tournament management, organization management, referee features, RAG, and Next.js

---

## 2. Clean Architecture & API Design Principles

- **Presentation Layer Contract:** Controllers validate DTOs, invoke authentication/authorization guards, delegate exclusively to Application Layer use cases, and map results to HTTP responses.
- **Framework & Persistence Independence:** Domain entities and Application use cases never depend on NestJS HTTP decorators, Prisma, Redis, or AWS S3 SDKs.
- **No Internal Persistence Leakage:** Database-internal constructs (e.g., `password_hash`, Redis keys, `otp_hash`, raw internal object-storage credentials) are never exposed in API responses.
- **Transactional Integrity:** Multi-step PostgreSQL mutations (club creation, invitation acceptance, join-request approval, manager transfer, leave/removal) execute inside database transactions; Redis OTP operations and external email dispatch execute explicitly outside PostgreSQL transactions.
- **Role vs. Membership Separation:** Platform roles (`User.role`: `USER`, `ADMIN`) are separate from club membership roles (`ClubMembership.role`: `PLAYER`, `MANAGER`). Club manager authority is resolved dynamically from active `ClubMembership` records, never from a global user role.

---

## 3. Common API Standards

### 3.1 HTTP Methods

| Method | Usage |
|---|---|
| `GET` | Retrieve single resources or paginated/filtered collections (idempotent, read-only) |
| `POST` | Create resources or execute state-transition workflow actions (verify, login, accept, reject, approve, cancel, leave, remove, transfer) |
| `PATCH` | Partial update of mutable fields on an existing resource |
| `DELETE` | Remove associations (positions, skills, user blocks) |

### 3.2 HTTP Status Codes

| Code | Meaning | Typical Usage |
|---|---|---|
| `200 OK` | Success | Successful `GET`, `PATCH`, `DELETE` (with payload), login, refresh, logout, or state-transition `POST` |
| `201 Created` | Resource Created | User registration, player profile creation, manager application, club creation, invitation, join request, transfer request, user block |
| `204 No Content` | Success (No Body) | Optional for `DELETE` operations returning no payload |
| `400 Bad Request` | Validation / Malformed Input | Zod/DTO validation failures, malformed UUIDs, invalid query filters, invalid file metadata |
| `401 Unauthorized` | Authentication Failure | Missing, invalid, or expired JWT; invalid login credentials; invalid/reused refresh token |
| `403 Forbidden` | Authorization / Policy Failure | Insufficient role (`ADMIN` required), non-manager club action, suspended (`BLOCKED`) account, `UserBlock` restriction, missing/invalid CSRF token |
| `404 Not Found` | Missing Resource | Target user, player profile, club, application, invitation, join request, or transfer does not exist |
| `409 Conflict` | Business State / Uniqueness Conflict | Duplicate email/username, duplicate `(name, district)`, active membership conflict, duplicate pending request/invitation, cooldown violation |
| `422 Unprocessable Entity` | Semantic Domain Violation | Invalid state transition (e.g., manager attempting to leave club without transfer, non-player transfer target) |
| `429 Too Many Requests` | Rate Limit / Cooldown Exceeded | Auth endpoint rate limits, OTP resend cooldown (60s) or hourly cap (5/hour) |
| `500 Internal Server Error` | Unexpected Failure | Unhandled server or persistence error (never exposes stack traces or secrets) |
| `503 Service Unavailable` | Downstream Failure | Temporary external email or storage outage where applicable |

### 3.3 Request and Response Headers

- **Standard Request Headers:**
  - `Content-Type: application/json` (for JSON bodies)
  - `Accept: application/json`
  - `Authorization: Bearer <accessToken>` (for protected endpoints)
  - `X-CSRF-Token: <csrfToken>` (required on cookie-authenticated `POST /api/v1/auth/refresh` and `POST /api/v1/auth/logout`)
- **Standard Response Headers:**
  - `Content-Type: application/json; charset=utf-8`
  - `X-Request-Id: <uuid>` (request correlation ID for Pino/Loki tracing)
  - `Set-Cookie` (on `login` and `refresh`: `HttpOnly; Secure; SameSite=Lax; Path=/api/v1/auth` for refresh token + readable `XSRF-TOKEN` cookie)
  - `Retry-After` (optional seconds on `429 Too Many Requests`)

### 3.4 Data Format Conventions

- **UUIDs:** All entity IDs use UUID v4 strings (`"550e8400-e29b-41d4-a716-446655440000"`).
- **Dates & Timestamps:**
  - Date-only fields (`date_of_birth`): ISO 8601 `YYYY-MM-DD`.
  - Timestamp fields (`created_at`, `expires_at`, `reviewed_at`, etc.): ISO 8601 UTC `YYYY-MM-DDTHH:mm:ss.sssZ`.
- **Field Naming:** JSON request/response payloads follow consistent `camelCase` DTO conventions mapped cleanly to the underlying database schema.

### 3.5 Standard Success Response Structure

**Single Resource / Action Response:**

```json
{
  "success": true,
  "data": {
    "id": "550e8400-e29b-41d4-a716-446655440000"
  },
  "meta": {
    "requestId": "9c2e8b12-3f4a-4e8d-9b5e-123456789abc",
    "timestamp": "2026-12-07T18:00:00.000Z"
  }
}
```

**Paginated Collection Response:**

```json
{
  "success": true,
  "data": [],
  "pagination": {
    "page": 1,
    "limit": 20,
    "totalItems": 84,
    "totalPages": 5,
    "hasNextPage": true,
    "hasPreviousPage": false
  },
  "meta": {
    "requestId": "9c2e8b12-3f4a-4e8d-9b5e-123456789abc",
    "timestamp": "2026-12-07T18:00:00.000Z"
  }
}
```

### 3.6 Standard Error Response Structure

```json
{
  "success": false,
  "error": {
    "code": "MANAGER_APPLICATION_COOLDOWN",
    "message": "You must wait 30 days after a rejected application before reapplying.",
    "details": {
      "eligibleAt": "2027-01-05T10:30:00.000Z"
    }
  },
  "meta": {
    "requestId": "9c2e8b12-3f4a-4e8d-9b5e-123456789abc",
    "timestamp": "2026-12-07T18:00:00.000Z"
  }
}
```

**Validation Error Format (`400 Bad Request`):**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed.",
    "details": [
      {
        "field": "email",
        "message": "Must be a valid email address."
      },
      {
        "field": "password",
        "message": "Password does not meet complexity requirements."
      }
    ]
  },
  "meta": {
    "requestId": "9c2e8b12-3f4a-4e8d-9b5e-123456789abc",
    "timestamp": "2026-12-07T18:00:00.000Z"
  }
}
```

### 3.7 Pagination, Filtering, and Sorting Conventions

- **Pagination query params:** `page` (default `1`, min `1`), `limit` (default `20`, min `1`, max `50`).
- **Sorting query params:** `sortBy` (whitelist per endpoint) and `sortOrder` (`asc` | `desc`, default `desc` or endpoint-documented default).
- **Filtering:** Passed as explicit query parameters (`district`, `positionId`, `skillId`, `clubId`, `status`, `q`, etc.). Unknown or invalid filter values fail Zod DTO validation (`400 Bad Request`).

---

## 4. API Security Summary

Full security rationale and test cases are defined in `documentation/setup/authentication-security.md`. Key rules enforced at the API boundary:

- **Password Security:** Passwords are hashed with **Argon2id**; login returns generic invalid-credential messages to prevent email enumeration.
- **Redis-Only OTP & Verification Token:** 6-digit CSPRNG OTPs are stored as keyed **HMAC-SHA256** hashes (`otp_hash`) in Redis with a **10-minute TTL**, max **5** verification attempts, **60-second** resend cooldown, max **5 resends/hour**, and atomic Lua check-and-consume. Email dispatch executes outside PostgreSQL transactions; synchronous delivery failure does not penalize the 60s cooldown. Unauthenticated verification-status checks never accept an email address; they validate a short-lived, single-use hashed `verificationToken` sent in a `POST` request body (never in URLs or query strings).
- **JWT Access & Refresh Tokens:**
  - **Access token:** **15-minute** lifetime, returned in JSON body, held in memory on the frontend, sent via `Authorization: Bearer <accessToken>`. Contains only `sub`, `role`, `jti`, `iat`, `exp` (club permissions are never frozen in JWT claims).
  - **Refresh token:** **7-day** lifetime, stored hashed in Redis (`auth:refresh:<userId>:<familyId>`), delivered in `HttpOnly; Secure; SameSite=Lax` cookie scoped to `/api/v1/auth`.
  - **Rotation & reuse detection:** Every refresh rotates the token; presenting an already-rotated token revokes the entire token family in Redis.
- **CSRF & CORS:** Cookie-authenticated `/auth/refresh` and `/auth/logout` require double-submit CSRF (`XSRF-TOKEN` cookie + `X-CSRF-Token` header) and strict `FRONTEND_ORIGIN` CORS (`Access-Control-Allow-Credentials: true`).
- **Immediate Revocation & Suspension:** `ADMIN` suspension (`User.status = BLOCKED`) or deactivation (`INACTIVE`) deletes all user refresh tokens in Redis and sets `auth:revoked_user:<userId>` (TTL ≥ 15m). On protected requests, `JwtAuthGuard` / `JwtStrategy` validate the `Authorization: Bearer <accessToken>` JWT via `JWT_ACCESS_SECRET` (rejecting refresh tokens), check `auth:revoked_user:<userId>` in Redis (`401 UNAUTHORIZED`), verify authoritative PostgreSQL `status === ACTIVE` (`403 ACCOUNT_SUSPENDED` / `ACCOUNT_INACTIVE` / `ACCOUNT_NOT_VERIFIED`, or `401 UNAUTHORIZED` if missing), and resolve `request.user.role` from PostgreSQL while failing closed (`500 INTERNAL_SERVER_ERROR`) if Redis or PostgreSQL is unreachable.
- **Authorization:** Backend guards/use cases enforce platform roles (`USER`, `ADMIN`), membership-based club authority (`ClubMembership.role = MANAGER`, `status = ACTIVE`), resource ownership, and directional `UserBlock` restrictions.
- **HTTP Hardening & Logging:** `Helmet` headers, endpoint rate limiting, Zod DTO validation, and `Pino` logging that strictly redacts passwords, OTPs, tokens, presigned URLs, and unnecessary PII.

---

## 5. Module 1: Authentication and User Management APIs

### 5.1 Registration and Email Verification

#### `POST /api/v1/auth/register` — Register User

- **Purpose:** Create a new unverified `User` (`role = USER`, `status = PENDING_VERIFICATION`, `email_verified_at = null`) and initial `UserProfile`, then store a 6-digit OTP hash in Redis and send it via email outside the DB transaction. (`PlayerProfile` is optional and not required here.)
- **Authentication:** Public
- **Request Body:**
```json
{
  "email": "player@example.com",
  "password": "StrongPassword!123",
  "userName": "rahul_kerala",
  "displayName": "Rahul Menon"
}
```
- **Success Response (`201 Created`):**
```json
{
  "success": true,
  "data": {
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "email": "player@example.com",
    "role": "USER",
    "status": "PENDING_VERIFICATION",
    "verificationToken": "<opaque-short-lived-single-use-token>",
    "verificationTokenExpiresInSeconds": 600,
    "otpSent": true,
    "otpExpiresInSeconds": 600,
    "resendCooldownSeconds": 60
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Failure / Alternative Cases:**
  - `400 VALIDATION_ERROR`: Invalid email, weak password, or invalid `userName` format.
  - `409 EMAIL_ALREADY_REGISTERED` / `USERNAME_TAKEN`: Email or `userName` already exists.
  - `201` with `otpSent: false` (or `503` recovery via resend): If PostgreSQL commits `PENDING_VERIFICATION` user but synchronous email delivery fails, the user remains `PENDING_VERIFICATION` and the 60s resend cooldown is cleared so they can retry via `POST /api/v1/auth/resend-otp`.

*(Security note: `verificationToken` is generated as a cryptographically random opaque token; only its cryptographic hash is stored in Redis with a 10-minute TTL and single-use consumption.)*

#### `POST /api/v1/auth/verify-email` — Verify Email OTP

- **Purpose:** Verify the 6-digit OTP via atomic Redis check-and-consume, then activate the `User` (`status = ACTIVE`, `email_verified_at = now()`) in a PostgreSQL transaction.
- **Authentication:** Public (rate-limited)
- **Request Body:**
```json
{
  "email": "player@example.com",
  "otp": "482910"
}
```
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "status": "ACTIVE",
    "emailVerifiedAt": "2026-12-07T18:05:12.000Z"
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Failure Cases:**
  - `400 OTP_INVALID_OR_EXPIRED`: Incorrect OTP (increments Redis `attempts`) or missing/expired (>10m) OTP.
  - `429 OTP_ATTEMPT_LIMIT_EXCEEDED`: 5 failed attempts reached; OTP invalidated in Redis.
  - `409 ACCOUNT_ALREADY_VERIFIED`: Account is already `ACTIVE`.
  - `403 ACCOUNT_SUSPENDED`: Account is `BLOCKED`.

#### `POST /api/v1/auth/resend-otp` — Resend Email OTP

- **Purpose:** Generate a new 6-digit OTP in Redis (resetting `attempts = 0` and 10m TTL) and send it via email outside DB transactions, enforcing the 60-second cooldown and 5/hour resend cap.
- **Authentication:** Public (rate-limited)
- **Request Body:**
```json
{
  "email": "player@example.com"
}
```
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "otpSent": true,
    "otpExpiresInSeconds": 600,
    "resendCooldownSeconds": 60
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Failure Cases:**
  - `429 OTP_RESEND_COOLDOWN` / `RATE_LIMIT_EXCEEDED`: Requested within the **60-second** cooldown, more than **5 resends/hour**, or while an OTP verification activation is currently in progress.
  - `409 ACCOUNT_ALREADY_VERIFIED`: Account is already verified (`ACTIVE`).
  - `403 ACCOUNT_SUSPENDED` / `ACCOUNT_INACTIVE`: Account is `BLOCKED` or `INACTIVE`.
  - `503 SERVICE_UNAVAILABLE`: Temporary email delivery outage (`{ "otpSent": false, "resendCooldownSeconds": 0 }`); resend cooldown and hourly quota are rolled back so the user can retry immediately without penalty.
- **Anti-Enumeration Behavior:** If the submitted email is not registered, the endpoint returns the same generic `200 OK` response (`{ "otpSent": true, "otpExpiresInSeconds": 600, "resendCooldownSeconds": 60 }`) without sending an email or storing verification state.
- **OTP Validity Rules:** Each successful resend issues a fresh 6-digit OTP with a **10-minute** (`600` seconds) expiry, resets verification attempts to `0` (max `5`), enforces a **60-second** cooldown and **5 resends per hour**, and immediately invalidates any prior OTP. *(In local `NODE_ENV=development` only, the backend also outputs the generated OTP to the local terminal before SMTP dispatch for testing convenience; this never runs in production or test environments.)*

#### `POST /api/v1/auth/verification-status` — Retrieve Verification Status (Token-Based)

- **Purpose:** Check email verification status and resend cooldown using the short-lived, single-use `verificationToken` returned at registration. Unauthenticated lookup by email address (e.g., `?email=...`) is strictly prohibited to prevent email enumeration.
- **Authentication:** Short-lived, single-use `verificationToken` in request body (never in URL path or query string)
- **Request Body:**
```json
{
  "verificationToken": "<opaque-short-lived-single-use-token>"
}
```
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "status": "PENDING_VERIFICATION",
    "isVerified": false,
    "emailVerifiedAt": null,
    "resendAvailableAt": "2026-12-07T18:01:00.000Z"
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Field Notes:** `status`, `isVerified`, and `emailVerifiedAt` are read authoritatively from PostgreSQL (`resendAvailableAt` is `null` once verified or when no active resend cooldown remains).
- **Failure Cases:**
  - `400 VALIDATION_ERROR`: Missing or empty `verificationToken` field.
  - `401 VERIFICATION_TOKEN_INVALID`: Token is invalid, expired, or already used (consumed atomically on first check). Returns a uniform generic error without revealing whether any email address is registered.

### 5.2 Authentication & Session Lifecycle

#### `POST /api/v1/auth/login` — User Login

- **Purpose:** Authenticate with email and password (Argon2id), verify `User.status = ACTIVE` and `email_verified_at != null`, issue 15-minute access token, and set 7-day rotating `HttpOnly` refresh cookie + `XSRF-TOKEN` cookie. Administrators (`User.role = ADMIN`, created via the secure idempotent seed process—no public admin registration) use this exact shared endpoint and receive `"role": "ADMIN"` in `data.user.role` and the JWT `role` claim.
- **Authentication:** Public (rate-limited)
- **Validation Rules:** `email` must be a valid normalized email string; `password` must be a non-empty string (validated via Zod DTO before Argon2id check).
- **Request Body:**
```json
{
  "email": "player@example.com",
  "password": "StrongPassword!123"
}
```
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "accessToken": "<jwt-access-token>",
    "expiresInSeconds": 900,
    "user": {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "email": "player@example.com",
      "role": "USER",
      "status": "ACTIVE",
      "userName": "rahul_kerala",
      "displayName": "Rahul Menon",
      "hasPlayerProfile": false,
      "activeClubMembership": null
    }
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Cookies Set on `200 OK`:**
  - `refreshToken`: `HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`, `Max-Age=604800`, `Secure` when `COOKIE_SECURE=true` or `NODE_ENV=production` (optional `COOKIE_DOMAIN`). Never returned in the JSON body.
  - `XSRF-TOKEN`: readable cookie (`httpOnly: false`), `SameSite=Lax`, `Path=/`, `Max-Age=604800`, matching `Secure`/`Domain` attributes for double-submit CSRF validation on refresh/logout endpoints.
- **Field Notes:** `hasPlayerProfile` reflects whether the user has created a `PlayerProfile`, and `activeClubMembership` reflects the user's current `ACTIVE` `ClubMembership` (`{ membershipId, clubId, clubName, role, joinedAt } | null`) on an `ACTIVE` club.
- **Failure Cases:**
  - `400 VALIDATION_ERROR`: Missing or malformed `email` or `password` field.
  - `401 INVALID_CREDENTIALS`: Email not found, account has no password set, or password mismatch (generic message; evaluated before account status checks to avoid enumeration).
  - `403 ACCOUNT_NOT_VERIFIED`: `status = PENDING_VERIFICATION` or `email_verified_at == null` (only after password verification succeeds).
  - `403 ACCOUNT_SUSPENDED`: `status = BLOCKED` (only after password verification succeeds).
  - `403 ACCOUNT_INACTIVE`: `status = INACTIVE` (deactivated or erasure completed; only after password verification succeeds).
  - `403 ACCOUNT_ERASURE_PENDING`: Account is in the 30-day erasure grace period (`erasure_requested_at != null`, `erasure_completed_at == null`, `now < erasure_scheduled_at`). Normal login is blocked (no access/refresh tokens issued); `error.details` returns `erasureRequestedAt`, `erasureScheduledAt`, and a freshly issued scoped `erasureActionToken` (15-minute TTL) for querying `POST /api/v1/users/me/erasure-request/status` or calling `POST /api/v1/users/me/erasure-request/cancel`.

#### `POST /api/v1/auth/refresh` — Refresh Access Token

- **Purpose:** Validate `Origin`/`Referer` + double-submit CSRF protection, verify the `HttpOnly` `refreshToken` JWT, confirm `User.status === ACTIVE` in PostgreSQL, atomically rotate the refresh session in Redis (`auth:refresh:<userId>:<familyId>`), issue a new 15-minute access token, and set rotated `refreshToken` and `XSRF-TOKEN` cookies.
- **Authentication:** `HttpOnly` `refreshToken` cookie + `XSRF-TOKEN` cookie + `X-CSRF-Token` header + trusted `Origin`/`Referer` matching `FRONTEND_ORIGIN`
- **Request Body:** None (refresh tokens passed in the JSON body or URL are ignored)
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "accessToken": "<new-jwt-access-token>",
    "expiresInSeconds": 900
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Cookies Set on `200 OK`:** Rotates both `refreshToken` (`HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`, `Max-Age=604800`, environment `Secure`/optional `COOKIE_DOMAIN`) and `XSRF-TOKEN` (`httpOnly: false`, `SameSite=Lax`, `Path=/`, `Max-Age=604800`). Neither is returned in the JSON body.
- **Failure Cases:**
  - `401 REFRESH_TOKEN_INVALID`: Missing/malformed/expired refresh cookie, non-refresh JWT type, missing session in Redis, or missing/unverified user (clears `refreshToken` and `XSRF-TOKEN` cookies).
  - `401 REFRESH_TOKEN_REUSE_DETECTED`: Previously rotated or compromised refresh token replayed; atomically marks the session family `REVOKED` in Redis and clears cookies.
  - `403 CSRF_TOKEN_INVALID`: Missing/mismatched `X-CSRF-Token` vs `XSRF-TOKEN` cookie, or missing/untrusted `Origin`/`Referer` header (does not clear existing cookies).
  - `403 ACCOUNT_SUSPENDED` / `ACCOUNT_INACTIVE`: Account is no longer `ACTIVE` in PostgreSQL; revokes all user sessions in Redis (`auth:revoked_user:<userId>`) without wildcard scans and clears cookies.

#### `POST /api/v1/auth/logout` — Logout

- **Purpose:** Verify `Origin`/`Referer` + double-submit CSRF protection, read the `HttpOnly` `refreshToken` cookie, verify its refresh JWT, delete only that refresh token family from Redis (`auth:refresh:<userId>:<familyId>` + remove from `auth:user_families:<userId>`), and clear `refreshToken` and `XSRF-TOKEN` cookies. Other active device sessions remain unaffected.
- **Authentication:** `HttpOnly` `refreshToken` cookie + `XSRF-TOKEN` cookie + `X-CSRF-Token` header + trusted `Origin`/`Referer` matching `FRONTEND_ORIGIN` (refresh tokens sent in the JSON body or URL are ignored)
- **Request Body:** None
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": { "loggedOut": true },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Cookies Cleared on `200 OK`:** Clears `refreshToken` (`HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`) and `XSRF-TOKEN` (`httpOnly: false`, `SameSite=Lax`, `Path=/`). Missing, malformed, or expired refresh cookies still clear client cookies and return `200 OK { "loggedOut": true }` idempotently once CSRF/Origin passes (without acting on unverified JWT claims).
- **Failure Cases:**
  - `403 CSRF_TOKEN_INVALID`: Missing/mismatched `X-CSRF-Token` vs `XSRF-TOKEN` cookie, or missing/untrusted `Origin`/`Referer` (does not clear existing cookies).
  - `500 INTERNAL_SERVER_ERROR`: Redis outage while revoking an active session family (fails safely without clearing cookies).

#### `GET /api/v1/auth/me` — Retrieve Current Authenticated User

- **Purpose:** Return the authenticated user's account summary, `UserProfile`, `hasPlayerProfile` flag, and current active `ClubMembership` summary (`role`: `PLAYER` | `MANAGER`, `clubId`, `clubName`).
- **Authentication:** Required (`Bearer` JWT; `ACTIVE` account)
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "email": "player@example.com",
    "role": "USER",
    "status": "ACTIVE",
    "emailVerifiedAt": "2026-12-07T18:05:12.000Z",
    "profile": {
      "userName": "rahul_kerala",
      "displayName": "Rahul Menon",
      "profileImageUrl": "https://cdn.example.com/public/profiles/uuid.webp",
      "location": "Kochi, Kerala",
      "showOnlineStatus": true
    },
    "hasPlayerProfile": true,
    "activeClubMembership": {
      "membershipId": "...",
      "clubId": "...",
      "clubName": "Kochi United FC",
      "role": "PLAYER",
      "joinedAt": "2026-12-07T19:00:00.000Z"
    }
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Field Notes:** `profile.profileImageUrl` maps from `UserProfile.profile_image` (or `profile: null` if no profile exists); `lastSeenAt`, `phoneNo`, `dateOfBirth`, `passwordHash`, and internal moderation/erasure metadata are omitted. `hasPlayerProfile` reflects `PlayerProfile` existence, and `activeClubMembership` reflects the user's current `ACTIVE` `ClubMembership` on an `ACTIVE` club (`null` when unattached).
- **Failure Cases:**
  - `401 UNAUTHORIZED`: Missing, invalid, expired, or revoked (`auth:revoked_user:<userId>`) access token, or user record missing.
  - `403 ACCOUNT_SUSPENDED` / `ACCOUNT_INACTIVE` / `ACCOUNT_NOT_VERIFIED`: Authoritative PostgreSQL status is not `ACTIVE` or email is unverified.

#### `POST /api/v1/auth/forgot-password` — Request Password Reset

- **Purpose:** Accept a user email address, enforce Redis-backed anti-enumeration cooldown (`60` seconds) and hourly quota (`5` requests/hour) keyed by `sha256(email)` (`auth:password_reset:cooldown:<emailHash>`, `auth:password_reset:quota:<emailHash>`), issue an opaque cryptographically random reset token stored only as a SHA-256 hash (`auth:password_reset:token:<tokenHash>`, TTL `900` seconds / `15` minutes configurable via `PASSWORD_RESET_TTL_SECONDS`, user pointer `auth:password_reset:user:<userId>`), and send `${FRONTEND_ORIGIN}/reset-password#token=...` via retryable SMTP delivery (without logging raw tokens or URLs). Using a URL fragment prevents the secret token from being transmitted in HTTP `GET` requests or `Referer` headers. Always returns the same `200 OK` generic payload for registered active users, unknown emails, unverified/blocked/inactive accounts, and SMTP delivery failures.
- **Authentication:** None (public; controller rate limit `@Throttle(5 req / 60s)` + per-`emailHash` Redis cooldown & hourly quota)
- **Request Body (`ForgotPasswordRequestDto`):**
```json
{
  "email": "player@example.com"
}
```
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "requested": true,
    "message": "If an account with that email exists, password reset instructions have been sent."
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Anti-Enumeration & Rollback Behavior:** Unknown emails and non-eligible accounts (`PENDING_VERIFICATION`, `BLOCKED`, `INACTIVE`) skip token issuance/email delivery but consume the same `emailHash` cooldown/quota budget and return the identical `200 OK` response. If email delivery fails after `2` attempts, the issued Redis token and pointer are rolled back cleanly while cooldown and hourly quota keys are intentionally **preserved** (so registered and unknown emails exhibit identical `429 PASSWORD_RESET_COOLDOWN` behavior even during SMTP outages); logs redact tokens/secrets, and the client still receives `200 OK`.
- **Failure Cases:**
  - `400 VALIDATION_ERROR`: Malformed email format, empty string, or exceeds `255` characters.
  - `429 PASSWORD_RESET_COOLDOWN`: Cooldown (`60s`) active or hourly limit (`5` requests/`3600s`) exceeded for `emailHash` (includes `Retry-After` / error details).
  - `429 Too Many Requests`: NestJS route throttler triggered (`> 5` requests in `60s`).
  - `500 INTERNAL_SERVER_ERROR`: Redis cooldown check unavailable before request processing.

#### `POST /api/v1/auth/reset-password` — Complete Password Reset

- **Purpose:** Atomically reserve a valid `PENDING` password reset token in Redis (`auth:password_reset:token:<tokenHash>` -> `status: "COMMITTING"` with `auth:password_reset:lock:<tokenHash>` lease), load and validate the `ACTIVE` verified user in PostgreSQL, revoke all refresh-token session families (`auth:refresh:<userId>:<familyId>`) and advance monotonic millisecond user-wide access-token revocation (`auth:revoked_user:<userId>` = `revokedBeforeMs`) pre-commit, hash `newPassword` using Argon2id, re-confirm the reservation was not superseded while hashing (`confirmResetTokenReservation`), update `User.passwordHash` in PostgreSQL, re-run monotonic revocation post-commit (closing concurrent old-password login/refresh races), and atomically transition the token to `CONSUMED` (`status: "CONSUMED"`, `KEEPTTL`, verifying both `status == "COMMITTING"` and matching `lock_token`). Does **not** automatically log the user in, while subsequent new-password logins mint `iatMs > revokedBeforeMs` so re-authentication succeeds immediately.
- **Authentication:** None (public; single-use reset token in request body; controller throttled `@Throttle(5 req / 60s)`). Frontend extracts the `#token=` fragment into state and clears browser history via `history.replaceState`, `<meta name="referrer" content="no-referrer" />` + `Referrer-Policy: no-referrer` prevent referrer leaks, and `PinoAppLogger` redacts `token`, `newPassword`, `resetToken`, and `resetUrl`.
- **Request Body (`ResetPasswordRequestDto`):**
```json
{
  "token": "opaque-url-safe-reset-token",
  "newPassword": "NewStrongPassword!1"
}
```
  - Note: `confirmPassword` is validated on the frontend and intentionally omitted from the backend contract; `newPassword` uses the same rules as registration (`8–128` chars, uppercase, lowercase, digit, special character).
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "passwordReset": true,
    "message": "Your password has been reset. Please sign in with your new password."
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Failure States & Recovery Behavior:**
  - **Pre-commit / PostgreSQL failure:** If user validation, session revocation, Argon2id hashing, or `updatePasswordHash` fails before PostgreSQL commits the new password, `releaseResetReservation` reverts the Redis token from `COMMITTING` back to `PENDING` (matching `lock_token`) and deletes `auth:password_reset:lock:<tokenHash>` so the user can retry while the token has remaining TTL.
  - **Partial-success failure (PostgreSQL committed, Redis `consumeResetToken` fails):** `consumeResetToken` is retried once. If Redis still fails, the reservation is **never** reverted back to `PENDING` (`status` stays `COMMITTING`, blocking all reuse/concurrency permanently until TTL expiry, and user sessions remain revoked). Returns `503 SERVICE_UNAVAILABLE` rather than falsely claiming success.
- **Failure Cases:**
  - `400 VALIDATION_ERROR`: Missing/malformed `newPassword` complexity or empty token field.
  - `400 PASSWORD_RESET_TOKEN_INVALID`: Invalid token format, missing, expired, already `CONSUMED`, concurrent `IN_PROGRESS`/`COMMITTING` request, or non-verified/missing user.
  - `403 ACCOUNT_SUSPENDED` / `ACCOUNT_INACTIVE`: Account is `BLOCKED` or `INACTIVE` in PostgreSQL.
  - `429 Too Many Requests`: NestJS route throttler triggered (`> 5` requests in `60s`).
  - `503 SERVICE_UNAVAILABLE`: PostgreSQL updated the password, but Redis failed to finalize token consumption after retry (token remains locked as `COMMITTING` to prevent reuse).

### 5.3 User Profile Management

#### `GET /api/v1/users/me/profile` — Retrieve Own User Profile

- **Purpose:** Retrieve full `UserProfile` fields for the authenticated user.
- **Authentication:** Required (`ACTIVE` user)
- **Success Response (`200 OK`):** Returns `userName`, `displayName`, `phoneNo`, `dateOfBirth`, `profileImage` (resolved public URL), `bio`, `location`, `showOnlineStatus`, `lastSeenAt`.

#### `GET /api/v1/users/:userId/profile` — Retrieve Another User's Public Profile

- **Purpose:** Retrieve another user's public general `UserProfile` information (`id`, `userName`, `displayName`, `profileImage` resolved public URL, `bio`, `location`, `showOnlineStatus`, and conditional `lastSeenAt` which is masked to `null` when `showOnlineStatus = false`).
- **Scope & Separation from PlayerProfile:** This endpoint covers the general `UserProfile` only—it never exposes `PlayerProfile` fields (`experienceYears`, `district`, positions, skills, `isDiscoverable`). Setting `PlayerProfile.isDiscoverable = false` restricts football player discovery and football profile views only; it does **not** hide the user's general public `UserProfile` returned by this endpoint.
- **Private Fields Excluded:** Never exposes `email`, `phoneNo`, `dateOfBirth`, `passwordHash`, suspension metadata (`blockedAt`, `blockedBy`), or internal auth/session data.
- **Authentication:** Required (`ACTIVE` user via Bearer JWT)
- **Path Parameters:** `userId` (valid UUID)
- **Authorization / Eligibility / Blocking Rules:**
  - Target user must exist and have `User.status = ACTIVE` (and `erasureCompletedAt = null`) with a `UserProfile`; missing, `PENDING_VERIFICATION`, `INACTIVE`, and administratively `BLOCKED` targets all return uniform `404 USER_NOT_FOUND` so account status and suspension state are never leaked.
  - If directional `UserBlock(target -> requester)` exists (and `requester !== target`), access is denied with `403 FORBIDDEN`. Blocker A's minimal blocked-user identification is exposed solely via `GET /api/v1/users/blocks` and does not restore general profile access.
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "id": "550e8400-e29b-41d4-a716-446655440010",
    "userName": "rahul_menon",
    "displayName": "Rahul Menon",
    "profileImage": "https://trytrial-dev-public.s3.us-east-1.amazonaws.com/public/users/.../avatar.webp",
    "bio": "Midfielder based in Ernakulam",
    "location": "Kochi, Kerala",
    "showOnlineStatus": true,
    "lastSeenAt": "2026-12-28T11:30:00.000Z"
  },
  "meta": {
    "requestId": "9c2e8b12-3f4a-4e8d-9b5e-123456789abc",
    "timestamp": "2026-12-29T10:00:00.000Z"
  }
}
```
- **Failure Cases:**
  - `400 VALIDATION_ERROR`: Malformed `userId` UUID path parameter.
  - `401 UNAUTHORIZED`: Missing, invalid, expired, or revoked access token.
  - `403 FORBIDDEN`: Directional `UserBlock(target -> requester)` exists (or caller's own account is not `ACTIVE`).
  - `404 USER_NOT_FOUND`: Target user does not exist, has no profile, or is not an eligible `ACTIVE` account.

#### `PATCH /api/v1/users/me/profile` — Update Own User Profile

- **Purpose:** Update permitted `UserProfile` fields.
- **Authentication:** Required (`ACTIVE` user)
- **Request Body:**
```json
{
  "userName": "rahul_menon",
  "displayName": "Rahul Menon",
  "phoneNo": "+919876543210",
  "dateOfBirth": "2002-05-14",
  "bio": "Midfielder based in Ernakulam",
  "location": "Kochi, Kerala",
  "showOnlineStatus": true
}
```
- **Success Response (`200 OK`):** Returns updated `UserProfile`.
- **Failure Cases:** `400 VALIDATION_ERROR`, `409 USERNAME_TAKEN`.

#### `PATCH /api/v1/users/me/profile/image` — Validate, Promote & Update Profile Image Reference

- **Purpose:** Verify and atomically consume the single-use `jti` `uploadToken` (via Redis), validate the staged upload in `STORAGE_PRIVATE_BUCKET` (`staging/users/{userId}/{uuid}.{ext}`), strip EXIF/embedded metadata and re-encode to WebP via `Sharp`, upload the sanitized image server-side to an immutable `public/users/{userId}/{uuid}.webp` key in `STORAGE_PRIVATE_BUCKET` -> `STORAGE_PUBLIC_BUCKET`, commit `finalKey` to PostgreSQL first, and asynchronously remove both the staging object and any previous managed profile image.
- **Authentication:** Required (`ACTIVE` user)
- **Request Body:**
```json
{
  "objectKey": "staging/users/550e8400-e29b-41d4-a716-446655440000/9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d.png",
  "uploadToken": "<hmac-signed-single-use-upload-intent-token>"
}
```
- **Success Response (`200 OK`):** Returns `{ "profileImageKey": "public/users/.../final.webp", "profileImageUrl": "..." }`.
- **Failure Cases:** `400 VALIDATION_ERROR`, `400 FILE_VALIDATION_FAILED` (missing staging object, empty/oversized >5 MB file, animated/multi-page image, magic-byte/MIME mismatch, corrupt image, or excessive pixel dimensions), `403 FORBIDDEN` (invalid, expired, already-consumed `jti`, or mismatched `uploadToken`, staging key ownership mismatch, or S3 metadata mismatch), `404 PROFILE_NOT_FOUND`.

### 5.4 Account Management & Administrative Suspension

#### `POST /api/v1/users/me/deactivate` — Deactivate Own Account

- **Purpose:** Soft-deactivate the user's account (`User.status = INACTIVE`), delete all Redis refresh sessions, and set `auth:revoked_user:<userId>` so active tokens fail immediately. Preserves historical `ClubMembership` and `ManagerApplication` records.
- **Authentication:** Required (`ACTIVE` user; password confirmation optional/recommended)
- **Success Response (`200 OK`):** `{ "status": "INACTIVE" }`.
- **Business Constraints:** If the user is currently the sole active `MANAGER` of an `ACTIVE` club, they must first transfer manager responsibility (`UC-CLUB-12`) or deactivate the club (`POST /api/v1/clubs/:clubId/deactivate`).
- **Failure Cases:**
  - `401 UNAUTHORIZED`: Missing, invalid, expired, or Redis-revoked Bearer access token (or missing user record).
  - `403 ACCOUNT_NOT_VERIFIED` / `403 ACCOUNT_SUSPENDED` / `403 ACCOUNT_INACTIVE` / `403 ACCOUNT_ERASURE_PENDING`: Account is unverified, administratively `BLOCKED`, already `INACTIVE`, or concurrently entered a pending erasure grace period.
  - `422 SOLE_CLUB_MANAGER_CANNOT_DEACTIVATE`: Caller is currently the sole active `MANAGER` of an `ACTIVE` club and must transfer manager responsibility or deactivate the club first.
  - `500 INTERNAL_SERVER_ERROR`: Unexpected PostgreSQL or Redis failure (including post-commit Redis session-revocation failure, where `User.status` in PostgreSQL is already committed as `INACTIVE`).

#### `POST /api/v1/users/me/erasure-request` — Request Account Erasure (30-Day Grace Period)

- **Purpose:** Initiate user-requested account erasure under the **30-day grace period** policy. Within a PostgreSQL transaction: sets `User.status = INACTIVE`, `erasure_requested_at = now`, `erasure_scheduled_at = now + 30 days`, and `erasure_cancelled_at = null`. Immediately deletes all Redis refresh sessions, sets `auth:revoked_user:<userId>` (preventing normal login and protected API access), and returns a short-lived scoped `erasureActionToken` (hashed in Redis) for status checks or cancellation.
- **Authentication:** Required (`ACTIVE` user)
- **Business Constraints:** Blocked (`422 SOLE_CLUB_MANAGER_CANNOT_DEACTIVATE`) if user is the sole active `MANAGER` of an `ACTIVE` club until transfer or club deactivation completes.
- **Success Response (`202 Accepted`):**
```json
{
  "success": true,
  "data": {
    "status": "INACTIVE",
    "erasureStatus": "PENDING",
    "erasureRequestedAt": "2026-12-07T18:00:00.000Z",
    "erasureScheduledAt": "2027-01-06T18:00:00.000Z",
    "erasureActionToken": "<short-lived-scoped-token>"
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Failure Cases:**
  - `401 UNAUTHORIZED`: Missing, invalid, expired, or Redis-revoked Bearer access token (or missing user record).
  - `403 ACCOUNT_NOT_VERIFIED` / `403 ACCOUNT_SUSPENDED` / `403 ACCOUNT_INACTIVE` / `403 ACCOUNT_ERASURE_PENDING`: Account is unverified, administratively `BLOCKED`, already `INACTIVE`, or already in a pending erasure grace period.
  - `422 SOLE_CLUB_MANAGER_CANNOT_DEACTIVATE`: Caller is currently the sole active `MANAGER` of an `ACTIVE` club and must transfer manager responsibility or deactivate the club first.
  - `500 INTERNAL_SERVER_ERROR`: Unexpected PostgreSQL or Redis failure (including post-commit Redis revocation or `erasureActionToken` persistence failure; no unstored `erasureActionToken` is returned, and if PostgreSQL already committed the erasure schedule, the user can obtain a fresh token via `POST /api/v1/auth/login`).

#### `POST /api/v1/users/me/erasure-request/status` — Retrieve Account Erasure Status

- **Purpose:** Retrieve non-sensitive account-erasure grace-period status (`PENDING`, `CANCELLED`, `COMPLETED`, `erasureRequestedAt`, `erasureScheduledAt`, `erasureCancelledAt`, `erasureCompletedAt`) while normal login is blocked. Never accepts an unauthenticated raw email parameter.
- **Authentication:** Scoped `erasureActionToken` in request body (obtained from `POST /api/v1/users/me/erasure-request` or failed `POST /api/v1/auth/login` with `ACCOUNT_ERASURE_PENDING`)
- **Request Body:** `{ "erasureActionToken": "<short-lived-scoped-token>" }`
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "erasureStatus": "PENDING",
    "erasureRequestedAt": "2026-12-07T18:00:00.000Z",
    "erasureScheduledAt": "2027-01-06T18:00:00.000Z",
    "erasureCancelledAt": null,
    "erasureCompletedAt": null
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Failure Cases:**
  - `400 VALIDATION_ERROR`: Missing request body, empty/non-string/oversized `erasureActionToken` (`> 512` chars), or unexpected extra fields.
  - `401 VERIFICATION_TOKEN_INVALID`: Invalid token format, expired/missing scoped token in Redis, missing user record, or absent erasure history.
  - `500 INTERNAL_SERVER_ERROR`: Unexpected Redis or PostgreSQL failure during token lookup or status retrieval.

#### `POST /api/v1/users/me/erasure-request/cancel` — Cancel Pending Account Erasure

- **Purpose:** Cancel a pending account-erasure request during the 30-day grace period (`now < erasure_scheduled_at` and `erasure_completed_at == null`). Records `erasure_cancelled_at = now`, clears `erasure_scheduled_at = null`, consumes the scoped token, and restores `User.status = ACTIVE` **only** if `email_verified_at != null` and the account is not administratively `BLOCKED` (if `BLOCKED`, `User.status` remains `BLOCKED`).
- **Authentication:** Scoped `erasureActionToken` in request body
- **Request Body:** `{ "erasureActionToken": "<short-lived-scoped-token>" }`
- **Success Response (`200 OK`):** `{ "erasureStatus": "CANCELLED", "erasureCancelledAt": "...", "accountStatus": "ACTIVE" }`.
- **Failure Cases:**
  - `400 VALIDATION_ERROR`: Missing request body, empty/non-string/oversized `erasureActionToken` (`> 512` chars), or unexpected extra fields.
  - `401 VERIFICATION_TOKEN_INVALID`: Invalid token format, invalid/expired/missing scoped token in Redis, concurrent cancellation already in progress, missing user record, or lost pre-commit Redis reservation lease before database update.
  - `409 ERASURE_CANCELLATION_EXPIRED`: Grace period ended (`now >= erasure_scheduled_at`), erasure already completed (`erasure_completed_at != null`), or no pending erasure request remains to cancel (e.g., already cancelled).
  - `500 INTERNAL_SERVER_ERROR`: Unexpected Redis reservation error or pre-commit PostgreSQL transaction failure (PostgreSQL changes are rolled back and the Redis reservation is released when reachable).
  - `503 SERVICE_UNAVAILABLE`: PostgreSQL cancellation has **already committed**, but post-commit Redis `erasureActionToken` consumption failed or lost reservation ownership (`Account erasure was cancelled, but the cancellation action token could not be finalized at this time. Please check erasure status before retrying.`). Do not assume PostgreSQL rolled back; the account may already be `CANCELLED`, so query `POST /api/v1/users/me/erasure-request/status` before retrying.

### 5.5 Google Authentication APIs (OAuth 2.0 / OpenID Connect)

TryTrial supports Google sign-in and registration using the **backend-driven OAuth 2.0 Authorization Code flow with PKCE (`S256`) and OpenID Connect (OIDC)** under **Option A — Automatic Account Linking**. All Google authentication endpoints preserve TryTrial's `User.status` enforcement and JWT/refresh cookie lifecycle.

#### `GET /api/v1/auth/google` — Initiate Google OAuth Authentication

- **Purpose:** Start the Google OAuth 2.0 / OIDC Authorization Code flow with PKCE (`S256`). Generates cryptographically random `state`, `nonce`, PKCE `code_verifier`, and a browser binding token, stores `stateHash`, `nonceHash`, `cookieBindingHash`, `codeVerifier`, and optional validated relative `redirectPath` in Redis (`600s` TTL), sets the `trytrial_oauth_state` (`HttpOnly; SameSite=Lax; Path=/api/v1/auth/google`) cookie, and returns `302 Found` to Google's authorization endpoint (`openid`, `email`, `profile`).
- **Authentication:** Public
- **Query Parameters (Optional):** `redirect` (validated safe relative frontend path such as `/passport`)
- **Success Response (`302 Found`):** Redirects `Location` to `https://accounts.google.com/o/oauth2/v2/auth?...` with `response_type=code`, `client_id`, `redirect_uri`, `scope`, `state`, `nonce`, `code_challenge`, and `code_challenge_method=S256`.

#### `GET /api/v1/auth/google/callback` — Handle Google OAuth Callback

- **Purpose:** Receive Google's authorization `code` and `state` (or `error`) query parameters, atomically consume `state` in Redis, verify the `trytrial_oauth_state` browser cookie binding, exchange `code` + PKCE `code_verifier` via back-channel using `GOOGLE_CLIENT_SECRET`, validate the OIDC `id_token` (JWKS signature, `iss`, `aud === GOOGLE_CLIENT_ID`, `exp`, `nonce` match, non-empty `sub`, and `email_verified === true`), resolve/link/create the TryTrial account under Option A, enforce `User.status` rules, issue TryTrial's 7-day `HttpOnly; SameSite=Lax` refresh cookie (`Path=/api/v1/auth`) + `XSRF-TOKEN` cookie (`Path=/`), clear `trytrial_oauth_state`, and redirect to `${FRONTEND_ORIGIN}/auth/google/callback`.
- **Authentication:** Public OAuth callback (validated via single-use `state`, `trytrial_oauth_state` cookie, PKCE `code_verifier`, and OIDC `nonce`)
- **Query Parameters (supplied by Google):** `code` (string), `state` (string), or `error` (string, e.g., `access_denied`)
- **Account Resolution & Automatic Linking Rules (Option A):**
  - **Existing `(GOOGLE, sub)` link:** Authenticates the linked `User` (if `User.status === ACTIVE`), preserving saved `UserProfile` and `role`.
  - **Existing `ACTIVE` email/password account with matching verified email:** Automatically inserts `ExternalAuthIdentity(GOOGLE, sub)` in a PostgreSQL transaction while preserving the existing `user_id`, `password_hash`, `role`, `status`, and `UserProfile`, then signs in.
  - **Existing `PENDING_VERIFICATION` account with matching verified email:** Atomically promotes the account inside a transaction (`status = ACTIVE`, `email_verified_at = now()`, **clearing untrusted `password_hash = NULL`** to prevent pre-hijacking), links `(GOOGLE, sub)`, and deletes pending OTP keys in Redis.
  - **New Google user:** Creates `User` (`role = USER`, `status = ACTIVE`, `password_hash = NULL`, `email_verified_at = now()`), `UserProfile` (with auto-generated unique `user_name`), and `ExternalAuthIdentity(GOOGLE, sub)` in one PostgreSQL transaction.
- **Success Behaviour (`302 Found` to `${FRONTEND_ORIGIN}/auth/google/callback`):**
  - Sets `HttpOnly` `refreshToken` cookie (`Path=/api/v1/auth`) and `XSRF-TOKEN` cookie (`Path=/`). Never places JWT access tokens, refresh tokens, or emails in redirect URLs or query strings; the React SPA calls `POST /api/v1/auth/refresh` and `GET /api/v1/auth/me` immediately on `/auth/google/callback` to obtain its 15-minute in-memory access token and user profile.
- **Failure Behaviour (`302 Found` to `${FRONTEND_ORIGIN}/login?oauthError=<SAFE_CODE>`):**
  - Clears `trytrial_oauth_state` (and auth cookies for invalid/suspended/inactive states) and passes only safe mapped error codes:
    - `GOOGLE_AUTH_FAILED` (`400` semantic failure / user denied consent / unexpected callback error)
    - `GOOGLE_STATE_INVALID` (`401` missing, expired, mismatched, or reused `state` or cookie binding)
    - `GOOGLE_ID_TOKEN_INVALID` (`401` invalid ID token signature, issuer, audience, expiration, or `nonce`)
    - `GOOGLE_EMAIL_NOT_VERIFIED` (`403` Google ID token `email_verified` is not `true`)
    - `GOOGLE_IDENTITY_ALREADY_LINKED` (`409` conflicting `(GOOGLE, sub)` or existing different `GOOGLE` identity on the user)
    - `ACCOUNT_SUSPENDED` / `ACCOUNT_INACTIVE` / `ACCOUNT_ERASURE_PENDING` (`403` existing TryTrial account is `BLOCKED`, `INACTIVE`, or in 30-day erasure grace period)

#### Google Authentication Endpoints Addendum

| Module | HTTP Method | Endpoint | Purpose | Authentication | Required Role/Permission |
|---|---|---|---|---|---|
| **Auth & Users (Google)** | `GET` | `/api/v1/auth/google` | Redirect to Google OAuth 2.0 / OIDC login (PKCE) | Public | Guest |
| **Auth & Users (Google)** | `GET` | `/api/v1/auth/google/callback` | Validate OAuth `state`/cookie/`code`/OIDC ID token, auto-link or create user (Option A), & issue TryTrial session | OAuth `state` + cookie + PKCE + `nonce` | Verified Google email; `ACTIVE` (or promoted `PENDING_VERIFICATION` / new `USER`) |

#### Automatic Username Generation Behavior (Google Auth)

- **New Google User Registration (`GET /api/v1/auth/google/callback`):** Because Google OIDC claims do not supply a TryTrial username, when creating a new user (`User` + `UserProfile` + `ExternalAuthIdentity`), the backend sets `displayName` from the Google `name` claim and automatically generates a unique `userName` from the verified email prefix (before `@`, e.g., `rahul@example.com` → `rahul`; if taken, sequentially checking `rahul01`, `rahul02`, ... until available). Both values are returned in the existing `data.user.userName` and `data.user.displayName` response fields without changing the endpoint or response schema.
- **Concurrent Registration Handling:** PostgreSQL enforces `UserProfile.user_name` uniqueness; if a concurrent registration triggers a unique-constraint collision during persistence, the callback registration flow retries with the next available suffix so valid requests still succeed cleanly.
- **Returning Google Users:** When an existing linked Google account logs in, TryTrial retains the saved `userName` and `displayName` from `UserProfile` and does not overwrite or regenerate them.
- **Updating Username Later:** Users who registered via Google can change their auto-generated `userName` afterward through the existing `PATCH /api/v1/users/me/profile` endpoint (Section 5.3), which enforces uniqueness and returns `409 USERNAME_TAKEN` on collision.

#### `GET /api/v1/admin/users` — Admin List Registered Users (Basic)

- **Purpose:** Return a paginated, read-only list of registered accounts (`USER` and `ADMIN`) for basic administrative inspection and locating target user IDs for suspension or reactivation, without introducing unnecessary user-management CRUD operations.
- **Authentication:** Required (`Bearer JWT`, `User.role = ADMIN`, `User.status = ACTIVE`)
- **Query Params & Validation Rules (Zod):**
  - `page` (integer >= `1`, default `1`), `limit` (integer `1`–`50`, default `20`).
  - `role` (optional enum: `USER` | `ADMIN`).
  - `status` (optional enum: `PENDING_VERIFICATION` | `ACTIVE` | `INACTIVE` | `BLOCKED`).
  - `q` (optional search string matched against `email`, `userName`, or `displayName`, trimmed, max `100` chars).
  - `sortBy` (optional allowlist: `createdAt` | `status` | `role`, default `createdAt`), `sortOrder` (`asc` | `desc`, default `desc`).
- **Security Rule:** Exposes only non-sensitive account summary fields. Must **never** return `passwordHash`, OTP hashes, refresh tokens, `verificationToken`, or private secrets.
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "email": "player@example.com",
      "role": "USER",
      "status": "ACTIVE",
      "emailVerifiedAt": "2026-12-07T18:05:12.000Z",
      "blockedAt": null,
      "blockedBy": null,
      "createdAt": "2026-12-07T18:00:00.000Z",
      "profile": {
        "userName": "rahul_kerala",
        "displayName": "Rahul Menon"
      }
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "totalItems": 1,
    "totalPages": 1,
    "hasNextPage": false,
    "hasPreviousPage": false
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Failure Cases:**
  - `400 VALIDATION_ERROR`: Invalid `role`, `status`, `sortBy`, `sortOrder`, or out-of-range pagination values.
  - `401 UNAUTHORIZED`: Missing, malformed, expired, or revoked JWT.
  - `403 FORBIDDEN`: Authenticated caller does not have `User.role = ADMIN` (or account is not `ACTIVE`).

#### `POST /api/v1/admin/users/:userId/suspend` — Admin Suspend User Account

- **Purpose:** Administratively suspend an eligible `USER` account (`User.status = BLOCKED`, `blocked_at = now`, `blocked_by = adminId`), delete all Redis refresh sessions for `userId`, and set `auth:revoked_user:<userId>` in Redis for immediate API access denial. Completely separate from `UserBlock`.
- **Authentication:** Required (`Bearer JWT`, `User.role = ADMIN`, `User.status = ACTIVE`)
- **Validation Rules:** `userId` must be a valid UUID v4; optional `reason` string (max `500` chars) for sanitized Pino audit logging only (never persisted in PostgreSQL).
- **Request Body (optional reason for audit log):**
```json
{
  "reason": "Policy violation"
}
```
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "status": "BLOCKED",
    "blockedAt": "2026-12-07T18:30:00.000Z",
    "blockedBy": "admin-uuid"
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Failure Cases:**
  - `400 INVALID_REQUEST` / `VALIDATION_ERROR`: Invalid `userId` UUID, unexpected body field, or invalid `reason` length (`> 500` chars).
  - `401 UNAUTHORIZED`: Missing, invalid, expired, or revoked JWT.
  - `403 FORBIDDEN`: Non-admin caller (`USER`), self-suspension attempt, or target account is an `ADMIN`.
  - `404 RESOURCE_NOT_FOUND`: Target `userId` does not exist.
  - `422 INVALID_ACCOUNT_STATE`: Target account is already `BLOCKED` or has completed permanent erasure.
  - `503 SERVICE_UNAVAILABLE`: Target account was updated to `BLOCKED` in PostgreSQL, but Redis session revocation failed (PostgreSQL enforcement remains fail-closed).

#### `POST /api/v1/admin/users/:userId/reactivate` — Admin Reactivate User Account

- **Purpose:** Reactivate an eligible administratively suspended (`BLOCKED`) or deactivated (`INACTIVE`) `USER` account (`User.status = ACTIVE`, clearing `blocked_at = null` and `blocked_by = null`). Preserves the Redis `auth:revoked_user:<userId>` watermark so pre-suspension access tokens remain invalid while allowing fresh logins (`minIssuedAtMs > revokedBeforeMs`). Does not bypass pending or completed account erasure and does not alter any `UserBlock` records.
- **Authentication:** Required (`Bearer JWT`, `User.role = ADMIN`, `User.status = ACTIVE`)
- **Validation Rules:** `userId` must be a valid UUID v4.
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "status": "ACTIVE"
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Failure Cases:**
  - `400 INVALID_REQUEST`: Invalid `userId` UUID.
  - `401 UNAUTHORIZED`: Missing, invalid, expired, or revoked JWT.
  - `403 FORBIDDEN`: Non-admin caller (`USER`), or target account is an `ADMIN`.
  - `404 RESOURCE_NOT_FOUND`: Target `userId` does not exist.
  - `422 INVALID_ACCOUNT_STATE`: Account is `ACTIVE`, `PENDING_VERIFICATION` (`email_verified_at = null`), has a pending erasure request (`erasureRequestedAt != null && erasureCancelledAt == null`), or has completed permanent erasure (`erasureCompletedAt != null`).

---

## 6. Module 2: Player Profiles and Discovery APIs

### 6.1 Player Profile Management

#### `POST /api/v1/players/profile` — Create Football Player Profile

- **Purpose:** Create the optional `PlayerProfile` (at most one per user) after registration. Does **not** store `current_club_id` on `PlayerProfile` and does not alter `User.role`; `currentClub` is derived dynamically from active `ClubMembership` (`{ clubId, clubName, role, joinedAt } | null`).
- **Authentication:** Required (`ACTIVE` user via Bearer JWT)
- **Request Body:** All fields optional (strict schema; `userId` comes strictly from the authenticated token):
```json
{
  "experienceYears": 4,
  "district": "Ernakulam",
  "isDiscoverable": true,
  "positions": [
    { "positionId": "pos-uuid-1", "isPrimary": true },
    { "positionId": "pos-uuid-2", "isPrimary": false }
  ],
  "skillIds": ["skill-uuid-1", "skill-uuid-2"]
}
```
  - `experienceYears`: nullable non-negative integer (`>= 0`; fractional numbers are rejected with `400 VALIDATION_ERROR`).
  - `district`: nullable `KeralaDistrict` enum (fixed 14 Kerala districts).
  - `isDiscoverable`: boolean (defaults to `true`); controls football-profile visibility only, separate from `UserProfile.showOnlineStatus`.
- **Success Response (`201 Created`):** `{ id, experienceYears, district, isDiscoverable, positions, skills, currentClub, createdAt, updatedAt }` wrapped in standard success envelope (`currentClub` is `{ clubId, clubName, role, joinedAt }` or `null`).
- **Failure Cases:**
  - `400 VALIDATION_ERROR`: Non-integer/negative `experienceYears`, unapproved `district`, duplicate `positionId`/`skillId`, `> 1` `isPrimary = true`, or unexpected fields.
  - `401 UNAUTHORIZED` / `403`: Unauthenticated or non-`ACTIVE` caller.
  - `404 POSITION_NOT_FOUND` / `404 SKILL_NOT_FOUND`: One or more referenced catalog IDs do not exist.
  - `409 PLAYER_PROFILE_ALREADY_EXISTS`: Authenticated user already has a `PlayerProfile`.

#### `GET /api/v1/players/profile/me` — Retrieve Own Player Profile

- **Purpose:** Retrieve authenticated user's `PlayerProfile`, `PlayerPosition`s, `PlayerSkill`s, and `currentClub` (`{ clubId, clubName, role, joinedAt } | null` derived from active `ClubMembership`).
- **Authentication:** Required (`ACTIVE` user via Bearer JWT)
- **Success Response (`200 OK`):** Full own `PlayerProfile` payload (`404 PLAYER_PROFILE_NOT_FOUND` if not created yet).

#### `GET /api/v1/players/:userId/profile` — Retrieve a Player's Public Profile

- **Purpose:** View another user's public football-profile information (`userId`, `userName`, `displayName`, `profileImage`, `bio`, `location`, `experienceYears`, `district`, `positions`, `skills`, `currentClub`, `isDiscoverable`, `createdAt`, `updatedAt`). Never exposes private `User` or `UserProfile` fields (`email`, `passwordHash`, `phoneNo`, `dateOfBirth`, `blockedAt`, `blockedBy`). `currentClub` is derived dynamically from active `ClubMembership` (`null` when unattached).
- **Authentication:** Required (`ACTIVE` user via Bearer JWT)
- **Path Parameters:** `userId` (valid UUID; malformed UUID returns `400 VALIDATION_ERROR`)
- **Authorization, Visibility & `UserBlock` Rules:**
  - Target user must exist, have `User.status = ACTIVE` (`erasureCompletedAt = null`), and either have `PlayerProfile.isDiscoverable = true`, be the requester themselves (`self`), or share an `ACTIVE` `ClubMembership` in the same `ACTIVE` club as the requester.
  - Bidirectional `UserBlock` exclusion: if either `UserBlock(requester -> target)` OR `UserBlock(target -> requester)` exists, the profile is hidden and returns uniform `404 PLAYER_PROFILE_NOT_FOUND` so block status, suspension state, and non-discoverable profiles are never leaked.
  - `PlayerProfile.isDiscoverable = false` hides only the football profile (`GET /api/v1/players/:userId/profile` for non-teammates and `GET /api/v1/players/discover`); it does not change `UserProfile.showOnlineStatus` or general `GET /api/v1/users/:userId/profile`.

#### `PATCH /api/v1/players/profile/me` — Update Player Experience, District, and Profile Details

- **Purpose:** Partially update `experienceYears`, `district`, and/or `isDiscoverable` on the authenticated user's existing `PlayerProfile` (requires at least one field).
- **Authentication:** Required (`ACTIVE` user via Bearer JWT)
- **Request Body:**
```json
{
  "experienceYears": 5,
  "district": "Kozhikode",
  "isDiscoverable": true
}
```
- **Success Response (`200 OK`):** Returns updated `PlayerProfile` (`400 VALIDATION_ERROR`, `404 PLAYER_PROFILE_NOT_FOUND`).

#### `PATCH /api/v1/players/profile/me/visibility` — Enable or Disable Player Discovery Visibility

- **Purpose:** Explicitly toggle `PlayerProfile.is_discoverable` (`true` | `false`). Separate from `UserProfile.showOnlineStatus` and never hides the general public `UserProfile`.
- **Authentication:** Required (`ACTIVE` user via Bearer JWT)
- **Request Body:** `{ "isDiscoverable": false }`
- **Success Response (`200 OK`):** `{ "isDiscoverable": false }` (`400 VALIDATION_ERROR`, `404 PLAYER_PROFILE_NOT_FOUND`).

#### `GET /api/v1/players/positions` — List Available Playing Positions

- **Purpose:** Return `Position` catalog (`id`, `name`, `code`) sorted deterministically from PostgreSQL (remains empty `[]` until catalog seed data is approved).
- **Authentication:** Required (`ACTIVE` user via Bearer JWT)

#### `POST /api/v1/players/profile/me/positions` — Add Playing Position

- **Purpose:** Associate a catalog `Position` with the user's `PlayerProfile` (`PlayerPosition`). Enforces no duplicate `(player_profile_id, position_id)` and at most one `isPrimary = true`; when `isPrimary = true`, transactionally unsets any prior primary position before inserting the new primary position.
- **Authentication:** Required (`ACTIVE` user via Bearer JWT)
- **Request Body:** `{ "positionId": "pos-uuid-1", "isPrimary": true }` (`isPrimary` defaults to `false` when omitted)
- **Success Response (`201 Created`):** Returns updated `PlayerPosition` list.
- **Failure Cases:** `400 VALIDATION_ERROR`, `404 PLAYER_PROFILE_NOT_FOUND`, `404 POSITION_NOT_FOUND`, `409 DUPLICATE_PLAYER_POSITION` (or `409 PRIMARY_POSITION_CONFLICT` on concurrent primary race).

#### `DELETE /api/v1/players/profile/me/positions/:positionId` — Remove Playing Position

- **Purpose:** Remove a `PlayerPosition` association owned by the authenticated user's `PlayerProfile`.
- **Authentication:** Required (`ACTIVE` user via Bearer JWT)
- **Success Response (`200 OK`):** Returns remaining `PlayerPosition` list (`400 VALIDATION_ERROR`, `404 PLAYER_PROFILE_NOT_FOUND`, `404 PLAYER_POSITION_NOT_FOUND`).

#### `GET /api/v1/players/skills` — List Available Football Skills

- **Purpose:** Return `Skill` catalog (`id`, `name`) sorted alphabetically from PostgreSQL (remains empty `[]` until catalog seed data is approved).
- **Authentication:** Required (`ACTIVE` user via Bearer JWT)

#### `POST /api/v1/players/profile/me/skills` — Add Football Skill

- **Purpose:** Associate a catalog `Skill` with the user's `PlayerProfile` (`PlayerSkill`). Enforces no duplicate `(player_profile_id, skill_id)`.
- **Authentication:** Required (`ACTIVE` user via Bearer JWT)
- **Request Body:** `{ "skillId": "skill-uuid-1" }`
- **Success Response (`201 Created`):** Returns updated `PlayerSkill` list (`400 VALIDATION_ERROR`, `404 PLAYER_PROFILE_NOT_FOUND`, `404 SKILL_NOT_FOUND`, `409 DUPLICATE_PLAYER_SKILL`).

#### `DELETE /api/v1/players/profile/me/skills/:skillId` — Remove Football Skill

- **Purpose:** Remove a `PlayerSkill` association owned by the authenticated user's `PlayerProfile`.
- **Authentication:** Required (`ACTIVE` user via Bearer JWT)
- **Success Response (`200 OK`):** Returns remaining `PlayerSkill` list (`400 VALIDATION_ERROR`, `404 PLAYER_PROFILE_NOT_FOUND`, `404 PLAYER_SKILL_NOT_FOUND`).

### 6.2 Player Discovery and Search

#### `GET /api/v1/players/discover` — Search Discoverable Players

- **Purpose:** Search and filter public discoverable football players across Kerala districts.
- **Authentication:** Required (`ACTIVE` user via Bearer JWT)
- **Query Parameters (strict; empty/malformed values return `400 VALIDATION_ERROR`):**
  - `q` (non-empty string, max 100 chars): Case-insensitive partial match on `UserProfile.userName` and `UserProfile.displayName`.
  - `positions` (comma-separated UUIDs or repeated `positions` query params): **ANY** matching semantics (player has at least one selected position).
  - `skills` (comma-separated UUIDs or repeated `skills` query params): **ANY** matching semantics (player has at least one selected skill).
  - `minExperience` / `maxExperience` (non-negative integers, inclusive range; `minExperience > maxExperience` rejected with `400 VALIDATION_ERROR`).
  - `district` (`KeralaDistrict` enum of the 14 Kerala districts).
  - `clubId` (UUID): Filter to players currently holding an `ACTIVE` `ClubMembership` in `clubId` (`ACTIVE` club).
  - `page` (positive integer >= `1`, default `1`), `limit` (positive integer `1..50`, default `20`).
  - Unknown query parameters return `400 VALIDATION_ERROR`.
- **Filter Combination & Enforced Rules:**
  - Different filter categories combine with **AND** semantics; when no filters are supplied, returns all eligible discoverable players ordered deterministically (`updatedAt DESC, id DESC`).
  - Includes only `User.status = ACTIVE` (`erasureCompletedAt = null`) and `PlayerProfile.isDiscoverable = true`.
  - Mutually excludes any user with a `UserBlock` relationship with the requester (either `requester -> target` or `target -> requester`).
  - Never returns `email`, `phoneNo`, `dateOfBirth`, `passwordHash`, or internal suspension/block metadata.
- **Success Response (`200 OK`):** Standard paginated envelope (`data`: `[{ userId, userName, displayName, profileImage, location, experienceYears, district, positions, skills, currentClub }]`, plus `pagination: { page, limit, totalItems, totalPages, hasNextPage, hasPreviousPage }` and `meta`).

---

## 7. Module 3: Club Management APIs

### 7.A Manager Applications

#### `POST /api/v1/manager-applications` — Submit Manager Application

- **Purpose:** Submit a `ManagerApplication` with a staged supporting proof document (`proofDocumentKey` + single-use `proofUploadToken` issued by `POST /api/v1/uploads/presign` with `purpose = MANAGER_PROOF_DOCUMENT`) and proposed club details for `ADMIN` review. The backend validates ownership, consumes the single-use `uploadToken` in Redis, verifies S3 metadata and file signatures, promotes the proof into the **private** AWS S3 bucket (`private/manager-proofs/{userId}/{uuid}.{pdf|jpg|png}`), and persists the application inside an atomic PostgreSQL transaction locking the applicant's `User` row. Never trusts arbitrary client-provided S3 keys.
- **Authentication:** Required (`ACTIVE` user via Bearer JWT; non-erased)
- **Preconditions Enforced:**
  - User does not currently hold an active `MANAGER` `ClubMembership`.
  - User does not have an existing `PENDING` `ManagerApplication` (enforced atomically and via partial unique index `manager_applications_one_pending_per_user_idx`).
  - If user's latest application was `REJECTED`, at least **30 days** have elapsed since `reviewed_at`.
- **Request Body (strict; unknown keys rejected with `400 VALIDATION_ERROR`):**
```json
{
  "reason": "Founder and coach of local 7s/11s academy",
  "proofDocumentKey": "staging/manager-proofs/550e8400-e29b-41d4-a716-446655440000/9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d.pdf",
  "proofUploadToken": "<hmac-signed-single-use-upload-token>",
  "proposedClubName": "Malabar Strikers FC",
  "proposedDescription": "Amateur youth and senior club",
  "proposedLocation": "Calicut Beach Road",
  "proposedDistrict": "Kozhikode",
  "proposedContactEmail": "club@example.com",
  "proposedContactPhone": "+919876543210"
}
```
- **Validation Rules:**
  - `proofDocumentKey` (required, trimmed 1–512 chars) and `proofUploadToken` (required, trimmed 1–2048 chars).
  - `proposedClubName` (required, trimmed 2–150 chars), `proposedLocation` (required, trimmed 2–150 chars), `proposedDistrict` (required `KeralaDistrict` enum of the 14 Kerala districts).
  - `reason`, `proposedDescription` (optional nullable, trimmed 1–2000 chars); `proposedContactEmail` (optional nullable, trimmed lowercased valid email max 255 chars); `proposedContactPhone` (optional nullable, trimmed 1–20 chars matching `/^[0-9+\-\s()]+$/` with at least one digit).
  - `proposedLogoKey` + `proposedLogoUploadToken` and `proposedCoverImageKey` + `proposedCoverImageUploadToken` are optional paired fields (each pair must be provided together if supplied and pass `CLUB_LOGO`/`CLUB_COVER_IMAGE` upload-token verification).
- **Success Response (`201 Created`):** Returns created application with `status = PENDING` and `hasProofDocument: true` (never returns the internal private `proof_document_url` storage key):
```json
{
  "success": true,
  "data": {
    "id": "770e8400-e29b-41d4-a716-446655440001",
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "reason": "Founder and coach of local 7s/11s academy",
    "hasProofDocument": true,
    "proposedClubName": "Malabar Strikers FC",
    "proposedDescription": "Amateur youth and senior club",
    "proposedLocation": "Calicut Beach Road",
    "proposedDistrict": "Kozhikode",
    "proposedContactEmail": "club@example.com",
    "proposedContactPhone": "+919876543210",
    "proposedLogoUrl": null,
    "proposedCoverImageUrl": null,
    "status": "PENDING",
    "reviewedAt": null,
    "rejectionReason": null,
    "eligibleToReapplyAt": null,
    "clubId": null,
    "createdAt": "2026-12-07T18:10:00.000Z",
    "updatedAt": "2026-12-07T18:10:00.000Z"
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Failure Cases:**
  - `400 VALIDATION_ERROR`: Missing/invalid required fields, invalid Kerala district, malformed contact email/phone, unpaired media keys/tokens, or unknown fields.
  - `400 FILE_VALIDATION_FAILED`: Staging proof missing, exceeds 10 MB, corrupt/spoofed PDF or image file.
  - `401 UNAUTHORIZED`: Missing, invalid, expired, or revoked JWT.
  - `403 FORBIDDEN` / `ACCOUNT_*`: Caller is not `ACTIVE` or supplied an expired, already-consumed, wrong-purpose, or cross-user `proofDocumentKey` / `proofUploadToken`.
  - `409 MANAGER_APPLICATION_PENDING`: User already has a `PENDING` application.
  - `409 MANAGER_APPLICATION_COOLDOWN`: Within **30-day** post-rejection cooldown (`error.details.eligibleAt` included).
  - `409 ALREADY_CLUB_MANAGER`: User already holds an active `MANAGER` `ClubMembership`.
  - `503 STORAGE_UNAVAILABLE`: Private object storage service unavailable.

#### `GET /api/v1/manager-applications/me` — Retrieve Own Manager Applications & Status

- **Purpose:** Retrieve the authenticated user's submitted `ManagerApplication` history (ordered newest first: `createdAt DESC, id DESC`), `currentStatus` (`PENDING` | `APPROVED` | `REJECTED` | `null`), `rejectionReason`, linked `clubId`, and 30-day reapplication eligibility timestamp (`eligibleToReapplyAt`, populated when the latest application is `REJECTED`). Never returns internal private `proof_document_url` storage keys.
- **Authentication:** Required (`ACTIVE` user via Bearer JWT)
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "currentStatus": "PENDING",
    "eligibleToReapplyAt": null,
    "applications": [
      {
        "id": "770e8400-e29b-41d4-a716-446655440001",
        "userId": "550e8400-e29b-41d4-a716-446655440000",
        "reason": "Founder and coach of local 7s/11s academy",
        "hasProofDocument": true,
        "proposedClubName": "Malabar Strikers FC",
        "proposedDescription": "Amateur youth and senior club",
        "proposedLocation": "Calicut Beach Road",
        "proposedDistrict": "Kozhikode",
        "proposedContactEmail": "club@example.com",
        "proposedContactPhone": "+919876543210",
        "proposedLogoUrl": null,
        "proposedCoverImageUrl": null,
        "status": "PENDING",
        "reviewedAt": null,
        "rejectionReason": null,
        "eligibleToReapplyAt": null,
        "clubId": null,
        "createdAt": "2026-12-07T18:10:00.000Z",
        "updatedAt": "2026-12-07T18:10:00.000Z"
      }
    ]
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Failure Cases:**
  - `401 UNAUTHORIZED`: Missing, invalid, expired, or revoked JWT.
  - `403 ACCOUNT_*`: Caller account is not `ACTIVE`.

#### `GET /api/v1/manager-applications/:applicationId/proof-url` — Get Presigned Download URL for Proof Document

- **Purpose:** Verify private proof object existence and generate a short-lived (**5 minutes** / `300` seconds) AWS S3 presigned GET URL to inspect the private `proof_document_url`. Never exposes permanent S3 URLs or internal storage keys as public URLs.
- **Authentication:** Required (`Bearer JWT`, `ACTIVE` user)
- **Authorization:** Only the application owner (`application.user_id === currentUser.id`) or an `ADMIN` (`User.role === ADMIN`).
- **Validation Rules:** `applicationId` must be a valid UUID v4.
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "downloadUrl": "https://storage.example.com/private/manager-proofs/...?X-Amz-Expires=300&X-Amz-Signature=...",
    "expiresInSeconds": 300
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Failure Cases:**
  - `400 INVALID_REQUEST`: Malformed `applicationId` UUID.
  - `401 UNAUTHORIZED`: Missing, invalid, expired, or revoked JWT.
  - `403 FORBIDDEN`: Authenticated user is neither the applicant owner nor an `ADMIN`.
  - `404 RESOURCE_NOT_FOUND`: Application does not exist or proof object is no longer available in private storage (e.g., purged after 90-day post-resolution retention).
  - `503 STORAGE_UNAVAILABLE`: Private object storage service unavailable.

#### `GET /api/v1/admin/manager-applications` — Admin Retrieve Manager Applications

- **Purpose:** Retrieve paginated manager applications for administrative review (defaults to `status = PENDING`, ordered oldest-first `createdAt asc, id asc` or configurable).
- **Authentication:** Required (`Bearer JWT`, `User.role = ADMIN`, `User.status = ACTIVE`)
- **Query Params & Validation Rules (strict Zod schema; unknown keys rejected with `400 VALIDATION_ERROR`):**
  - `status` (optional enum: `PENDING` | `APPROVED` | `REJECTED`, default `PENDING`).
  - `q` (optional trimmed non-empty string, max 100 chars): Case-insensitive partial match against `proposedClubName`, `proposedLocation`, `proposedDistrict`, and applicant `email`, `userName`, or `displayName`.
  - `page` (integer >= `1`, default `1`), `limit` (integer `1`–`50`, default `20`).
  - `sortOrder` (optional: `asc` | `desc`, default `asc` ordered by `createdAt, id`).
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": [
    {
      "id": "770e8400-e29b-41d4-a716-446655440001",
      "status": "PENDING",
      "proposedClubName": "Malabar Strikers FC",
      "proposedLocation": "Calicut Beach Road",
      "proposedDistrict": "Kozhikode",
      "createdAt": "2026-12-07T18:10:00.000Z",
      "reviewedAt": null,
      "applicant": {
        "userId": "550e8400-e29b-41d4-a716-446655440000",
        "userName": "rahul_kerala",
        "displayName": "Rahul Menon"
      }
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "totalItems": 1,
    "totalPages": 1,
    "hasNextPage": false,
    "hasPreviousPage": false
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Failure Cases:**
  - `400 VALIDATION_ERROR`: Invalid `status`, `q`, `sortOrder`, unknown query key, or pagination parameters.
  - `401 UNAUTHORIZED`: Missing, invalid, expired, or revoked JWT.
  - `403 FORBIDDEN`: Authenticated user does not have `User.role = ADMIN`.

#### `GET /api/v1/admin/manager-applications/:applicationId` — Admin Retrieve Manager Application Details

- **Purpose:** Retrieve full details for a single `ManagerApplication` during administrative review (applicant summary limited to `userId`, `email`, `userName`, `displayName`, `status`, proposed club metadata, review history, and `hasProofDocument: true` so short-lived download URLs are generated through `GET /api/v1/manager-applications/:applicationId/proof-url`). Never exposes `passwordHash` or internal proof storage keys.
- **Authentication:** Required (`Bearer JWT`, `User.role = ADMIN`, `User.status = ACTIVE`)
- **Validation Rules:** `applicationId` must be a valid UUID v4.
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "id": "770e8400-e29b-41d4-a716-446655440001",
    "status": "PENDING",
    "reason": "Founder and coach of local 7s/11s academy",
    "hasProofDocument": true,
    "proposedClubName": "Malabar Strikers FC",
    "proposedDescription": "Amateur youth and senior club",
    "proposedLocation": "Calicut Beach Road",
    "proposedDistrict": "Kozhikode",
    "proposedContactEmail": "club@example.com",
    "proposedContactPhone": "+919876543210",
    "proposedLogoUrl": null,
    "proposedCoverImageUrl": null,
    "reviewedBy": null,
    "reviewedAt": null,
    "rejectionReason": null,
    "clubId": null,
    "createdAt": "2026-12-07T18:10:00.000Z",
    "updatedAt": "2026-12-07T18:10:00.000Z",
    "applicant": {
      "userId": "550e8400-e29b-41d4-a716-446655440000",
      "email": "player@example.com",
      "userName": "rahul_kerala",
      "displayName": "Rahul Menon",
      "status": "ACTIVE"
    }
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Failure Cases:**
  - `400 INVALID_REQUEST`: Malformed `applicationId` UUID.
  - `401 UNAUTHORIZED`: Missing, invalid, expired, or revoked JWT.
  - `403 FORBIDDEN`: Authenticated user does not have `User.role = ADMIN`.
  - `404 RESOURCE_NOT_FOUND`: Manager application does not exist.

#### `POST /api/v1/admin/manager-applications/:applicationId/approve` — Admin Approve Manager Application

*(Preserves `POST` HTTP method per Section 3.1 for state-transition workflow actions.)*

- **Purpose:** Atomically approve a `PENDING` manager application (`status = APPROVED`, `reviewed_by = adminId`, `reviewed_at = now`). Does not grant a global role and does not create `Club` or `ClubMembership` records immediately; unlocks club creation (`POST /api/v1/clubs` in Phase 3D). Applicants inspect decisions via `GET /api/v1/manager-applications/me` (no separate email notification is dispatched in Version 1).
- **Authentication:** Required (`Bearer JWT`, `User.role = ADMIN`, `User.status = ACTIVE`)
- **Validation Rules:** `applicationId` must be a valid UUID v4; backend executes an atomic conditional update (`WHERE id = applicationId AND status = 'PENDING'`) inside a transaction to prevent duplicate or concurrent reviews.
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "id": "770e8400-e29b-41d4-a716-446655440001",
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "status": "APPROVED",
    "reviewedBy": "admin-uuid",
    "reviewedAt": "2026-12-07T19:00:00.000Z",
    "rejectionReason": null,
    "clubId": null
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Failure Cases:**
  - `400 INVALID_REQUEST`: Malformed `applicationId` UUID.
  - `401 UNAUTHORIZED`: Missing, invalid, expired, or revoked JWT.
  - `403 FORBIDDEN`: Authenticated caller does not have `User.role = ADMIN`.
  - `404 RESOURCE_NOT_FOUND`: Manager application does not exist.
  - `409 INVALID_APPLICATION_STATE`: Application is already `APPROVED` or `REJECTED` (duplicate or concurrent review attempt).

#### `POST /api/v1/admin/manager-applications/:applicationId/reject` — Admin Reject Manager Application

*(Preserves `POST` HTTP method per Section 3.1 for state-transition workflow actions.)*

- **Purpose:** Atomically reject a `PENDING` manager application (`status = REJECTED`, `reviewed_by = adminId`, `reviewed_at = now`, `rejection_reason`), starting the **30-day** reapplication cooldown (`eligibleToReapplyAt = reviewed_at + 30 days`) while preserving the application record. Applicants inspect decisions via `GET /api/v1/manager-applications/me` (no separate email notification is dispatched in Version 1).
- **Authentication:** Required (`Bearer JWT`, `User.role = ADMIN`, `User.status = ACTIVE`)
- **Validation Rules:** `applicationId` must be a valid UUID v4; `rejectionReason` is a required trimmed non-empty string (`1`–`1000` chars; strict body schema); backend executes an atomic conditional update (`WHERE id = applicationId AND status = 'PENDING'`) inside a transaction.
- **Request Body:** `{ "rejectionReason": "Supporting affiliation document is illegible." }`
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "id": "770e8400-e29b-41d4-a716-446655440001",
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "status": "REJECTED",
    "reviewedBy": "admin-uuid",
    "reviewedAt": "2026-12-07T19:05:00.000Z",
    "rejectionReason": "Supporting affiliation document is illegible.",
    "eligibleToReapplyAt": "2027-01-06T19:05:00.000Z"
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Failure Cases:**
  - `400 INVALID_REQUEST` / `VALIDATION_ERROR`: Malformed `applicationId` UUID, missing/blank/oversized `rejectionReason`, or unknown body properties.
  - `401 UNAUTHORIZED`: Missing, invalid, expired, or revoked JWT.
  - `403 FORBIDDEN`: Authenticated caller does not have `User.role = ADMIN`.
  - `404 RESOURCE_NOT_FOUND`: Manager application does not exist.
  - `409 INVALID_APPLICATION_STATE`: Application is already `APPROVED` or `REJECTED` (duplicate or concurrent review attempt).

*(Note: Manager application cancellation is intentionally **not** supported in Version 1; `ManagerApplication.status` supports only `PENDING`, `APPROVED`, and `REJECTED`.)*

### 7.B Clubs

#### `POST /api/v1/clubs` — Create Club After Manager Approval

- **Purpose:** Create an `ACTIVE` `Club` using an `APPROVED` (and unlinked) `ManagerApplication`. Within a single PostgreSQL transaction locking the applicant's `User` row: verifies `ACTIVE` non-erased account state, confirms no active `ClubMembership` for the user, confirms `applicationId` belongs to the caller with `status = APPROVED` and `club_id = null`, enforces composite `(name, district)` uniqueness, promotes optional staged `logoKey`+`logoUploadToken` / `coverImageKey`+`coverImageUploadToken` via AWS S3, creates `Club`, creates the creator's active `ClubMembership` (`role = MANAGER`, `status = ACTIVE`), and atomically links `ManagerApplication.club_id`.
- **Authentication:** Required (`ACTIVE` user with an unlinked `APPROVED` `ManagerApplication`)
- **Request Body (strict; unknown keys rejected with `400 VALIDATION_ERROR`):**
```json
{
  "applicationId": "770e8400-e29b-41d4-a716-446655440001",
  "name": "Malabar Strikers FC",
  "description": "Amateur youth and senior club",
  "location": "Calicut Beach Road",
  "district": "Kozhikode",
  "contactEmail": "club@example.com",
  "contactPhone": "+919876543210",
  "logoKey": "staging/users/550e8400.../club-logos/uuid.png",
  "logoUploadToken": "<hmac-signed-single-use-upload-token>",
  "coverImageKey": "staging/users/550e8400.../club-covers/uuid.jpg",
  "coverImageUploadToken": "<hmac-signed-single-use-upload-token>"
}
```
- **Validation Rules:**
  - `applicationId` (required UUID v4), `name` (required trimmed 2–150 chars), `location` (required trimmed 2–150 chars), `district` (required `KeralaDistrict` enum of the 14 Kerala districts).
  - `description` (optional nullable trimmed 1–2000 chars), `contactEmail` (optional nullable lowercased valid email max 255 chars), `contactPhone` (optional nullable trimmed 1–20 chars matching `/^[0-9+\-\s()]+$/` with at least one digit).
  - `logoKey` + `logoUploadToken` and `coverImageKey` + `coverImageUploadToken` must be paired when supplied (`CLUB_LOGO` / `CLUB_COVER_IMAGE` upload tokens validated for purpose, ownership, expiry, and single use).
- **Success Response (`201 Created`):** Created `Club` detail view (`{ club, membership }`) with active `MANAGER` `ClubMembership`.
- **Failure Cases:**
  - `400 VALIDATION_ERROR` / `FILE_VALIDATION_FAILED`: Invalid fields/district, unpaired media tokens, or invalid/corrupt image payload.
  - `401 UNAUTHORIZED`: Missing, invalid, expired, or revoked JWT.
  - `403 MANAGER_APPROVAL_REQUIRED` / `FORBIDDEN`: No unlinked `APPROVED` `ManagerApplication` owned by caller, or invalid/replayed/cross-user media upload token.
  - `409 USER_ALREADY_IN_CLUB`: User already holds an active `ClubMembership` (either `MANAGER` or `PLAYER`).
  - `409 CLUB_NAME_EXISTS_IN_DISTRICT`: `(name, district)` already exists (including reserved `INACTIVE` clubs).

#### `GET /api/v1/clubs` — Discover / List Clubs

- **Purpose:** Paginated search of `ACTIVE` clubs (`status = ACTIVE`) by `q` (`name` case-insensitive substring) and `district` so players can discover clubs. Excludes `INACTIVE` and `SUSPENDED` clubs.
- **Authentication:** Required (`ACTIVE` user)
- **Query Params (strict Zod):** `q` (1–100 chars), `district` (`KeralaDistrict`), `page` (`>= 1`, default `1`), `limit` (`1..50`, default `20`), `sortBy` (`name` | `createdAt`, default `createdAt`), `sortOrder` (`asc` | `desc`, default `desc`).
- **Success Response (`200 OK`):** Paginated list of public club summaries (`id`, `name`, `description`, `logoUrl`, `coverImageUrl`, `location`, `district`, `status`, `activeMemberCount`, `createdAt`).

#### `GET /api/v1/clubs/:clubId` — Retrieve Club Details / Public Profile

- **Purpose:** Retrieve club profile details (`id`, `name`, `description`, `logoUrl`, `coverImageUrl`, `location`, `district`, `contactEmail`, `contactPhone`, `status`, `activeMemberCount`, `manager`, `createdAt`, `updatedAt`). Public club details remain accessible regardless of `UserBlock` relationships; `manager` is `null` when no active `MANAGER` membership exists (e.g., after deactivation). Never exposes manager-application proof keys or private credentials.
- **Authentication:** Required (`ACTIVE` user)
- **Success Response (`200 OK`):** Club detail object (`400 INVALID_REQUEST` on malformed UUID, `404 RESOURCE_NOT_FOUND` if club does not exist).

#### `PATCH /api/v1/clubs/:clubId` — Update Club Profile

- **Purpose:** Directly update operational club profile fields (`description`, `location`, `contactEmail`, `contactPhone`, `logoKey`+`logoUploadToken` / `null`, `coverImageKey`+`coverImageUploadToken` / `null`) while locking club `status = ACTIVE` and manager authority inside a transaction. Omitted fields preserve existing values. Identity fields (`name`, `district`) are **locked** after creation in MVP. Replaced public media is cleaned up best-effort after commit; failed updates roll back newly uploaded media without touching existing references.
- **Authentication:** Required (`ACTIVE` user holding active `MANAGER` `ClubMembership` in `clubId`)
- **Request Body:** Strict non-empty partial subset of `{ "description", "location", "contactEmail", "contactPhone", "logoKey", "logoUploadToken", "coverImageKey", "coverImageUploadToken" }`.
- **Success Response (`200 OK`):** Updated `Club` detail view.
- **Failure Cases:** `400 VALIDATION_ERROR` (empty body, invalid values, unpaired tokens, or attempting to send locked `name`/`district`), `403 UNAUTHORIZED_CLUB_ACTION` / `FORBIDDEN` (not active `MANAGER` of `clubId` or invalid/wrong-club media token), `404 RESOURCE_NOT_FOUND`, `409 INVALID_CLUB_STATE` (club is `INACTIVE` or `SUSPENDED`).

#### `GET /api/v1/clubs/:clubId/members` — Retrieve Active Club Members

- **Purpose:** List current `ACTIVE` members of `clubId` (`membershipId`, `userId`, `role`: `MANAGER` | `PLAYER`, `joinedAt`, public `UserProfile` summary, optional `PlayerProfile` positions ordered primary-first). Never exposes email, phone number, date of birth, password hash, or manager-application proofs.
- **Authentication:** Required (`ACTIVE` user)
- **Query Params (strict Zod):** `role` (`MANAGER` | `PLAYER`), `page` (`>= 1`, default `1`), `limit` (`1..50`, default `20`).
- **Success Response (`200 OK`):** Paginated active member list (`400 VALIDATION_ERROR` on invalid query params, `404 RESOURCE_NOT_FOUND` if club does not exist).

#### `POST /api/v1/clubs/:clubId/deactivate` — Deactivate Club

- **Purpose:** Transition an `ACTIVE` club's `status` to `INACTIVE` while preserving all historical club, application, and membership records and reserving `(name, district)`. All preconditions and updates execute atomically inside one PostgreSQL transaction locking the `Club` row (no separate preview or password body required).
- **Authentication:** Required (`ACTIVE` user holding the active `MANAGER` `ClubMembership` in `clubId`)
- **Preconditions & Transactional Behaviour:**
  1. Only the current authorized active `MANAGER` of `clubId` can initiate deactivation.
  2. The club must have **zero active `PLAYER` memberships** (`ClubMembership` with `role = PLAYER`, `status = ACTIVE`); otherwise rejected (`422 CLUB_HAS_ACTIVE_PLAYERS`).
  3. Within one PostgreSQL transaction: closes the manager's own active `ClubMembership` (`status = LEFT`, `left_at = now`), cancels all `PENDING` `ClubInvitation`s (`status = CANCELLED`), cancels all `PENDING` `ClubJoinRequest`s (`status = CANCELLED`), cancels any `PENDING` `ClubManagerTransfer` (`status = CANCELLED`), and sets `Club.status = INACTIVE`.
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "clubId": "club-uuid",
    "status": "INACTIVE",
    "managerMembershipStatus": "LEFT",
    "cancelledInvitationsCount": 2,
    "cancelledJoinRequestsCount": 1,
    "cancelledManagerTransfersCount": 0,
    "nameDistrictReserved": true
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Failure Cases:**
  - `400 INVALID_REQUEST`: Malformed `clubId` UUID.
  - `401 UNAUTHORIZED`: Missing, invalid, expired, or revoked JWT.
  - `403 UNAUTHORIZED_CLUB_ACTION`: Caller is not the active `MANAGER` of `clubId`.
  - `404 RESOURCE_NOT_FOUND`: Club does not exist.
  - `422 CLUB_HAS_ACTIVE_PLAYERS`: Club still has one or more active `PLAYER` memberships.
  - `409 INVALID_CLUB_STATE`: Club is already `INACTIVE` or `SUSPENDED`.

### 7.C Club Invitations (Separate from Join Requests)

#### `POST /api/v1/clubs/:clubId/invitations` — Invite User to Club

- **Purpose:** Active club `MANAGER` invites an eligible `ACTIVE` user to join `clubId` as a `PLAYER` (`ClubInvitation`, `status = PENDING`, `expires_at = now + 7 days`).
- **Authentication:** Required (active `MANAGER` of `clubId`)
- **Preconditions:** Target user (resolved from unique `username`) is `ACTIVE`, has no active `ClubMembership`, no existing `PENDING` invitation or `PENDING` join request for `(clubId, invitedUserId)` (max 1), and no directional `UserBlock` between manager and target user.
- **Request Body:** `{ "username": "player_username" }` (trimmed and lowercased; validated against TryTrial username rules)
- **Success Response (`201 Created`):** Created `ClubInvitation` (`status = PENDING`, `expiresAt`).
- **Failure Cases:** `400 VALIDATION_ERROR` (including self-invitation), `403 UNAUTHORIZED_CLUB_ACTION` / `USER_BLOCK_RESTRICTED`, `404 RESOURCE_NOT_FOUND` / `USER_NOT_FOUND`, `409 INVALID_CLUB_STATE` / `USER_ALREADY_IN_CLUB` / `DUPLICATE_PENDING_INVITATION` / `DUPLICATE_PENDING_JOIN_REQUEST`.

#### `GET /api/v1/club-invitations/received` — Retrieve Received Invitations

- **Purpose:** Retrieve `ClubInvitation`s addressed to the authenticated user (lazily expiring stale `PENDING` invitations).
- **Authentication:** Required (`ACTIVE` user)
- **Query Params:** `status` (`PENDING` | `ACCEPTED` | `DECLINED` | `CANCELLED` | `EXPIRED`), `page`, `limit`.
- **Success Response (`200 OK`):** Paginated list of received invitations with club summary.

#### `GET /api/v1/clubs/:clubId/invitations` — Retrieve Sent Club Invitations

- **Purpose:** Active `MANAGER` retrieves invitations sent by `clubId` (lazily expiring stale `PENDING` invitations).
- **Authentication:** Required (active `MANAGER` of `clubId`)
- **Query Params:** `status`, `page`, `limit`.
- **Success Response (`200 OK`):** Paginated list of sent invitations.
- **Failure Cases:** `403 UNAUTHORIZED_CLUB_ACTION`, `404 RESOURCE_NOT_FOUND`.

#### `POST /api/v1/club-invitations/:invitationId/accept` — Accept Club Invitation

- **Purpose:** Invited user accepts a `PENDING`, unexpired (`expires_at > now`) `ClubInvitation`. Inside one PostgreSQL transaction: verifies ownership, `PENDING` non-expiry, no active `ClubMembership`, `ACTIVE` club with active `MANAGER`, no `UserBlock` -> sets invitation `ACCEPTED` (`responded_at = now`), creates active `PLAYER` `ClubMembership`, and cancels all other `PENDING` invitations and join requests for that user across all clubs.
- **Authentication:** Required (`ACTIVE` user matching `invited_user_id`)
- **Success Response (`200 OK`):** `{ "invitation": { ... }, "membership": { ... } }`.
- **Failure Cases:** `403 FORBIDDEN` / `USER_BLOCK_RESTRICTED`, `404 RESOURCE_NOT_FOUND`, `409 INVALID_CLUB_STATE` / `INVITATION_NOT_PENDING` / `INVITATION_EXPIRED` / `USER_ALREADY_IN_CLUB`.

#### `POST /api/v1/club-invitations/:invitationId/decline` — Decline Club Invitation

- **Purpose:** Invited user declines a `PENDING`, unexpired `ClubInvitation` (`status = DECLINED`, `responded_at = now`). Creates no membership.
- **Authentication:** Required (`ACTIVE` user matching `invited_user_id`)
- **Success Response (`200 OK`):** Updated `ClubInvitation` (`status = DECLINED`).
- **Failure Cases:** `403 FORBIDDEN`, `404 RESOURCE_NOT_FOUND`, `409 INVITATION_NOT_PENDING` / `INVITATION_EXPIRED`.

#### `POST /api/v1/club-invitations/:invitationId/cancel` — Cancel Pending Club Invitation

- **Purpose:** Club's active `MANAGER` cancels a `PENDING`, unexpired invitation (`status = CANCELLED`).
- **Authentication:** Required (active `MANAGER` of the invitation's club)
- **Success Response (`200 OK`):** Updated `ClubInvitation` (`status = CANCELLED`).
- **Failure Cases:** `403 UNAUTHORIZED_CLUB_ACTION`, `404 RESOURCE_NOT_FOUND`, `409 INVALID_CLUB_STATE` / `INVITATION_NOT_PENDING` / `INVITATION_EXPIRED`.

### 7.D Club Join Requests (Separate from Invitations)

#### `POST /api/v1/clubs/:clubId/join-requests` — Submit Club Join Request

- **Purpose:** Eligible `ACTIVE` user without any active `ClubMembership` submits a `ClubJoinRequest` (`status = PENDING`).
- **Authentication:** Required (`ACTIVE` user)
- **Preconditions:**
  - User has no active `ClubMembership`.
  - Target `Club` is `ACTIVE`.
  - No existing `PENDING` `ClubJoinRequest` or `PENDING` `ClubInvitation` for `(clubId, userId)`.
  - User's latest `ClubMembership` in `clubId` is **not** `REMOVED` (removed players can only return via manager `ClubInvitation`; `LEFT` players may apply).
  - No active **7-day** rejection cooldown (`eligible_to_request_at > now`).
  - No directional `UserBlock` between user and `clubId`'s active `MANAGER`.
- **Success Response (`201 Created`):** Created `ClubJoinRequest` (`status = PENDING`).
- **Failure Cases:** `403 REMOVED_PLAYER_MUST_BE_INVITED` / `USER_BLOCK_RESTRICTED`, `404 RESOURCE_NOT_FOUND`, `409 INVALID_CLUB_STATE` / `USER_ALREADY_IN_CLUB` / `DUPLICATE_PENDING_INVITATION` / `DUPLICATE_PENDING_JOIN_REQUEST` / `JOIN_REQUEST_COOLDOWN`.

#### `GET /api/v1/club-join-requests/me` — Retrieve Own Join Requests

- **Purpose:** Retrieve user's own `ClubJoinRequest` history and statuses (`PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`, `eligibleToRequestAt`).
- **Authentication:** Required (`ACTIVE` user)
- **Query Params:** `status`, `page`, `limit`.

#### `POST /api/v1/club-join-requests/:requestId/cancel` — Cancel Own Pending Join Request

- **Purpose:** Requesting user cancels their own `PENDING` `ClubJoinRequest` (`status = CANCELLED`) with **no** cooldown penalty.
- **Authentication:** Required (`ACTIVE` user owning the request)
- **Success Response (`200 OK`):** Updated `ClubJoinRequest` (`status = CANCELLED`).
- **Failure Cases:** `403 FORBIDDEN`, `404 RESOURCE_NOT_FOUND`, `409 INVALID_REQUEST_STATE`.

#### `GET /api/v1/clubs/:clubId/join-requests` — Manager Retrieves Club Join Requests

- **Purpose:** Active `MANAGER` retrieves `ClubJoinRequest`s for `clubId` (default `status = PENDING`).
- **Authentication:** Required (active `MANAGER` of `clubId`)
- **Query Params:** `status`, `page`, `limit`.
- **Failure Cases:** `403 UNAUTHORIZED_CLUB_ACTION`, `404 RESOURCE_NOT_FOUND`.

#### `POST /api/v1/clubs/:clubId/join-requests/:requestId/approve` — Manager Approves Join Request

- **Purpose:** Within one PostgreSQL transaction: verify active `MANAGER` of `clubId`, verify `PENDING`, recheck requesting user still has no active `ClubMembership`, mark `APPROVED` (`reviewed_by`, `reviewed_at`), create active `PLAYER` `ClubMembership`, and cancel all other `PENDING` invitations and join requests for that user across all clubs.
- **Authentication:** Required (active `MANAGER` of `clubId`)
- **Success Response (`200 OK`):** `{ "joinRequest": { ... }, "membership": { ... } }`.
- **Failure Cases:** `403 UNAUTHORIZED_CLUB_ACTION` / `USER_BLOCK_RESTRICTED`, `404 RESOURCE_NOT_FOUND` / `USER_NOT_FOUND`, `409 INVALID_CLUB_STATE` / `USER_ALREADY_IN_CLUB` / `INVALID_REQUEST_STATE`.

#### `POST /api/v1/clubs/:clubId/join-requests/:requestId/reject` — Manager Rejects Join Request

- **Purpose:** Active `MANAGER` rejects a `PENDING` `ClubJoinRequest` (`status = REJECTED`, `reviewed_by`, `reviewed_at`, `eligible_to_request_at = reviewed_at + 7 days`).
- **Authentication:** Required (active `MANAGER` of `clubId`)
- **Success Response (`200 OK`):** Updated `ClubJoinRequest` (`status = REJECTED`, `eligibleToRequestAt`).
- **Failure Cases:** `403 UNAUTHORIZED_CLUB_ACTION`, `404 RESOURCE_NOT_FOUND`, `409 INVALID_CLUB_STATE` / `INVALID_REQUEST_STATE`.

### 7.E Membership Management

#### `GET /api/v1/club-memberships/me` — Retrieve Current Active Membership & Status

- **Purpose:** Retrieve the authenticated user's single active `ClubMembership` (or `null` if unattached).
- **Authentication:** Required (`ACTIVE` user)

#### `GET /api/v1/club-memberships/me/history` — Retrieve Own Membership History

- **Purpose:** Retrieve all current and historical `ClubMembership` records (`ACTIVE`, `LEFT`, `REMOVED`) for the authenticated user.
- **Authentication:** Required (`ACTIVE` user)
- **Query Params:** `page`, `limit`.

#### `GET /api/v1/clubs/:clubId/members/history` — Retrieve Club Membership History

- **Purpose:** Active `MANAGER` views historical and active `ClubMembership` records for `clubId` (including `leftAt`, `removedBy`, `removalReason`).
- **Authentication:** Required (active `MANAGER` of `clubId`)
- **Query Params:** `status` (`ACTIVE` | `LEFT` | `REMOVED`), `page`, `limit`.
- **Failure Cases:** `403 UNAUTHORIZED_CLUB_ACTION`, `404 RESOURCE_NOT_FOUND`.

#### `POST /api/v1/clubs/:clubId/leave` — Leave Club

- **Purpose:** Active `PLAYER` member voluntarily leaves `clubId`. Inside a PostgreSQL transaction: updates existing `ClubMembership` row to `status = LEFT` and `left_at = now` (preserving history), cancels any `PENDING` `ClubManagerTransfer` naming the departing player as `newManagerId`, and revokes club-only access immediately. Rejoining later creates a new `ClubMembership` row.
- **Authentication:** Required (`ACTIVE` user with active `PLAYER` membership in `clubId`)
- **Success Response (`200 OK`):** Updated `ClubMembership` (`status = LEFT`, `leftAt`).
- **Failure Cases:** `404 RESOURCE_NOT_FOUND` / `ACTIVE_MEMBERSHIP_NOT_FOUND`, `409 INVALID_CLUB_STATE`, `422 MANAGER_CANNOT_LEAVE_CLUB` (must transfer manager or deactivate club first).

#### `POST /api/v1/clubs/:clubId/members/:userId/remove` — Manager Removes Club Member

- **Purpose:** Active `MANAGER` removes an active `PLAYER` member from `clubId`. Inside a PostgreSQL transaction: updates existing `ClubMembership` row to `status = REMOVED`, `left_at = now`, `removed_by = managerId`, `removal_reason` (preserving history), cancels any `PENDING` `ClubManagerTransfer` naming the removed player as `newManagerId`, and revokes club-only access immediately. Removed player can return only via `ClubInvitation`.
- **Authentication:** Required (active `MANAGER` of `clubId`)
- **Request Body:** `{ "removalReason": "Inactive for 3 months" }` (optional)
- **Success Response (`200 OK`):** Updated `ClubMembership` (`status = REMOVED`, `leftAt`, `removedBy`).
- **Failure Cases:** `403 UNAUTHORIZED_CLUB_ACTION`, `404 RESOURCE_NOT_FOUND` / `ACTIVE_PLAYER_MEMBERSHIP_NOT_FOUND`, `409 INVALID_CLUB_STATE`, `422 CANNOT_REMOVE_SELF_AS_MANAGER`.

### 7.F Club Manager Transfer

Per the approved MVP design, manager transfer uses dual consent (current manager initiates → proposed active `PLAYER` in the same club accepts within 7 days → automatic transactional completion; no admin review bottleneck).

#### `POST /api/v1/clubs/:clubId/manager-transfers` — Request Manager Transfer

- **Purpose:** Current active `MANAGER` initiates a `ClubManagerTransfer` (`status = PENDING`, `requested_at = now`, `expires_at = now + 7 days`) naming an existing active `PLAYER` in `clubId`. Enforces max 1 `PENDING` transfer per club and rejects if either participant has blocked the other via `UserBlock`.
- **Authentication:** Required (active `MANAGER` of `clubId`)
- **Request Body:** `{ "newManagerId": "player-user-uuid" }`
- **Success Response (`201 Created`):** Created `ClubManagerTransfer` (`status = PENDING`, `expiresAt`).
- **Failure Cases:** `403 UNAUTHORIZED_CLUB_ACTION` / `USER_BLOCK_RESTRICTED`, `404 RESOURCE_NOT_FOUND`, `409 INVALID_CLUB_STATE` / `PENDING_TRANSFER_EXISTS`, `422 INVALID_TRANSFER_TARGET`.

#### `GET /api/v1/clubs/:clubId/manager-transfers/current` — Retrieve Transfer Request & Status

- **Purpose:** Retrieve the current `PENDING` (or latest) `ClubManagerTransfer` and status (`PENDING`, `ACCEPTED`, `REJECTED`, `CANCELLED`, `EXPIRED`) for `clubId` (lazily expiring stale `PENDING` transfers). Former managers who are no longer the active `MANAGER` cannot access this endpoint.
- **Authentication:** Required (active `MANAGER` of `clubId` or the proposed `newManagerId`)
- **Success Response (`200 OK`):** Transfer details object.
- **Failure Cases:** `403 UNAUTHORIZED_CLUB_ACTION` / `FORBIDDEN`, `404 RESOURCE_NOT_FOUND`.

#### `POST /api/v1/clubs/:clubId/manager-transfers/:transferId/accept` — Accept Manager Transfer

- **Purpose:** Proposed `new_manager_id` accepts a `PENDING`, unexpired (`expires_at > now`) transfer. Inside one PostgreSQL transaction: verifies `current_manager_id` is still active `MANAGER`, `new_manager_id` is still active `PLAYER` in `clubId` (and manages no other club), and neither participant has blocked the other via `UserBlock`; updates previous manager's `ClubMembership.role` to `PLAYER`, updates new manager's `ClubMembership.role` to `MANAGER`, and sets transfer `status = ACCEPTED`, `responded_at = now`, `completed_at = now`.
- **Authentication:** Required (`ACTIVE` user matching `new_manager_id`)
- **Success Response (`200 OK`):** `{ "transfer": { ... }, "newManagerMembership": { ... }, "previousManagerMembership": { ... } }`.
- **Failure Cases:** `403 FORBIDDEN` / `USER_BLOCK_RESTRICTED`, `404 RESOURCE_NOT_FOUND`, `409 INVALID_CLUB_STATE` / `TRANSFER_EXPIRED` / `INVALID_TRANSFER_STATE`, `422 INVALID_TRANSFER_TARGET`.

#### `POST /api/v1/clubs/:clubId/manager-transfers/:transferId/reject` — Reject Manager Transfer

- **Purpose:** Proposed `new_manager_id` declines the transfer (`status = REJECTED`, `responded_at = now`). Memberships remain unchanged.
- **Authentication:** Required (`ACTIVE` user matching `new_manager_id`)
- **Success Response (`200 OK`):** Updated `ClubManagerTransfer` (`status = REJECTED`).
- **Failure Cases:** `403 FORBIDDEN`, `404 RESOURCE_NOT_FOUND`, `409 TRANSFER_EXPIRED` / `INVALID_TRANSFER_STATE`.

#### `POST /api/v1/clubs/:clubId/manager-transfers/:transferId/cancel` — Cancel Manager Transfer

- **Purpose:** Current `MANAGER` cancels a `PENDING` transfer before acceptance (`status = CANCELLED`). Memberships remain unchanged.
- **Authentication:** Required (active `MANAGER` of `clubId`)
- **Success Response (`200 OK`):** Updated `ClubManagerTransfer` (`status = CANCELLED`).
- **Failure Cases:** `403 UNAUTHORIZED_CLUB_ACTION`, `404 RESOURCE_NOT_FOUND`, `409 TRANSFER_EXPIRED` / `INVALID_TRANSFER_STATE`.

---

## 8. User Blocking APIs

User-to-user blocking (`UserBlock`) is directional and completely separate from administrative account suspension (`User.status = BLOCKED`). Blocking never alters the blocked user's `User.status`.

#### `POST /api/v1/users/blocks` — Block a User

- **Purpose:** Create a directional `UserBlock` (`blocker_user_id = currentUser.id`, `blocked_user_id`, `blocked_at = now`). Does not create a reciprocal block (`B -> A`) and never modifies either user's `User.status` or role.
- **Authentication:** Required (`ACTIVE` user via Bearer JWT)
- **Request Body:** `{ "blockedUserId": "<target-user-uuid>" }` (strict schema; `blockerUserId` is derived solely from the authenticated token and extra body properties are rejected)
- **Target Eligibility:** Target user must exist and be `ACTIVE` (with erasure not completed). Nonexistent, `PENDING_VERIFICATION`, `INACTIVE`, and administratively `BLOCKED` targets all return uniform `404 USER_NOT_FOUND` so administrative suspension and account state are never leaked.
- **Success Response (`201 Created`):** Standard success envelope containing `{ "id": "<block-uuid>", "blockedUserId": "<target-user-uuid>", "blockedAt": "2026-12-29T10:00:00.000Z" }`.
- **Failure Cases:**
  - `400 VALIDATION_ERROR`: Missing/malformed `blockedUserId` UUID or unexpected body fields (e.g., client-supplied `blockerUserId`).
  - `400 CANNOT_BLOCK_SELF`: Authenticated user attempted to block themselves (`blockerUserId === blockedUserId`).
  - `401 UNAUTHORIZED`: Missing, invalid, expired, or revoked access token.
  - `403 ACCOUNT_NOT_VERIFIED` / `403 ACCOUNT_SUSPENDED` / `403 ACCOUNT_INACTIVE` / `403 ACCOUNT_ERASURE_PENDING`: Caller's own account is not `ACTIVE`.
  - `404 USER_NOT_FOUND`: Target user does not exist or is not an eligible `ACTIVE` account.
  - `409 USER_ALREADY_BLOCKED`: Duplicate directional `(blockerUserId, blockedUserId)` block already exists (including concurrent duplicate submissions).
- **Enforced Backend Effects (Completed / Planned Across Module 2+):** Directional `UserBlock` never modifies `User.status`; downstream discovery/profile/club/chat endpoints enforce visibility and interaction restrictions while preserving existing `ClubMembership`s and public club info.

#### `DELETE /api/v1/users/blocks/:blockedUserId` — Unblock a User

- **Purpose:** Remove only the directional `UserBlock` created by `currentUser.id` for `blockedUserId`. Never removes an independent reverse block (`B -> A`), never allows deleting another user's block, and never reactivates or alters `User.status = BLOCKED`.
- **Authentication:** Required (`ACTIVE` user via Bearer JWT)
- **Path Parameters:** `blockedUserId` (valid UUID)
- **Success Response (`200 OK`):** Standard success envelope containing `{ "unblockedUserId": "<target-user-uuid>", "unblocked": true }`.
- **Failure Cases:**
  - `400 VALIDATION_ERROR`: Malformed `blockedUserId` UUID path parameter.
  - `401 UNAUTHORIZED` / `403`: Missing/invalid JWT or non-`ACTIVE` caller.
  - `404 BLOCK_RELATIONSHIP_NOT_FOUND`: No directional `UserBlock` exists from `currentUser.id` to `blockedUserId`.

#### `GET /api/v1/users/blocks` — Retrieve Blocked Users

- **Purpose:** Retrieve paginated list of users currently blocked by `currentUser.id`, ordered newest first (`blockedAt DESC`, `id DESC`), returning **only** the minimal identifying fields needed to recognize and unblock them (`blockId`, `blockedUserId`, `userName`, `displayName`, `profileImageUrl`, `blockedAt`). Never exposes another user's block list, and never exposes `email`, `phoneNo`, `dateOfBirth`, `passwordHash`, `bio`, `location`, `User.status`, suspension metadata, `PlayerProfile`, or club details. Does not restore general profile access.
- **Authentication:** Required (`ACTIVE` user via Bearer JWT)
- **Query Params:** `page` (positive integer >= 1, default `1`), `limit` (positive integer 1–50, default `20`); unknown query keys or non-integer values return `400 VALIDATION_ERROR`.
- **Success Response (`200 OK`):** Standard paginated envelope (`data` items of `{ "blockId", "blockedUserId", "userName", "displayName", "profileImageUrl", "blockedAt" }` where profile fields are `null` if the target has no `UserProfile` row, plus `pagination`: `{ "page", "limit", "totalItems", "totalPages", "hasNextPage", "hasPreviousPage" }`).

---

## 9. File Upload APIs

TryTrial uses an application-level AWS S3 storage abstraction (`IFileStorageService` port implemented by `S3FileStorageService`) backed by **AWS S3** in both **development** and **production** environments using separate environment-specific buckets.

#### `POST /api/v1/uploads/presign` — Request Presigned Upload Policy

- **Purpose:** Issue a short-lived AWS S3 presigned **POST** upload policy (`multipart/form-data`) targeting a private **staging** key (`staging/users/{userId}/{uuid}.{ext}` in `STORAGE_PRIVATE_BUCKET`) alongside an HMAC-signed single-use (`jti`) `uploadToken`. Presigned POST enforces `content-length-range`, exact `Content-Type`, and signed metadata (`x-amz-meta-owner-id`, `x-amz-meta-purpose`) at the S3 edge, while browsers never receive write access to final `public/users/...` keys.
- **Authentication:** Required (`ACTIVE` user)
- **Upload Purposes, Buckets, and Validation Rules:**

| `purpose` | Authorization | Staging / Final Destination | Allowed MIME Types | Max Size |
|---|---|---|---|---|
| `USER_PROFILE_IMAGE` | Authenticated `ACTIVE` user | Private staging -> Public WebP (`public/users/...`) | `image/jpeg`, `image/png`, `image/webp` | 5 MB |
| `CLUB_LOGO` | Approved manager creating club, or active `MANAGER` of `clubId` | Public (UUID key) | `image/jpeg`, `image/png`, `image/webp` | 5 MB |
| `CLUB_COVER_IMAGE` | Approved manager creating club, or active `MANAGER` of `clubId` | Public (UUID key) | `image/jpeg`, `image/png`, `image/webp` | 5 MB |
| `MANAGER_PROOF_DOCUMENT` | Authenticated `ACTIVE` user eligible to apply | **Private bucket** | `application/pdf`, `image/jpeg`, `image/png` | 10 MB |

- **Request Body (`USER_PROFILE_IMAGE` example):**
```json
{
  "purpose": "USER_PROFILE_IMAGE",
  "contentType": "image/webp",
  "fileSize": 1048576
}
```
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "uploadMethod": "POST",
    "uploadUrl": "https://trytrial-dev-private.s3.us-east-1.amazonaws.com",
    "fields": {
      "key": "staging/users/550e8400-e29b-41d4-a716-446655440000/9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d.webp",
      "Content-Type": "image/webp",
      "x-amz-meta-owner-id": "550e8400-e29b-41d4-a716-446655440000",
      "x-amz-meta-purpose": "USER_PROFILE_IMAGE",
      "Policy": "<base64-policy>",
      "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
      "X-Amz-Credential": "...",
      "X-Amz-Date": "...",
      "X-Amz-Signature": "..."
    },
    "objectKey": "staging/users/550e8400-e29b-41d4-a716-446655440000/9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d.webp",
    "uploadToken": "<hmac-signed-single-use-upload-intent-token>",
    "expiresInSeconds": 300
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```
- **Frontend Upload Flow:** Construct a `FormData` payload appending every key/value in `fields` before appending the `file` field, execute `POST` directly to `uploadUrl` (never send backend auth headers or cookies to S3), then submit `{ objectKey, uploadToken }` to `PATCH /api/v1/users/me/profile/image`.
- **Failure Cases:** `400 VALIDATION_ERROR`, `400 FILE_VALIDATION_FAILED` (unsupported MIME type or invalid `fileSize` > 5 MB), `403 FORBIDDEN` (unauthorized upload purpose/resource), `503 STORAGE_UNAVAILABLE` (storage provider unavailable).
- **Post-Upload Verification, Promotion, Replacement & Deletion:**
  - When the client submits `{ objectKey, uploadToken }` to `PATCH /api/v1/users/me/profile/image`, the backend verifies the signed `uploadToken`, atomically consumes its `jti` claim in Redis (preventing concurrent or repeat reuse), verifies staging key ownership, `HeadObject` existence, S3 metadata (`owner-id`, `purpose`), file size (`<= token maxFileSizeBytes`), **magic bytes**, static image integrity/dimensions (`max 4096x4096`, pixel-limit decompression bomb protection, no multi-page animations), strips EXIF/embedded metadata while re-encoding to WebP, and promotes the sanitized image server-side to an immutable final key (`public/users/{userId}/{newUuid}.webp`).
  - Replacing `profile_image`, `logo_url`, or `cover_image_url` commits the new key to PostgreSQL first (under row-level serialization) and best-effort deletes the staging object and prior managed object afterward. If PostgreSQL persistence fails, best-effort cleanup removes both the newly promoted public object and the staging object.
  - Private `proof_document_url` objects cannot be overwritten or deleted while `PENDING` or `APPROVED`, are accessible only via `GET /api/v1/manager-applications/:applicationId/proof-url` (applicant or `ADMIN`), and are purged from AWS S3 **90 days** after application resolution (absent active dispute/legal hold).

---

## 10. API Error Reference

| HTTP | Error Code | Description |
|---|---|---|
| `400` | `INVALID_REQUEST` | Malformed JSON, missing headers, or invalid UUID parameter |
| `400` | `VALIDATION_ERROR` | DTO/Zod schema validation failed (`details[]` lists offending fields) |
| `400` | `OTP_INVALID_OR_EXPIRED` | Submitted OTP is wrong or expired (>10m TTL in Redis) |
| `400` | `FILE_VALIDATION_FAILED` | Unsupported MIME/magic bytes or file size exceeds 5 MB / 10 MB limit |
| `400` | `CANNOT_BLOCK_SELF` | User attempted to block their own account |
| `401` | `UNAUTHORIZED` | Missing, malformed, or expired JWT access token |
| `400` | `CANNOT_BLOCK_SELF` | Caller attempted to block their own user ID (`UserBlock`) |
| `401` | `INVALID_CREDENTIALS` | Email or password incorrect on login |
| `401` | `REFRESH_TOKEN_INVALID` | Refresh cookie missing, expired, or not found in Redis |
| `401` | `REFRESH_TOKEN_REUSE_DETECTED` | Previously rotated refresh token reused; token family revoked |
| `401` | `VERIFICATION_TOKEN_INVALID` | Verification-status or scoped erasure-action token is invalid, expired, or already consumed |
| `403` | `FORBIDDEN` | Insufficient platform role (`ADMIN` required) or resource ownership violation |
| `403` | `CSRF_TOKEN_INVALID` | Missing or mismatched `X-CSRF-Token` on cookie auth endpoint |
| `403` | `ACCOUNT_NOT_VERIFIED` | User status is `PENDING_VERIFICATION` |
| `403` | `ACCOUNT_SUSPENDED` | User status is `BLOCKED` (administrative suspension) |
| `403` | `ACCOUNT_INACTIVE` | User status is `INACTIVE` (deactivated or erasure completed) |
| `403` | `ACCOUNT_ERASURE_PENDING` | Normal login blocked during the 30-day account erasure grace period |
| `403` | `MANAGER_APPROVAL_REQUIRED` | Club creation attempted without an unlinked `APPROVED` `ManagerApplication` |
| `403` | `UNAUTHORIZED_CLUB_ACTION` | User is not the active `MANAGER` of the target club |
| `403` | `USER_BLOCK_RESTRICTED` | Action disallowed due to directional `UserBlock` relationship |
| `403` | `REMOVED_PLAYER_MUST_BE_INVITED` | Player previously `REMOVED` from club attempted self-service `ClubJoinRequest` |
| `404` | `RESOURCE_NOT_FOUND` | Requested profile, club, application, invitation, join request, or transfer not found |
| `404` | `USER_NOT_FOUND` | Target user does not exist or is not an eligible `ACTIVE` account |
| `404` | `BLOCK_RELATIONSHIP_NOT_FOUND` | Directional `UserBlock` owned by caller was not found |
| `404` | `ACTIVE_MEMBERSHIP_NOT_FOUND` | Caller does not hold an `ACTIVE` `ClubMembership` in the target club |
| `404` | `ACTIVE_PLAYER_MEMBERSHIP_NOT_FOUND` | Target user does not hold an `ACTIVE` `PLAYER` `ClubMembership` in the target club |
| `409` | `DUPLICATE_RESOURCE` | Generic uniqueness conflict (e.g., `USERNAME_TAKEN`, `DUPLICATE_PLAYER_POSITION`) |
| `409` | `ACCOUNT_ALREADY_VERIFIED` | Account email address is already verified (`ACTIVE`) |
| `409` | `EMAIL_ALREADY_REGISTERED` | Email already exists in `User` |
| `409` | `ALREADY_CLUB_MANAGER` | Applicant already holds an active `MANAGER` `ClubMembership` |
| `409` | `MANAGER_APPLICATION_COOLDOWN` | Applicant rejected within the last **30 days** |
| `409` | `MANAGER_APPLICATION_PENDING` | Applicant already has a `PENDING` `ManagerApplication` |
| `409` | `INVALID_APPLICATION_STATE` | `ManagerApplication` is already `APPROVED` or `REJECTED` (not `PENDING`) |
| `409` | `INVALID_CLUB_STATE` | `Club` is already `INACTIVE` or `SUSPENDED` and does not permit the action |
| `409` | `CLUB_NAME_EXISTS_IN_DISTRICT` | `Club(name, district)` already exists (including reserved `INACTIVE` clubs) |
| `409` | `USER_ALREADY_IN_CLUB` | User already holds an active `ClubMembership` |
| `409` | `CLUB_ALREADY_HAS_MANAGER` | Club already has an active `MANAGER` membership |
| `409` | `DUPLICATE_PENDING_INVITATION` | `PENDING` `ClubInvitation` already exists for `(club_id, invited_user_id)` |
| `409` | `INVITATION_NOT_PENDING` | `ClubInvitation` is not in `PENDING` state |
| `409` | `INVITATION_EXPIRED` | `ClubInvitation` has passed `expires_at` (lazily persisted as `EXPIRED`) |
| `409` | `DUPLICATE_PENDING_JOIN_REQUEST` | `PENDING` `ClubJoinRequest` already exists for `(club_id, user_id)` |
| `409` | `INVALID_REQUEST_STATE` | `ClubJoinRequest` is not in `PENDING` state |
| `409` | `JOIN_REQUEST_COOLDOWN` | Within **7-day** `eligible_to_request_at` cooldown after rejection |
| `409` | `PENDING_TRANSFER_EXISTS` | Club already has a `PENDING` `ClubManagerTransfer` |
| `409` | `TRANSFER_EXPIRED` | `ClubManagerTransfer` has passed `expires_at` (lazily persisted as `EXPIRED`) |
| `409` | `INVALID_TRANSFER_STATE` | `ClubManagerTransfer` is not in `PENDING` state |
| `409` | `ERASURE_CANCELLATION_EXPIRED` | Erasure grace period elapsed or erasure already completed |
| `409` | `USER_ALREADY_BLOCKED` | Duplicate `UserBlock` pair |
| `422` | `INVALID_MEMBERSHIP_STATE` | Operation invalid for current membership state (e.g., manager leaving without transfer, removing self) |
| `422` | `INVALID_ACCOUNT_STATE` | Account state does not allow the operation (e.g., reactivating `PENDING_VERIFICATION` or erasure-completed account) |
| `422` | `CLUB_HAS_ACTIVE_PLAYERS` | Club deactivation rejected because active `PLAYER` memberships still exist |
| `422` | `INVALID_TRANSFER_TARGET` | Proposed new manager is not an active `PLAYER` in the same club |
| `422` | `MANAGER_CANNOT_LEAVE_CLUB` | Active club `MANAGER` cannot leave without first transferring leadership or deactivating the club |
| `422` | `CANNOT_REMOVE_SELF_AS_MANAGER` | Active club `MANAGER` cannot remove themselves via member removal |
| `422` | `SOLE_CLUB_MANAGER_CANNOT_DEACTIVATE` | Account cannot be deactivated or erased while holding sole active `MANAGER` membership of an `ACTIVE` club |
| `429` | `OTP_ATTEMPT_LIMIT_EXCEEDED` | 5 failed OTP verification attempts reached; OTP invalidated |
| `429` | `OTP_RESEND_COOLDOWN` | Resend requested within 60-second cooldown or >5 resends/hour |
| `429` | `RATE_LIMIT_EXCEEDED` | Endpoint rate limit exceeded |
| `500` | `INTERNAL_SERVER_ERROR` | Unexpected server failure |
| `503` | `SERVICE_UNAVAILABLE` | Temporary downstream email or Redis outage (`otpSent: false`) |

---

## 11. Consolidated Week 1 Endpoint Summary

| Module | HTTP Method | Endpoint | Purpose | Authentication | Required Role/Permission |
|---|---|---|---|---|---|
| **Auth & Users** | `POST` | `/api/v1/auth/register` | Register account & send Redis OTP | Public | Guest |
| **Auth & Users** | `POST` | `/api/v1/auth/verify-email` | Verify 6-digit email OTP & activate user | Public | Account `PENDING_VERIFICATION` |
| **Auth & Users** | `POST` | `/api/v1/auth/resend-otp` | Resend email OTP (60s cooldown, 5/hr) | Public | Account `PENDING_VERIFICATION` |
| **Auth & Users** | `POST` | `/api/v1/auth/verification-status` | Check verification status via single-use token | Single-use `verificationToken` (body) | Account `PENDING_VERIFICATION` |
| **Auth & Users** | `POST` | `/api/v1/auth/login` | Login with Argon2id & issue JWT + cookie | Public | Verified `ACTIVE` user |
| **Auth & Users** | `POST` | `/api/v1/auth/refresh` | Rotate refresh token & issue access token | Refresh Cookie + CSRF | `ACTIVE` user |
| **Auth & Users** | `POST` | `/api/v1/auth/logout` | Revoke refresh family & clear cookies | Refresh Cookie + CSRF | Authenticated user |
| **Auth & Users** | `GET` | `/api/v1/auth/me` | Retrieve current user, profile & active club | Bearer JWT | `ACTIVE` user |
| **Auth & Users** | `GET` | `/api/v1/users/me/profile` | Retrieve own `UserProfile` | Bearer JWT | `ACTIVE` user (self) |
| **Auth & Users** | `GET` | `/api/v1/users/:userId/profile` | Retrieve another user's public `UserProfile` | Bearer JWT | `ACTIVE` user (`UserBlock` checked) |
| **Auth & Users** | `PATCH` | `/api/v1/users/me/profile` | Update own `UserProfile` | Bearer JWT | `ACTIVE` user (self) |
| **Auth & Users** | `PATCH` | `/api/v1/users/me/profile/image` | Update own profile image key | Bearer JWT | `ACTIVE` user (self) |
| **Auth & Users** | `POST` | `/api/v1/users/me/deactivate` | Soft-deactivate own account (`INACTIVE`) | Bearer JWT | `ACTIVE` user (non-sole-manager) |
| **Auth & Users** | `POST` | `/api/v1/users/me/erasure-request` | Request account erasure (30-day grace) | Bearer JWT | `ACTIVE` user (non-sole-manager) |
| **Auth & Users** | `POST` | `/api/v1/users/me/erasure-request/status` | Retrieve erasure grace-period status | Scoped `erasureActionToken` (body) | Pending erasure owner |
| **Auth & Users** | `POST` | `/api/v1/users/me/erasure-request/cancel` | Cancel pending erasure during 30d grace | Scoped `erasureActionToken` (body) | Pending erasure owner |
| **Auth & Users (Admin)** | `GET` | `/api/v1/admin/users` | Admin list registered users (role/status filters) | Bearer JWT | `User.role = ADMIN` |
| **Auth & Users** | `POST` | `/api/v1/admin/users/:userId/suspend` | Administratively suspend user (`BLOCKED`) | Bearer JWT | `User.role = ADMIN` |
| **Auth & Users** | `POST` | `/api/v1/admin/users/:userId/reactivate` | Reactivate suspended/inactive user | Bearer JWT | `User.role = ADMIN` |
| **User Blocking** | `POST` | `/api/v1/users/blocks` | Directionally block another user | Bearer JWT | `ACTIVE` user |
| **User Blocking** | `DELETE` | `/api/v1/users/blocks/:blockedUserId` | Remove directional `UserBlock` | Bearer JWT | `ACTIVE` user (blocker) |
| **User Blocking** | `GET` | `/api/v1/users/blocks` | List users blocked by current user | Bearer JWT | `ACTIVE` user |
| **File Uploads** | `POST` | `/api/v1/uploads/presign` | Generate AWS S3 presigned upload policy | Bearer JWT | `ACTIVE` user / Club `MANAGER` |
| **Players** | `POST` | `/api/v1/players/profile` | Create optional `PlayerProfile` | Bearer JWT | `ACTIVE` user (no prior profile) |
| **Players** | `GET` | `/api/v1/players/profile/me` | Retrieve own `PlayerProfile` | Bearer JWT | `ACTIVE` user (self) |
| **Players** | `GET` | `/api/v1/players/:userId/profile` | Retrieve another user's public `PlayerProfile` | Bearer JWT | `ACTIVE` user (`isDiscoverable = true`, `UserBlock` checked) |
| **Players** | `PATCH` | `/api/v1/players/profile/me` | Update own player experience/district | Bearer JWT | `ACTIVE` user (self) |
| **Players** | `PATCH` | `/api/v1/players/profile/me/visibility` | Toggle `is_discoverable` visibility | Bearer JWT | `ACTIVE` user (self) |
| **Players** | `GET` | `/api/v1/players/positions` | List available playing positions | Bearer JWT | `ACTIVE` user |
| **Players** | `POST` | `/api/v1/players/profile/me/positions` | Add playing position | Bearer JWT | `ACTIVE` user (self) |
| **Players** | `DELETE` | `/api/v1/players/profile/me/positions/:positionId` | Remove playing position | Bearer JWT | `ACTIVE` user (self) |
| **Players** | `GET` | `/api/v1/players/skills` | List available football skills | Bearer JWT | `ACTIVE` user |
| **Players** | `POST` | `/api/v1/players/profile/me/skills` | Add football skill | Bearer JWT | `ACTIVE` user (self) |
| **Players** | `DELETE` | `/api/v1/players/profile/me/skills/:skillId` | Remove football skill | Bearer JWT | `ACTIVE` user (self) |
| **Players** | `GET` | `/api/v1/players/discover` | Search & filter discoverable players | Bearer JWT | `ACTIVE` user (`UserBlock` excluded) |
| **Clubs (Apps)** | `POST` | `/api/v1/manager-applications` | Submit manager application (30d cooldown) | Bearer JWT | `ACTIVE` user |
| **Clubs (Apps)** | `GET` | `/api/v1/manager-applications/me` | Retrieve own manager applications/status | Bearer JWT | `ACTIVE` user (self) |
| **Clubs (Apps)** | `GET` | `/api/v1/manager-applications/:applicationId/proof-url` | Get short-lived presigned proof URL | Bearer JWT | Applicant owner or `ADMIN` |
| **Clubs (Apps)** | `GET` | `/api/v1/admin/manager-applications` | Admin list pending/filtered applications | Bearer JWT | `User.role = ADMIN` |
| **Clubs (Apps)** | `GET` | `/api/v1/admin/manager-applications/:applicationId` | Admin retrieve single application details | Bearer JWT | `User.role = ADMIN` |
| **Clubs (Apps)** | `POST` | `/api/v1/admin/manager-applications/:applicationId/approve` | Admin approve manager application | Bearer JWT | `User.role = ADMIN` |
| **Clubs (Apps)** | `POST` | `/api/v1/admin/manager-applications/:applicationId/reject` | Admin reject application (starts 30d cooldown) | Bearer JWT | `User.role = ADMIN` |
| **Clubs** | `POST` | `/api/v1/clubs` | Create club after manager approval | Bearer JWT | Approved applicant (no active club) |
| **Clubs** | `GET` | `/api/v1/clubs` | Search/list active clubs | Bearer JWT | `ACTIVE` user |
| **Clubs** | `GET` | `/api/v1/clubs/:clubId` | Retrieve club details & public profile | Bearer JWT | `ACTIVE` user |
| **Clubs** | `PATCH` | `/api/v1/clubs/:clubId` | Update operational club profile fields | Bearer JWT | Active `MANAGER` of `clubId` |
| **Clubs** | `GET` | `/api/v1/clubs/:clubId/members` | Retrieve active club members | Bearer JWT | `ACTIVE` user |
| **Clubs** | `POST` | `/api/v1/clubs/:clubId/deactivate` | Deactivate club (`INACTIVE`, reserve name) | Bearer JWT | Active `MANAGER` of `clubId` (0 active players) |
| **Clubs (Invites)** | `POST` | `/api/v1/clubs/:clubId/invitations` | Send club invitation (7d expiry, max 1) | Bearer JWT | Active `MANAGER` of `clubId` |
| **Clubs (Invites)** | `GET` | `/api/v1/club-invitations/received` | Retrieve received club invitations | Bearer JWT | `ACTIVE` user (self) |
| **Clubs (Invites)** | `GET` | `/api/v1/clubs/:clubId/invitations` | Retrieve sent club invitations | Bearer JWT | Active `MANAGER` of `clubId` |
| **Clubs (Invites)** | `POST` | `/api/v1/club-invitations/:invitationId/accept` | Accept invitation & create `PLAYER` membership | Bearer JWT | Invited `ACTIVE` user |
| **Clubs (Invites)** | `POST` | `/api/v1/club-invitations/:invitationId/decline` | Decline pending invitation | Bearer JWT | Invited `ACTIVE` user |
| **Clubs (Invites)** | `POST` | `/api/v1/club-invitations/:invitationId/cancel` | Cancel pending invitation | Bearer JWT | Active `MANAGER` of club |
| **Clubs (Join Req)** | `POST` | `/api/v1/clubs/:clubId/join-requests` | Submit club join request | Bearer JWT | `ACTIVE` user (no active club) |
| **Clubs (Join Req)** | `GET` | `/api/v1/club-join-requests/me` | Retrieve own join requests & cooldown | Bearer JWT | `ACTIVE` user (self) |
| **Clubs (Join Req)** | `POST` | `/api/v1/club-join-requests/:requestId/cancel` | Cancel own pending join request (no cooldown) | Bearer JWT | Requesting `ACTIVE` user |
| **Clubs (Join Req)** | `GET` | `/api/v1/clubs/:clubId/join-requests` | List join requests for club | Bearer JWT | Active `MANAGER` of `clubId` |
| **Clubs (Join Req)** | `POST` | `/api/v1/clubs/:clubId/join-requests/:requestId/approve` | Approve join request & create `PLAYER` membership | Bearer JWT | Active `MANAGER` of `clubId` |
| **Clubs (Join Req)** | `POST` | `/api/v1/clubs/:clubId/join-requests/:requestId/reject` | Reject join request (starts 7d cooldown) | Bearer JWT | Active `MANAGER` of `clubId` |
| **Clubs (Members)** | `GET` | `/api/v1/club-memberships/me` | Retrieve current active club membership | Bearer JWT | `ACTIVE` user (self) |
| **Clubs (Members)** | `GET` | `/api/v1/club-memberships/me/history` | Retrieve own full membership history | Bearer JWT | `ACTIVE` user (self) |
| **Clubs (Members)** | `GET` | `/api/v1/clubs/:clubId/members/history` | Retrieve club membership history | Bearer JWT | Active `MANAGER` of `clubId` |
| **Clubs (Members)** | `POST` | `/api/v1/clubs/:clubId/leave` | Leave club (`LEFT`, history preserved) | Bearer JWT | Active `PLAYER` in `clubId` |
| **Clubs (Members)** | `POST` | `/api/v1/clubs/:clubId/members/:userId/remove` | Remove player (`REMOVED`, history preserved) | Bearer JWT | Active `MANAGER` of `clubId` |
| **Clubs (Transfer)** | `POST` | `/api/v1/clubs/:clubId/manager-transfers` | Request transfer to active `PLAYER` (7d) | Bearer JWT | Active `MANAGER` of `clubId` |
| **Clubs (Transfer)** | `GET` | `/api/v1/clubs/:clubId/manager-transfers/current` | Retrieve transfer request & status | Bearer JWT | Current `MANAGER` or proposed `PLAYER` |
| **Clubs (Transfer)** | `POST` | `/api/v1/clubs/:clubId/manager-transfers/:transferId/accept` | Accept transfer & swap roles atomically | Bearer JWT | Proposed `new_manager_id` |
| **Clubs (Transfer)** | `POST` | `/api/v1/clubs/:clubId/manager-transfers/:transferId/reject` | Reject pending transfer | Bearer JWT | Proposed `new_manager_id` |
| **Clubs (Transfer)** | `POST` | `/api/v1/clubs/:clubId/manager-transfers/:transferId/cancel` | Cancel pending transfer | Bearer JWT | Active `MANAGER` of `clubId` |

---

## 12. Swagger / OpenAPI Structure

*(Target specification — OpenAPI / `@nestjs/swagger` integration is documented as a planned Presentation-layer requirement and is not yet implemented in backend controller code.)*

Week 1 API contracts will be documented in OpenAPI 3.x (via `@nestjs/swagger` in the Presentation layer only, keeping Domain/Application layers free of Swagger decorators):

- **API Tags by Module:**
  - `Authentication & Users`
  - `Admin` (`/api/v1/admin/users*`, `/api/v1/admin/manager-applications*`)
  - `User Blocking`
  - `File Uploads`
  - `Player Profiles & Discovery`
  - `Manager Applications`
  - `Clubs & Memberships`
  - `Club Invitations`
  - `Club Join Requests`
  - `Club Manager Transfers`
- **DTO & Response Schemas:** Dedicated Presentation-layer request DTO classes (`RegisterDto`, `VerifyEmailDto`, `CreatePlayerProfileDto`, `CreateClubDto`, `AdminListUsersQueryDto`, `SuspendUserDto`, `AdminListManagerApplicationsQueryDto`, `RejectManagerApplicationDto`, etc.) and reusable generic response wrappers (`ApiSuccessResponse<T>`, `PaginatedResponse<T>`, `ApiErrorResponse`).
- **Authentication Security Schemes:**
  - `bearerAuth`: HTTP Bearer JWT (`15m` access token) attached to all protected routes (including `ADMIN`-protected routes).
  - `cookieAuth` + `csrfHeader`: `HttpOnly` refresh cookie + `X-CSRF-Token` header documented explicitly on `/auth/refresh` and `/auth/logout`.
- **Pagination & Error Schemas:** Reusable `PaginationMetaDto`, `ValidationErrorResponseDto`, and domain-specific `@ApiResponse` status mappings (`400`, `401`, `403`, `404`, `409`, `422`, `429`) per endpoint.

---

## 13. Remaining Pre-Production / Policy Checks

All six Week 1 API requirement and documentation conflicts have been resolved and incorporated across the specification. Only the following pre-production operational confirmations remain:

- **Retention defaults legal/business sign-off:** Verify the proposed operational defaults (**90-day** post-resolution proof file purge, **30-day** account-erasure grace period, and **30-day** Loki log retention in staging/production) against applicable legal and business requirements prior to production launch.
- **Account erasure edge case:** Confirm whether user-initiated erasure cancellation via `POST /api/v1/users/me/erasure-request/cancel` also requires password re-entry in addition to the short-lived `erasureActionToken` when accessed from a fresh browser session.
- **Week 1 Manager Application Review Decisions (Implemented):** `rejectionReason` is mandatory (1–1000 trimmed chars) on `POST /api/v1/admin/manager-applications/:applicationId/reject`, and applicants check approval/rejection status via `GET /api/v1/manager-applications/me` without separate active email dispatch in Version 1.

---

## 14. Final Consistency Validation

- Verified all endpoints against Week 1 use cases (`UC-AUTH-01`–`07`, `UC-PLAYER-01`–`05`, `UC-CLUB-01`–`13`, `UC-BLOCK-01`–`02`, `UC-ADMIN-01`).
- Verified all DTO fields, enums, and constraints against `database-design.md` (including Redis-only OTP, verification-status tokens, scoped erasure tokens, refresh sessions, and `User` erasure timestamps).
- Verified `ManagerApplication` cancellation is excluded from Version 1 (`PENDING | APPROVED | REJECTED` only).
- Verified `ClubInvitation` and `ClubJoinRequest` remain completely separate endpoints and workflows.
- Verified club deactivation authorization (`MANAGER`-only, zero active `PLAYER`s, transactional closure & cancellation of pending invites/requests/transfers, `(name, district)` reservation).
- Verified membership history preservation, single active membership per user, single active manager per club, dual-consent manager transfer rules, and `UserBlock` restrictions.
- Verified non-discoverable player profile (`is_discoverable = false`) direct access rules (`self` and active same-club members only, `404` otherwise, private fields excluded).
- Verified `UserBlock` and `User.status = BLOCKED` suspension remain separate.
- Verified **no** Week 2–4 modules, removed features, or code/schema edits were introduced.

---

**Document Status:** Approved
