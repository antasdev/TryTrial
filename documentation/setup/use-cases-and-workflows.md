# TryTrial – Use Cases and Workflows

**Document Version:** 1.1  
**Project Name:** TryTrial  
**Development Phase:** Week 1 – Authentication, Player Profiles & Club Management  
**Related Documents:** `project-requirements.md`, `documentation/database/database-design.md`

---

## 1. Introduction

This document describes the use cases and workflows for the first development phase of TryTrial.

It explains how users interact with the system and how the system processes different operations.

The document covers four functional areas for Week 1:

1. Authentication and User Management
2. Player Profiles and Discovery
3. Club Management
4. User Blocking and Administrative Account Suspension

## 2. Actors

The following actors interact with the Week 1 modules.

| Actor | Description |
|---|---|
| Guest | A visitor who has not logged in or registered. |
| User | A registered user with the default `USER` platform role. |
| Player | A user who maintains an optional `PlayerProfile` and/or holds an active `PLAYER` `ClubMembership`. |
| Club Manager | A user who holds an active `MANAGER` `ClubMembership` in a club (authorization is membership-based, not a global `User.role`). |
| Admin | A platform-level administrator (`User.role = ADMIN`) responsible for reviewing manager applications and managing administrative account suspensions. |

## 3. Authentication and User Management Workflows

### 3.1 User Registration and OTP Delivery

**Use Case ID:** UC-AUTH-01

**Actor:** Guest

**Description:** A new visitor creates a TryTrial account using an email address and password, and the system generates and delivers an email verification OTP via Redis and the email service.

**Preconditions:**
- The visitor does not already have an account with the submitted email address.

**Main Flow:**

1. The guest opens the registration page and enters their email address, password and required registration details (creating a `PlayerProfile` is optional and not required at registration).
2. The frontend validates the submitted input.
3. The backend validates the registration data and checks whether the email address is already registered.
4. The system hashes the password using Argon2id.
5. Within a PostgreSQL transaction, the system creates the `User` with `status = PENDING_VERIFICATION`, `email_verified_at = NULL`, and `role = USER` (along with the initial `UserProfile` record), then commits the transaction.
6. Outside the PostgreSQL transaction, the system generates a **6-digit** numeric OTP, computes its keyed HMAC-SHA256 hash (`otp_hash`), and stores it in Redis with a **10-minute** TTL, `attempts = 0` (max **5 attempts**), **60-second** resend cooldown, and unconsumed state, along with a hashed, short-lived, single-use `verificationToken` (`auth:verify_status:<tokenHash>`) for status checks without exposing email enumeration.
7. The system sends the plain OTP to the user's registered email address through the email service and returns the registration summary with the short-lived `verificationToken` in the response body (never in URLs or query strings).
8. If the user checks verification status, the client sends `POST /api/v1/auth/verification-status` with `{ verificationToken }` in the request body; the backend validates the token hash in Redis, consumes/invalidates it on single use, and returns a uniform generic error for invalid, expired, or reused tokens.

**Alternative or Failure Flow:**

- Email address already registered: Registration is rejected with an appropriate error message.
- Invalid email format or weak password: Validation errors are returned and no account is created.
- Invalid, expired, or reused `verificationToken`: Reject without revealing whether any email address is registered.
- External email delivery fails: The PostgreSQL `User` record remains in `PENDING_VERIFICATION` status, no plaintext OTP is logged, and the 60-second resend cooldown is cleared/bypassed so the user can retry immediately via `UC-AUTH-03`.

**Postconditions:**
- A `User` account is persisted in PostgreSQL with `PENDING_VERIFICATION` status and `USER` role.
- A hashed OTP and hashed single-use `verificationToken` are stored in Redis (no OTP row is created in PostgreSQL).

### 3.2 Email OTP Verification

**Use Case ID:** UC-AUTH-02

**Actor:** User

**Description:** The user verifies their email address using the OTP received by email, subject to Redis expiry, attempt limits and single-use rules.

**Preconditions:**
- The user has completed registration.
- The `User` account status is `PENDING_VERIFICATION`.
- An unconsumed OTP entry exists in Redis for the user.

**Main Flow:**

1. The user opens the email verification page and enters the OTP.
2. The frontend submits the email/verification identifier and OTP to the backend.
3. The backend executes an atomic Redis verification check confirming that the OTP record exists, has not expired (10-minute TTL), has not already been consumed, and has fewer than **5** failed attempts.
4. The backend compares the computed HMAC-SHA256 hash of the submitted OTP against `otp_hash` using constant-time comparison.
5. On match, the OTP is atomically marked `consumed = true` in Redis (preventing concurrent verification requests from reusing it), and within a PostgreSQL transaction the system sets `email_verified_at = now` and updates `User.status` to `ACTIVE`.
6. After the PostgreSQL transaction commits, the Redis verification key is removed/expired.
7. The system displays a verification success message.

**Alternative or Failure Flow:**

- Incorrect OTP (attempts < 5): The system atomically increments the Redis `attempts` counter and rejects the verification request.
- Attempt limit reached (5 failed attempts): The system invalidates the current OTP in Redis and prompts the user to request a new OTP (`UC-AUTH-03`).
- Expired or missing OTP: The system rejects verification and instructs the user to request a new OTP.
- Already verified account: The system informs the user that the account is already verified and does not modify state.
- Concurrent verify request / attempted OTP reuse: Rejected atomically by Redis because the OTP is already consumed.

**Postconditions:**
- The user's `email_verified_at` timestamp is recorded and `User.status` becomes `ACTIVE`.
- The OTP is consumed/invalidated in Redis and cannot be reused.

### 3.3 Resend Email Verification OTP

**Use Case ID:** UC-AUTH-03

**Actor:** User

**Description:** An unverified user requests a new email verification OTP when the previous OTP expired, failed delivery or exhausted attempts, subject to a resend cooldown.

**Preconditions:**
- The `User` account exists and has `status = PENDING_VERIFICATION`.

**Main Flow:**

1. The user selects the option to resend the verification OTP.
2. The backend verifies that the account exists and is still in `PENDING_VERIFICATION` status.
3. The backend checks the **60-second** resend cooldown and the hourly resend limit (**5 resends per hour**) in Redis.
4. Outside any PostgreSQL transaction, the system generates a fresh 6-digit OTP, stores its HMAC-SHA256 hash (`otp_hash`) with a refreshed 10-minute TTL and `attempts = 0` in Redis, updates the 60-second cooldown, and increments the hourly resend counter.
5. The system sends the new OTP via the email service.
6. The system confirms that a new verification OTP has been dispatched.

**Alternative or Failure Flow:**

- 60-second resend cooldown active or 5/hour resend quota exceeded: The system rejects the request (`429 OTP_RESEND_COOLDOWN`) and informs the user when they may request another OTP.
- Unregistered email address: Returns a generic success confirmation indistinguishable from a valid resend without creating Redis records or dispatching an email (anti-enumeration).
- Account already verified (`ACTIVE`), `INACTIVE`, or administratively suspended (`BLOCKED`): The system rejects the resend request (`409 ACCOUNT_ALREADY_VERIFIED` or `403 ACCOUNT_INACTIVE` / `403 ACCOUNT_SUSPENDED`).
- Email delivery failure: The system atomically rolls back the resend cooldown and hourly quota reservation for that issuance and returns `503 SERVICE_UNAVAILABLE` safely without leaking internal service details. *(In local `NODE_ENV=development` only, the generated OTP is also printed to the local development terminal prior to SMTP dispatch.)*

**Postconditions:**
- A new hashed OTP with refreshed 10-minute TTL and reset attempt counter is stored in Redis, and a new 60-second resend cooldown window is active.

### 3.4 User Login and Authentication

**Use Case ID:** UC-AUTH-04

**Actor:** User (or Admin using the shared login flow)

**Description:** A verified, active user (including a pre-seeded `ADMIN`) logs in to TryTrial and receives a short-lived JWT access token and a rotating `HttpOnly` refresh token cookie.

**Preconditions:**
- The user has a registered `User` account (or an `ADMIN` account provisioned through the secure idempotent seed process; public registration never creates `ADMIN` accounts).
- The account has `status = ACTIVE` and `email_verified_at` populated.

**Main Flow:**

1. The user opens the login page and enters their email address and password.
2. The frontend validates the submitted input.
3. The backend retrieves the `User` record by email address.
4. The backend verifies the submitted password against `password_hash` using Argon2id.
5. The backend checks `User.status = ACTIVE` and `email_verified_at != NULL`.
6. The system generates a **15-minute** JWT access token (with `sub` and `role`, e.g., `USER` or `ADMIN`) and a **7-day** refresh token, stores the hashed refresh token in Redis (`auth:refresh:<userId>:<familyId>`), and sets the refresh token in an `HttpOnly; Secure; SameSite=Lax` cookie along with CSRF protection.
7. The system returns the access token and user summary in the response; the frontend keeps the access token in memory (Zustand) and routes the user according to `user.role` (normal application routes for `USER`, or protected `/admin` routes for `ADMIN`).
8. Subsequent protected requests include `Authorization: Bearer <accessToken>`, which backend guards validate (including checking the Redis immediate-revocation flag `auth:revoked_user:<userId>`).

**Alternative or Failure Flow:**

- Incorrect email or password: Reject login with a generic authentication error.
- Unverified account (`PENDING_VERIFICATION`): Prevent normal login and direct the user to email OTP verification (`UC-AUTH-02` / `UC-AUTH-03`).
- Inactive (`INACTIVE`) or administratively suspended (`BLOCKED`) account: Reject login and inform the user that the account cannot access the platform.
- Invalid, expired, or revoked JWT on a protected request: Reject the request with `401 Unauthorized` (triggering token refresh via `UC-AUTH-06` if expired, or immediate logout if suspended/deactivated).

**Postconditions:**
- The user holds an in-memory 15-minute access token and an `HttpOnly` 7-day refresh token cookie backed by Redis.

### 3.5 View and Update User Profile

**Use Case ID:** UC-AUTH-05

**Actor:** Authenticated User

**Description:** A user views and updates their general `UserProfile` information (separate from authentication credentials and optional football `PlayerProfile`).

**Preconditions:**
- The user is authenticated with an `ACTIVE` account.

**Main Flow:**

1. The user opens their personal profile.
2. The system retrieves the `UserProfile` record associated with the user.
3. The user selects edit and modifies permitted fields (`user_name`, `display_name`, `phone_no`, `date_of_birth`, `profile_image`, `bio`, `location`, `show_online_status`).
4. The frontend validates the submitted input.
5. The backend validates the update, checks `user_name` uniqueness if changed, and updates the `UserProfile` record.
6. The system returns the updated profile information.

**Alternative or Failure Flow:**

- Duplicate `user_name`: Reject the update and prompt the user to choose another username.
- Invalid profile information: Reject the update and return validation errors.
- Unauthorized update attempt on another user's profile: Reject the request.

**Postconditions:**
- The user's `UserProfile` is updated successfully.

### 3.6 Refresh Access Token and Logout

**Use Case ID:** UC-AUTH-06

**Actor:** Authenticated User

**Description:** The frontend silently rotates an expired 15-minute access token using the `HttpOnly` refresh cookie, or the user explicitly logs out to revoke the session.

**Preconditions:**
- The user holds a valid `HttpOnly` `refreshToken` cookie, readable `XSRF-TOKEN` cookie, `X-CSRF-Token` header, and trusted `Origin`/`Referer` header.

**Main Flow – Refresh:**

1. The frontend sends `POST /api/v1/auth/refresh` with credentials and the `X-CSRF-Token` header.
2. The backend validates `Origin`/`Referer` against `FRONTEND_ORIGIN` and performs timing-safe double-submit CSRF comparison (`X-CSRF-Token` vs `XSRF-TOKEN` cookie).
3. The backend reads `refreshToken` from the `HttpOnly` cookie and verifies its JWT signature, expiration, `type === "refresh"`, `sub`, `fid`, and `jti`.
4. The backend queries PostgreSQL authoritatively to confirm `User.status = ACTIVE` and reads the current `role`.
5. The backend issues a new 15-minute access JWT, rotated 7-day refresh JWT, and new CSRF token, and executes an atomic Redis Lua script on `auth:refresh:<userId>:<familyId>` replacing the stored `token_hash`.
6. The backend sets the rotated `refreshToken` (`HttpOnly`) and `XSRF-TOKEN` cookies and returns `{ accessToken, expiresInSeconds }` (never exposing refresh/CSRF tokens in JSON).

**Main Flow – Logout:**

1. The user triggers logout (`POST /auth/logout` with credentials, `X-CSRF-Token` header, and trusted `Origin`/`Referer`).
2. The backend validates `Origin`/`Referer` and double-submit CSRF tokens (`XSRF-TOKEN` cookie vs `X-CSRF-Token` header).
3. The backend reads `refreshToken` exclusively from the `HttpOnly` cookie and verifies its refresh JWT signature, expiry, and claims via `ITokenService`.
4. If valid, the backend deletes only that refresh token family from Redis (`auth:refresh:<userId>:<familyId>`) and removes it from `auth:user_families:<userId>` so other active sessions remain unaffected.
5. The backend clears `refreshToken` and `XSRF-TOKEN` cookies and returns `{ loggedOut: true }`; the frontend clears its in-memory access token.

**Alternative or Failure Flow:**

- Missing/invalid CSRF token or untrusted/missing `Origin`/`Referer`: Reject with `403 CSRF_TOKEN_INVALID` without clearing cookies.
- Missing, malformed, expired, or unindexed refresh token: Reject with `401 REFRESH_TOKEN_INVALID` and clear auth cookies.
- Reuse of an already-rotated refresh token (or concurrent race loser): Redis Lua atomically marks the token family `REVOKED`, removes it from `auth:user_families:<userId>`, returns `401 REFRESH_TOKEN_REUSE_DETECTED`, and clears auth cookies.
- Account is `BLOCKED` or `INACTIVE`: Reject refresh (`403 ACCOUNT_SUSPENDED` / `403 ACCOUNT_INACTIVE`), revoke all Redis refresh sessions for the user + write `auth:revoked_user:<userId>`, and clear auth cookies.

**Postconditions:**
- On refresh: New access and rotated refresh tokens are issued.
- On logout or reuse detection: Redis session state is deleted and the client cookie is cleared.

### 3.7 Request, Check Status, and Cancel Account Erasure (30-Day Grace Period)

**Use Case ID:** UC-AUTH-07

**Actor:** Authenticated User (`ACTIVE` account)

**Description:** A user requests permanent erasure of their account, enters a 30-day grace period during which normal login is blocked, can check status or cancel during the grace period, and has eligible PII anonymized/erased after 30 days while documented retention exceptions remain preserved.

**Preconditions:**
- The user is authenticated with an `ACTIVE` account.
- If the user is the sole active `MANAGER` of an `ACTIVE` club, they must first transfer manager responsibility (`UC-CLUB-12`) or deactivate the club (`UC-CLUB-13`).

**Main Flow:**

1. The user requests account erasure (`POST /api/v1/users/me/erasure-request`).
2. Within a PostgreSQL transaction, the backend verifies the user is not the sole active `MANAGER` of an `ACTIVE` club and updates `User`: `status = INACTIVE`, `erasure_requested_at = now`, `erasure_scheduled_at = now + 30 days`, and `erasure_cancelled_at = NULL`.
3. The backend deletes all Redis refresh sessions, sets `auth:revoked_user:<userId>` in Redis for immediate revocation, and issues a short-lived hashed `erasureActionToken` (in Redis) for non-sensitive status/cancellation actions.
4. During the 30-day grace period, normal login attempts fail (`403 ACCOUNT_ERASURE_PENDING`) while returning non-sensitive erasure status and a fresh scoped `erasureActionToken` to view status or cancel.
5. **Cancellation (within 30 days):** If the user cancels (`POST /api/v1/users/me/erasure-request/cancel` with valid `erasureActionToken`), the backend records `erasure_cancelled_at = now`, clears `erasure_scheduled_at = NULL`, consumes the token, and restores `User.status = ACTIVE` only if `email_verified_at != NULL` and the account is not administratively `BLOCKED`.
6. **Completion (after 30 days):** If not cancelled before `erasure_scheduled_at`, the background erasure job anonymizes/erases eligible personal data (`User`, `UserProfile`, `PlayerProfile`, deleting `profile_image` from AWS S3), sets `erasure_completed_at = now`, and preserves only documented operational/security/legal exception records (`ClubMembership` history, `ManagerApplication` cooldown/audit records, `ClubManagerTransfer` history, and moderation metadata).

**Alternative or Failure Flow:**

- Sole active `MANAGER` of an `ACTIVE` club: Reject erasure until transfer or club deactivation completes.
- Cancellation attempted after 30-day grace period / completion (`erasure_completed_at != NULL`): Reject cancellation.
- Account was administratively `BLOCKED` by an `ADMIN`: Cancellation records `erasure_cancelled_at` but keeps `User.status = BLOCKED`.

**Postconditions:**
- While pending: Normal login is blocked and `erasure_requested_at` / `erasure_scheduled_at` are recorded.
- If cancelled: `erasure_cancelled_at` is recorded and eligible accounts return to `ACTIVE`.
- If completed: `erasure_completed_at` is recorded, eligible PII is anonymized/erased, and retention exceptions remain intact.

---

## 4. Player Profiles and Discovery Workflows

### 4.1 Create Optional Football Player Profile

**Use Case ID:** UC-PLAYER-01

**Actor:** Authenticated User

**Description:** A user optionally creates a `PlayerProfile` after registration to record their football experience, district and discovery preference.

**Preconditions:**
- The user is authenticated with an `ACTIVE` account.
- The user does not already have a `PlayerProfile`.

**Main Flow:**

1. The user opens the football profile section and selects create player profile.
2. The system displays the football profile form.
3. The user enters optional/permitted fields such as `experience_years`, `district` and initial `is_discoverable` preference (and optionally initial positions and skills).
4. The user submits the form.
5. The backend validates the submitted data and checks that no `PlayerProfile` already exists for `user_id`.
6. The system creates the `PlayerProfile` record (without storing `current_club_id`, as active club membership is derived from `ClubMembership`).
7. The system displays the newly created football profile along with any active `ClubMembership` club details if the user belongs to a club.

**Alternative or Failure Flow:**

- Invalid input data (e.g., negative `experience_years`): Reject the request and return validation errors.
- A `PlayerProfile` already exists for the user: Reject duplicate creation and direct the user to update the existing profile (`UC-PLAYER-02`).

**Postconditions:**
- A `PlayerProfile` record linked to the user is created.

### 4.2 Update Football Player Profile

**Use Case ID:** UC-PLAYER-02

**Actor:** Authenticated User

**Description:** A user updates their existing `PlayerProfile` information.

**Preconditions:**
- The user is authenticated with an `ACTIVE` account.
- The user already has a `PlayerProfile`.

**Main Flow:**

1. The user opens their football profile and selects edit.
2. The system retrieves the existing `PlayerProfile`.
3. The user modifies `experience_years` or `district` and submits the changes.
4. The backend validates the updated fields and verifies profile ownership.
5. The system updates the `PlayerProfile` record and returns the updated profile.

**Alternative or Failure Flow:**

- Invalid information: Reject the update and return validation errors.
- Profile does not exist: Inform the user to create a `PlayerProfile` first (`UC-PLAYER-01`).
- Unauthorized update on another user's profile: Reject the request.

**Postconditions:**
- The `PlayerProfile` reflects the updated information.

### 4.3 Manage Playing Positions and Skills

**Use Case ID:** UC-PLAYER-03

**Actor:** Authenticated User

**Description:** A user adds, updates or removes playing positions (`PlayerPosition`) and football skills (`PlayerSkill`) on their `PlayerProfile`.

**Preconditions:**
- The user is authenticated with an `ACTIVE` account.
- The user has an existing `PlayerProfile`.

**Main Flow:**

1. The user opens the positions and skills section of their `PlayerProfile`.
2. The system displays available `Position` and `Skill` options along with the user's current selections.
3. The user selects one or more positions, optionally marks one position as primary (`is_primary = true`), and selects one or more skills.
4. The frontend submits the updated position and skill selections.
5. The backend validates that all referenced `Position` and `Skill` IDs exist, ensures no duplicate `(player_profile_id, position_id)` or `(player_profile_id, skill_id)` entries, and verifies that at most one position is marked `is_primary = true`.
6. Within a transaction, the system updates the user's `PlayerPosition` and `PlayerSkill` records.
7. The system returns the updated positions and skills.

**Alternative or Failure Flow:**

- Multiple positions marked as primary: Reject the request and return a validation error.
- Duplicate position or skill entry: Reject or deduplicate according to validation rules.
- Non-existent position or skill ID: Reject the request.
- Unauthorized attempt on another user's profile: Reject the request.

**Postconditions:**
- The player's `PlayerPosition` (with at most one primary position) and `PlayerSkill` associations are updated cleanly.

### 4.4 Manage Player Discovery Visibility

**Use Case ID:** UC-PLAYER-04

**Actor:** Authenticated User

**Description:** A user controls whether their `PlayerProfile` appears in player discovery via `is_discoverable`.

**Preconditions:**
- The user is authenticated with an `ACTIVE` account.
- The user has a `PlayerProfile`.

**Main Flow:**

1. The user opens their player profile settings.
2. The system displays the current `is_discoverable` setting.
3. The user toggles the discovery visibility preference and submits the update.
4. The backend validates ownership and saves the updated `is_discoverable` value on `PlayerProfile`.
5. The system confirms that visibility preferences have been updated.

**Alternative or Failure Flow:**

- `PlayerProfile` does not exist: Prompt the user to create a football profile first.
- Unauthorized attempt on another user's settings: Reject the request.

**Postconditions:**
- `PlayerProfile.is_discoverable` is updated, and player search and direct profile authorization immediately respect the preference:
  - When `is_discoverable = false`, only the profile owner and authorized active members of the same club (`ClubMembership.status = ACTIVE`) can access the football profile directly (using football-profile fields only, never private `User` account fields); all other direct requests return `404 Not Found`.
  - If the player leaves (`LEFT`) or is removed (`REMOVED`), former teammates and the manager immediately lose direct access to the non-discoverable profile.

### 4.5 Search and Discover Players

**Use Case ID:** UC-PLAYER-05

**Actor:** Authenticated User

**Description:** Users search and discover football players using football-related filters while respecting visibility preferences.

**Preconditions:**
- The user is authenticated with an `ACTIVE` account.

**Main Flow:**

1. The user opens the player discovery section.
2. The user enters a player name or selects search filters:
   - Playing position (`Position`)
   - Skills (`Skill`)
   - Experience (`experience_years`)
   - District (`PlayerProfile.district`)
   - Current club (derived from active `ClubMembership`)
3. The frontend sends the search and pagination parameters to the backend.
4. The backend validates the query parameters.
5. The system queries `PlayerProfile` joined with `UserProfile`, `PlayerPosition`, `PlayerSkill` and active `ClubMembership`, excluding profiles where `is_discoverable = false` or accounts that are not `ACTIVE` (and applying any backend `UserBlock` visibility rules if configured).
6. The system applies pagination and returns matching player profiles.
7. The frontend displays the search results.

**Alternative or Failure Flow:**

- No matching players: Return an empty paginated list and display an empty-state message.
- Invalid filter or pagination parameters: Return validation errors.
- No filters provided: Return default paginated results for discoverable players.

**Postconditions:**
- The user receives paginated results of matching, discoverable players.

---

## 5. Club Management Workflows

### 5.1 Apply to Become a Club Manager

**Use Case ID:** UC-CLUB-01

**Actor:** Authenticated User

**Description:** A user submits a `ManagerApplication` with supporting proof and proposed club details to obtain administrator approval to create a club.

**Preconditions:**
- The user is authenticated with an `ACTIVE` account.
- The user does not currently manage a club (no active `MANAGER` `ClubMembership`).
- The user does not have an existing `PENDING` `ManagerApplication`.
- If the user had a previous `ManagerApplication` rejected, at least **30 days** have passed since `reviewed_at`.

**Main Flow:**

1. The user opens the club management section and selects the option to apply as a club manager.
2. The system checks eligibility, including whether a 30-day rejection cooldown is active.
3. The user enters the proposed club details (`proposed_club_name`, `proposed_location`, `proposed_district`, and optional description, contact email/phone, logo and cover image) and optional application reason.
4. The user uploads the required supporting proof document to object storage and attaches `proof_document_url`.
5. The user submits the application.
6. The backend validates the submitted data, confirms no duplicate `PENDING` application exists, confirms the user does not already manage a club, and verifies that any prior rejection is older than 30 days.
7. The system stores the `ManagerApplication` record with `status = PENDING`.
8. The system informs the user that the application is awaiting administrator review.

**Alternative or Failure Flow:**

- Missing required fields or missing proof document: Reject submission and display validation errors.
- Invalid file format or upload failure for proof document: Reject the upload.
- Existing `PENDING` application: Prevent duplicate submission.
- Rejected within the last 30 days: Reject the application and inform the user of the remaining 30-day cooldown period.
- User already manages a club: Reject the application.

**Postconditions:**
- A `ManagerApplication` is persisted with `status = PENDING` and a restricted `proof_document_url` reference.

### 5.2 Review Manager Application

**Use Case ID:** UC-CLUB-02

**Actor:** Admin

**Description:** An administrator reviews a pending `ManagerApplication` and either approves or rejects it.

**Preconditions:**
- The actor is authenticated with `User.role = ADMIN` and an `ACTIVE` account.
- The target `ManagerApplication` exists with `status = PENDING`.

**Main Flow:**

1. The administrator opens the basic Admin Dashboard and navigates to the manager application review queue.
2. The system displays pending (or status-filtered, paginated) `ManagerApplication` records ordered by `created_at`.
3. The administrator selects an application (`GET /api/v1/admin/manager-applications/:applicationId`), reviews full applicant and proposed club details, and opens the supporting proof document (`proof_document_url`) via a short-lived presigned download URL (`GET /api/v1/manager-applications/:applicationId/proof-url`).
4. The administrator chooses either **Approve** or **Reject** (providing `rejection_reason` when rejecting).
5. The backend verifies `ADMIN` authorization and confirms the application is still `PENDING`.
6. The system updates `ManagerApplication` (`status = APPROVED` or `REJECTED`, `reviewed_by`, `reviewed_at`, and `rejection_reason` if rejected).
7. The system makes the review decision available to the applicant (viewable via `GET /api/v1/manager-applications/me`). *(Open decision: whether Week 1 also sends an email or in-app notification upon approval/rejection remains unconfirmed and is deferred to policy sign-off.)*

**Alternative or Failure Flow:**

- Application already reviewed: Reject duplicate review action.
- Application rejected: Record `status = REJECTED`, `reviewed_by`, `reviewed_at` and `rejection_reason`; the 30-day reapplication cooldown begins from `reviewed_at`, and the user is not granted club creation eligibility.
- Rejection submitted without required reason (if policy requires) or invalid input: Return validation error.
- Non-admin user attempts review: Reject with forbidden error.

**Postconditions:**
- If approved: The `ManagerApplication` has `status = APPROVED`, enabling the user to create their club (`UC-CLUB-03`).
- If rejected: The `ManagerApplication` has `status = REJECTED`, and the applicant cannot submit a new manager application for 30 days.

### 5.3 Create Club

**Use Case ID:** UC-CLUB-03

**Actor:** Approved Manager Applicant (`User` with `APPROVED` `ManagerApplication`)

**Description:** A user with an approved manager application creates a football club and becomes its active manager.

**Preconditions:**
- The user is authenticated with an `ACTIVE` account.
- The user has an `APPROVED` `ManagerApplication` that has not yet been linked to a created `Club` (`club_id` is null).
- The user does not currently have any active `ClubMembership` (neither as `MANAGER` nor as `PLAYER` in another club).

**Main Flow:**

1. The user opens the club creation form.
2. The user enters the club details (`name`, `location`, `district`, and optional `description`, `contact_email`, `contact_phone`, `logo_url`, `cover_image_url`).
3. The user submits the form.
4. The backend validates the club data and verifies the user's `APPROVED` `ManagerApplication`.
5. Within a single PostgreSQL transaction, the system:
   - Confirms the user has no active `ClubMembership`.
   - Checks that the `(name, district)` combination is unique across existing clubs.
   - Creates the `Club` record (`status = ACTIVE`, `created_by = user_id`).
   - Creates the creator's active `ClubMembership` record (`role = MANAGER`, `status = ACTIVE`, `joined_at = now`).
   - Links the approved `ManagerApplication.club_id` to the newly created `Club`.
6. The system commits the transaction and displays the newly created club profile.

**Alternative or Failure Flow:**

- User has no `APPROVED` `ManagerApplication`: Reject club creation.
- User already has an active `ClubMembership` (e.g., already manages a club or is currently an active `PLAYER` in another club): Reject club creation to preserve the single active membership rule.
- Club `(name, district)` already exists: Reject club creation and ask the user to choose a unique name within that district.
- Database transaction fails: Roll back all changes so no club exists without an active manager.

**Postconditions:**
- A new `Club` is created with `status = ACTIVE`.
- The creator has an active `ClubMembership` with `role = MANAGER` in that club.
- `ManagerApplication.club_id` is linked to the new club.

### 5.4 View and Update Club Profile

**Use Case ID:** UC-CLUB-04

**Actor:** Club Manager (user with active `MANAGER` `ClubMembership` in the club)

**Description:** A club's active manager views and directly updates operational club profile fields. Identity fields (`name` and `district`) are locked after creation in MVP.

**Preconditions:**
- The user is authenticated with an `ACTIVE` account.
- The user holds an active `ClubMembership` with `role = MANAGER` and `status = ACTIVE` for the target club.

**Main Flow:**

1. The club manager opens the club dashboard and views the current `Club` profile.
2. The manager selects edit club profile and modifies permitted operational fields (`description`, `location`, `contact_email`, `contact_phone`, `logo_url`, `cover_image_url`).
3. If replacing `logo_url` or `cover_image_url`, the manager uploads a validated image (max 5 MB `JPEG`/`PNG`/`WebP`) via S3-compatible presigned upload.
4. The manager submits the updated details.
5. The backend validates the submitted fields, verifies active `MANAGER` membership for the club, and updates the `Club` record directly (removing any replaced storage object asynchronously afterward).
6. The system returns the updated `Club` profile immediately.

**Alternative or Failure Flow:**

- Attempt to modify locked `name` or `district` fields: Reject the request (exceptional name/district corrections require `ADMIN` intervention).
- Invalid input, unsupported file type, or oversized media: Return validation errors.
- User is not the active `MANAGER` of the club: Reject with forbidden error.

**Postconditions:**
- Operational club profile changes are saved and visible immediately without requiring a separate edit-request table.

### 5.5 Invite a Player to a Club

**Use Case ID:** UC-CLUB-05

**Actor:** Club Manager

**Description:** A club manager invites a registered user to join their club as a player (`ClubInvitation`), or cancels an existing pending invitation. This workflow is separate from user-initiated join requests (`UC-CLUB-07`).

**Preconditions:**
- The actor is authenticated and holds an active `MANAGER` `ClubMembership` in the `ACTIVE` club.
- The target user has an `ACTIVE` account and no active `ClubMembership` in any club.
- No `PENDING` `ClubInvitation` already exists for the same `(club_id, invited_user_id)` (maximum **1** pending invitation per user and club).
- No directional `UserBlock` exists between the manager and the target user.

**Main Flow:**

1. The club manager opens the club member management section and selects invite player.
2. The manager searches for and selects an eligible registered user.
3. The manager submits the invitation.
4. The backend verifies active `MANAGER` authorization, confirms the target user is `ACTIVE` with no active `ClubMembership`, verifies no `UserBlock` exists between the manager and target user, and checks that no `PENDING` invitation already exists for `(club_id, invited_user_id)`.
5. The system creates a `ClubInvitation` record with `status = PENDING`, `invited_by = manager_user_id`, and `expires_at = now + 7 days`.
6. The system makes the pending invitation visible to the invited user (and allows the manager to cancel it as `CANCELLED` before response).

**Alternative or Failure Flow:**

- Target user already has an active `ClubMembership`: Reject the invitation.
- Duplicate `PENDING` invitation already exists for `(club_id, invited_user_id)`: Reject duplicate invitation.
- Directional `UserBlock` exists between manager and target user: Reject the invitation.
- Target user is `PENDING_VERIFICATION`, `INACTIVE` or `BLOCKED` (suspended): Reject the invitation.
- Actor is not the active `MANAGER` of the club: Reject the request.

**Postconditions:**
- A `ClubInvitation` is created with `status = PENDING` and a 7-day expiry (`expires_at`).
- No `ClubMembership` is created until the user accepts (`UC-CLUB-06`).

### 5.6 Accept or Decline Club Invitation

**Use Case ID:** UC-CLUB-06

**Actor:** Invited User

**Description:** An invited user accepts or declines a pending `ClubInvitation`.

**Preconditions:**
- The user is authenticated with an `ACTIVE` account.
- A `ClubInvitation` exists with `invited_user_id = user.id`, `status = PENDING` and `expires_at > now`.

**Main Flow – Accept:**

1. The user opens their club invitations list and selects a pending invitation.
2. The user selects **Accept**.
3. Within a single PostgreSQL transaction, the backend:
   - Verifies that the invitation belongs to the user, is `PENDING` and has not expired (`expires_at`).
   - Verifies that the user has no active `ClubMembership` across all clubs.
   - Verifies that the club is `ACTIVE` and has an active `MANAGER`.
   - Updates `ClubInvitation.status` to `ACCEPTED` and sets `responded_at`.
   - Creates a new `ClubMembership` record with `role = PLAYER`, `status = ACTIVE` and `joined_at = now`.
4. The system commits the transaction and displays a confirmation message.

**Alternative Flow – Decline:**

1. The user opens the pending invitation and selects **Decline**.
2. The backend verifies ownership, `PENDING` status and non-expiry.
3. The system updates `ClubInvitation.status` to `DECLINED` and sets `responded_at`.
4. No `ClubMembership` record is created.

**Other Failure Flows:**

- Invitation already accepted, declined, cancelled or expired: Reject the action and inform the user (marking expired pending invitations as `EXPIRED` where applicable).
- User accepted another invitation or joined another club in the meantime: Reject acceptance because only one active `ClubMembership` is allowed per user.
- Invitation belongs to another user: Reject with forbidden error.

**Postconditions:**
- If accepted: `ClubInvitation.status = ACCEPTED`, and a new active `PLAYER` `ClubMembership` is created.
- If declined: `ClubInvitation.status = DECLINED`, and no `ClubMembership` is created.

### 5.7 Submit or Cancel Club Join Request

**Use Case ID:** UC-CLUB-07

**Actor:** Authenticated User (without active club membership)

**Description:** A registered user submits a request to join a football club (`ClubJoinRequest`) or cancels their own pending request. This is a separate workflow from manager-initiated `ClubInvitation` (`UC-CLUB-05`).

**Preconditions:**
- The user is authenticated with an `ACTIVE` account.
- The user currently has no active `ClubMembership` in any club.
- The target `Club` exists and has `status = ACTIVE`.
- The user does not already have a `PENDING` `ClubJoinRequest` for the same club.
- The user's latest `ClubMembership` in that club is not `REMOVED` (removed players can return only via manager `ClubInvitation`; players who voluntarily `LEFT` may submit a join request).
- No active **7-day** rejection cooldown (`eligible_to_request_at > now`) exists for `(club_id, user_id)`.
- No directional `UserBlock` exists between the user and the club's active `MANAGER`.

**Main Flow – Submit Request:**

1. The user views an `ACTIVE` club's profile and selects **Request to Join**.
2. The frontend submits the join request to the backend.
3. The backend verifies no active `ClubMembership`, `ACTIVE` club status, no duplicate `PENDING` `ClubJoinRequest`, no `REMOVED` latest membership in that club, no active `eligible_to_request_at` cooldown, and no `UserBlock` with the club's active `MANAGER`.
4. The system creates a `ClubJoinRequest` record with `status = PENDING`.
5. The system confirms to the user that their join request has been sent to the club manager.

**Alternative Flow – Cancel Pending Request:**

1. The user opens their pending join requests and selects **Cancel Request**.
2. The backend verifies ownership (`user_id = current_user.id`) and `PENDING` status.
3. The system updates `ClubJoinRequest.status` to `CANCELLED` with **no** `eligible_to_request_at` cooldown applied.

**Other Failure Flows:**

- User already has an active `ClubMembership`: Reject the request.
- Duplicate `PENDING` join request for the same club: Reject duplicate request.
- Latest membership in that club has `status = REMOVED`: Reject self-service join request (removed players can only be invited again by the club manager via `UC-CLUB-05`).
- Active 7-day `eligible_to_request_at` cooldown after prior rejection: Reject until cooldown expires.
- Directional `UserBlock` exists between user and the club's active `MANAGER`: Reject the request.
- Target club is `INACTIVE` or `SUSPENDED`: Reject the request.

**Postconditions:**
- On submit: A `ClubJoinRequest` is created with `status = PENDING`; no `ClubMembership` is created until manager approval (`UC-CLUB-08`).
- On cancel: `ClubJoinRequest.status = CANCELLED` with no cooldown penalty.

### 5.8 Review Club Join Request (Approve or Reject)

**Use Case ID:** UC-CLUB-08

**Actor:** Club Manager

**Description:** A club's active manager reviews a pending `ClubJoinRequest` and approves or rejects it.

**Preconditions:**
- The actor is authenticated and holds an active `MANAGER` `ClubMembership` in the requested club.
- The `ClubJoinRequest` exists for that club with `status = PENDING`.

**Main Flow – Approve:**

1. The club manager opens the club's pending join-requests list and selects a request.
2. The manager selects **Approve**.
3. Within a single PostgreSQL transaction, the backend:
   - Verifies that the actor is the active `MANAGER` of `request.club_id`.
   - Verifies that the `ClubJoinRequest` is still `PENDING`.
   - Rechecks that the requesting user still has no active `ClubMembership` across all clubs.
   - Updates `ClubJoinRequest.status` to `APPROVED`, `reviewed_by = manager_user_id` and `reviewed_at = now`.
   - Creates a new active `ClubMembership` record with `role = PLAYER`, `status = ACTIVE` and `joined_at = now`.
4. The system commits the transaction and notifies/displays the updated roster.

**Alternative Flow – Reject:**

1. The club manager selects **Reject** on a pending join request.
2. The backend verifies manager authorization and `PENDING` status.
3. The system updates `ClubJoinRequest.status` to `REJECTED`, sets `reviewed_by` and `reviewed_at`, and sets `eligible_to_request_at = reviewed_at + 7 days`.
4. No `ClubMembership` record is created.

**Other Failure Flows:**

- Requesting user joined another club before approval: Reject approval to enforce the single active membership rule.
- Request already processed (`APPROVED`, `REJECTED`, `CANCELLED`): Reject duplicate action.
- Actor is not the active `MANAGER` of the club: Reject with forbidden error.

**Postconditions:**
- If approved: `ClubJoinRequest.status = APPROVED` and a new active `PLAYER` `ClubMembership` is created.
- If rejected: `ClubJoinRequest.status = REJECTED`, history is retained, and no membership is created.

### 5.9 Leave a Club

**Use Case ID:** UC-CLUB-09

**Actor:** Club Member (`PLAYER`)

**Description:** An active player member voluntarily leaves their club while preserving membership history.

**Preconditions:**
- The user is authenticated with an `ACTIVE` account.
- The user has an active `ClubMembership` with `role = PLAYER` and `status = ACTIVE`.

**Main Flow:**

1. The user opens their club membership page and selects **Leave Club**.
2. The system asks for confirmation and the user confirms.
3. Within a PostgreSQL transaction, the backend verifies the active `PLAYER` membership.
4. The system updates the existing `ClubMembership` record to `status = LEFT` and sets `left_at = now` (without deleting the row).
5. The system immediately revokes access to club-only features (and club chat access in the future chat module), and former teammates/manager immediately lose direct access to the user's football profile if `is_discoverable = false`.
6. The system confirms that the user has left the club.

**Alternative or Failure Flow:**

- User has no active membership: Reject the operation.
- User is the club's active `MANAGER`: Reject leaving through this workflow; a manager cannot leave and leave a club without an active manager and must first complete a manager transfer (`UC-CLUB-12`).

**Postconditions:**
- The user has no active `ClubMembership`.
- The historical `ClubMembership` record is retained with `status = LEFT` and `left_at`.

### 5.10 Remove a Club Member

**Use Case ID:** UC-CLUB-10

**Actor:** Club Manager

**Description:** A club manager removes an active `PLAYER` member from their club while retaining membership history.

**Preconditions:**
- The actor is authenticated and holds an active `MANAGER` `ClubMembership` in the club.
- The target user has an active `ClubMembership` with `role = PLAYER` and `status = ACTIVE` in the same club.

**Main Flow:**

1. The club manager opens the club member management section, selects a player member and chooses **Remove Member**.
2. The manager optionally enters a `removal_reason` and confirms the removal.
3. Within a PostgreSQL transaction, the backend verifies active `MANAGER` authorization and confirms the target user holds an active `PLAYER` membership in the same club.
4. The system updates the existing `ClubMembership` record to `status = REMOVED`, sets `left_at = now`, `removed_by = manager_user_id` and records `removal_reason` (without deleting the row).
5. The system immediately revokes the removed player's access to club-only features (and club chat access in the future chat module), and former teammates/manager immediately lose direct access to the removed player's football profile if `is_discoverable = false`.
6. The system confirms the removal.

**Alternative or Failure Flow:**

- Target user is not an active `PLAYER` in that club: Reject the operation.
- Manager attempts to remove themselves via member removal: Reject the operation.
- Actor is not the active `MANAGER` of the club: Reject with forbidden error.

**Postconditions:**
- The removed user no longer has an active `ClubMembership`.
- Membership history is retained with `status = REMOVED`, `left_at`, `removed_by` and `removal_reason`.
- The removed user can only rejoin that club if invited again by the club manager (`UC-CLUB-05`).

### 5.11 View Membership History and Rejoin Handling

**Use Case ID:** UC-CLUB-11

**Actor:** Authenticated User / Club Manager

**Description:** Users and club managers view historical `ClubMembership` records, and returning players receive new membership records when rejoining a club.

**Preconditions:**
- The actor is authenticated and authorized to view their own membership history or (as active `MANAGER`) their club's membership history.

**Main Flow:**

1. The user opens their club history (or the club manager opens the club's roster/membership history).
2. The system queries `ClubMembership` records (`ACTIVE`, `LEFT`, `REMOVED`) ordered chronologically by `joined_at`.
3. The system displays past and current club memberships including `role`, `status`, `joined_at` and `left_at`.
4. When a user who previously had a `LEFT` or `REMOVED` membership later joins the same or another club (via `UC-CLUB-06` or `UC-CLUB-08`), the system creates a **new** `ClubMembership` record instead of overwriting the historical record.

**Alternative or Failure Flow:**

- Unauthorized user attempts to view another user's private removal details or another club's internal history: Reject with forbidden error.

**Postconditions:**
- Complete, immutable historical `ClubMembership` records remain preserved across leaves, removals and rejoins.

### 5.12 Transfer Club Manager Responsibility

**Use Case ID:** UC-CLUB-12

**Actor:** Club Manager (initiator) and Proposed New Manager (active `PLAYER` in the same club)

**Description:** The current active manager of a club requests to transfer manager responsibility to an existing active `PLAYER` member of the same club (`ClubManagerTransfer`). Once the proposed player accepts within 7 days, the transfer completes automatically in a single PostgreSQL transaction (no admin approval bottleneck).

**Preconditions:**
- The requester is authenticated and is currently the active `MANAGER` of the club (`ClubMembership` with `role = MANAGER`, `status = ACTIVE`).
- The proposed `new_manager_id` is already an active `PLAYER` member of the **same club** (`ClubMembership` with `role = PLAYER`, `status = ACTIVE`, `club_id = target_club_id`).
- The proposed new manager does not manage another club.
- Neither participant has blocked the other via `UserBlock` (`current_manager -> new_manager` or `new_manager -> current_manager`).
- No other `PENDING` `ClubManagerTransfer` exists for the club.

**Main Flow:**

1. The current manager opens club settings, selects **Transfer Manager**, chooses an eligible active `PLAYER` member of the same club, and submits the request.
2. The backend validates all preconditions (including confirming no directional `UserBlock` exists in either direction) and creates a `ClubManagerTransfer` record with `status = PENDING`, `requested_at = now`, and `expires_at = now + 7 days`.
3. The proposed player (`new_manager_id`) reviews the pending transfer request and selects **Accept**.
4. Within a single PostgreSQL transaction, the backend:
   - Verifies that the acting user is `new_manager_id`, the `ClubManagerTransfer` is still `PENDING`, and `expires_at > now`.
   - Re-verifies that `current_manager_id` is still the club's active `MANAGER`, `new_manager_id` is still an active `PLAYER` in the same club (and manages no other club), and neither participant has an active `UserBlock` against the other.
   - Updates the previous manager's `ClubMembership.role` from `MANAGER` to `PLAYER` (preserving the membership record).
   - Updates the new manager's `ClubMembership.role` from `PLAYER` to `MANAGER`.
   - Marks the `ClubManagerTransfer` as completed (`status = ACCEPTED`, `responded_at = now`, `completed_at = now`).
5. The system commits the transaction so the club continues with **exactly one active manager**.

**Alternative or Failure Flow:**

- Proposed new manager is not an active `PLAYER` in the same club (e.g., not a member, left/removed, or in a different club): Reject the transfer request.
- Active `UserBlock` exists in either direction (`current_manager -> new_manager` or `new_manager -> current_manager`): Reject transfer creation or acceptance (`USER_BLOCK_RESTRICTED`); transfer may proceed if the block is later removed and all other criteria hold.
- A `PENDING` `ClubManagerTransfer` already exists for the club: Reject duplicate request.
- Current manager attempts to transfer to themselves: Reject the request.
- Proposed player declines (`REJECTED`), current manager cancels before acceptance (`CANCELLED`), or 7-day window lapses (`EXPIRED`): Preserve the existing `MANAGER` and `PLAYER` memberships unchanged.
- Database transaction fails: Roll back all membership role updates so the club never ends up with zero or two active managers.

**Postconditions:**
- On acceptance: The new manager holds the sole active `MANAGER` `ClubMembership` for the club, and the previous manager remains an active member with `ClubMembership.role = PLAYER`.
- On rejection/cancellation/expiration: Memberships remain unchanged and the `ClubManagerTransfer` audit record is preserved.

### 5.13 Deactivate Club

**Use Case ID:** UC-CLUB-13

**Actor:** Club Manager (sole active `MANAGER` of the club)

**Description:** The active club manager transitions an `ACTIVE` club to `INACTIVE` once all active `PLAYER` members have left or been removed, preserving membership history and reserving the club's `(name, district)` combination.

**Preconditions:**
- The acting user is authenticated with an `ACTIVE` account and holds the active `MANAGER` `ClubMembership` in the target `ACTIVE` club.
- The club has **zero** active `PLAYER` memberships (`ClubMembership` with `role = PLAYER` and `status = ACTIVE`).

**Main Flow:**

1. The club manager ensures all active `PLAYER` members have left (`UC-CLUB-09`) or been removed (`UC-CLUB-10`), then selects **Deactivate Club** (`POST /api/v1/clubs/:clubId/deactivate`).
2. Within a single PostgreSQL transaction, the backend performs all authorization and precondition checks directly on the final deactivation request:
   - Verifies the actor is the club's active `MANAGER` and the club is `ACTIVE`.
   - Verifies zero active `PLAYER` memberships remain in the club.
   - Closes the manager's own active `ClubMembership` (`status = LEFT`, `left_at = now`), preserving membership history.
   - Cancels all `PENDING` `ClubInvitation`s (`status = CANCELLED`), all `PENDING` `ClubJoinRequest`s (`status = CANCELLED`), and any `PENDING` `ClubManagerTransfer` (`status = CANCELLED`).
   - Updates `Club.status` to `INACTIVE` without deleting the `Club` row.
3. The system commits the transaction, reserving `(name, district)` while the `Club` record exists.

**Alternative or Failure Flow:**

- Club still has one or more active `PLAYER` memberships: Reject deactivation with a clear business-rule error (`CLUB_HAS_ACTIVE_PLAYERS`) instructing the manager to ensure players leave or are removed first.
- Actor is not the active `MANAGER` of the club: Reject with forbidden error.
- Club is already `INACTIVE` or `SUSPENDED`: Reject the request.

**Postconditions:**
- `Club.status` becomes `INACTIVE` (club is not permanently deleted and `(name, district)` remains reserved).
- The manager's `ClubMembership` is closed as `LEFT` with full membership history preserved.
- Pending invitations, join requests, and any pending transfer for the club are `CANCELLED`.

---

## 6. User Blocking and Account Suspension Workflows

User-to-user blocking (`UserBlock`) and administrative account suspension (`User.status = BLOCKED`) are strictly separate features.

### 6.1 Block a User

**Use Case ID:** UC-BLOCK-01

**Actor:** Authenticated User

**Description:** A user creates a directional `UserBlock` relationship against another user.

**Preconditions:**
- The acting user is authenticated with an `ACTIVE` account.
- The target user exists and is not the acting user (`blocker_user_id != blocked_user_id`).
- No existing `UserBlock` record already exists for `(blocker_user_id, blocked_user_id)`.

**Main Flow:**

1. The user navigates to another user's profile or interaction menu and selects **Block User**.
2. The system asks for confirmation and the user confirms.
3. The backend validates that the target user exists, is not the acting user, and is not already blocked by the acting user.
4. The system creates a `UserBlock` record (`blocker_user_id`, `blocked_user_id`, `blocked_at = now`).
5. Backend authorization immediately enforces restricted interactions without modifying `User.status` or creating a reciprocal block from B to A:
   - Blocks 1-to-1 DMs (future chat) and notifications between A and B.
   - Mutually excludes A and B from player discovery and search results.
   - Denies B access to A's profile.
   - Disallows `ClubInvitation` between A and B, disallows `ClubJoinRequest` when the requester and the target club's active `MANAGER` have a block relationship, and disallows `ClubManagerTransfer` between A and B (either direction).
   - Allows blocker A to see only minimal identifying fields (`blockId`, `blockedUserId`, `userName`, `displayName`, `profileImageUrl`, `blockedAt`) in A's own blocked-users list (`UC-BLOCK-02`) to identify and unblock B, without exposing unnecessary profile details or restoring general profile access.
   - Preserves existing `ClubMembership` records and unrelated public `Club` information.

**Alternative or Failure Flow:**

- User attempts to block themselves: Reject the request.
- Duplicate block for the same `(blocker_user_id, blocked_user_id)` pair: Reject or handle idempotently without creating a duplicate record.
- Target user does not exist: Return not-found error.

**Postconditions:**
- A directional `UserBlock` record exists from `blocker_user_id` to `blocked_user_id`.
- The blocked user's `User.status` remains unchanged (not suspended).
- User B has not automatically blocked User A.

### 6.2 Unblock a User

**Use Case ID:** UC-BLOCK-02

**Actor:** Authenticated User

**Description:** A user removes a directional `UserBlock` they previously created against another user.

**Preconditions:**
- The acting user is authenticated with an `ACTIVE` account.
- A `UserBlock` record exists for `(blocker_user_id, blocked_user_id)`.

**Main Flow:**

1. The user opens their blocked-users list and selects **Unblock** next to the target user.
2. The backend verifies that the `UserBlock` belongs to `blocker_user_id = current_user.id`.
3. The system removes the `UserBlock` relationship.
4. The system confirms that the user has been unblocked.

**Alternative or Failure Flow:**

- No matching `UserBlock` record exists: Return not-found or no-op response.
- Unblocking does not reactivate or alter any administrative account suspension on the target user's `User` record.

**Postconditions:**
- Only the `UserBlock` relationship from `blocker_user_id` to `blocked_user_id` is removed; `User.status` is unaffected.

### 6.3 Administrative Account Suspension / Reactivation

**Use Case ID:** UC-ADMIN-01

**Actor:** Admin (`User.role = ADMIN`)

**Description:** An administrator suspends (`User.status = BLOCKED`) or reactivates a user account at the platform level. This workflow is completely separate from `UserBlock`.

**Preconditions:**
- The actor is authenticated with `User.role = ADMIN` and an `ACTIVE` account.
- The target `User` account exists.

**Main Flow:**

1. The administrator opens the user moderation/administration section and selects a target user account.
2. To suspend the account, the administrator chooses **Suspend Account** and submits the action.
3. The backend verifies `ADMIN` authorization and updates the target `User` record to `status = BLOCKED`, `blocked_at = now` and `blocked_by = admin_user_id`.
4. To reactivate a suspended account, the administrator selects **Reactivate Account**, and the backend updates `User.status` back to `ACTIVE` (clearing/updating suspension state per policy).
5. The system prevents suspended accounts from logging in or accessing protected APIs.

**Alternative or Failure Flow:**

- Non-admin user attempts administrative suspension or reactivation: Reject with forbidden error.
- Administrator attempts to suspend their own admin account (if disallowed): Reject the request.
- `UserBlock` records are not created, modified or deleted by administrative suspension.

**Postconditions:**
- The target `User.status` reflects the administrative decision (`BLOCKED` or `ACTIVE`), recorded with `blocked_at` and `blocked_by`, completely independent of `UserBlock`.

### 6.4 Basic Admin Dashboard and User Listing

**Use Case ID:** UC-ADMIN-02

**Actor:** Admin (`User.role = ADMIN`)

**Description:** An authenticated administrator accesses the basic Week 1 Admin Dashboard and retrieves a read-only paginated list of registered users filtered by role or account status (without unnecessary user CRUD operations).

**Preconditions:**
- The actor is authenticated via the shared login flow (`UC-AUTH-04`) with `User.role = ADMIN` and `User.status = ACTIVE`.

**Main Flow:**

1. The administrator opens a protected `/admin` route; the frontend verifies authenticated `ADMIN` role navigation while backend guards validate the JWT and `ADMIN` role on every API request.
2. The Admin Dashboard provides Week 1 navigation to the Manager Application Review Queue (`UC-CLUB-02`) and Registered Users List.
3. The administrator opens the Registered Users List (`GET /api/v1/admin/users`) and optionally applies pagination (`page`, `limit`), `role` (`USER` | `ADMIN`), `status` (`PENDING_VERIFICATION` | `ACTIVE` | `INACTIVE` | `BLOCKED`), or search filters.
4. The backend returns non-sensitive user fields (`id`, `email`, `role`, `status`, `emailVerifiedAt`, `blockedAt`, `blockedBy`, `createdAt`, and basic `userName`/`displayName` summary), omitting `password_hash`, OTPs, refresh tokens, and secrets.
5. From this list, the administrator can identify a target user for `UC-ADMIN-01` suspension or reactivation.

**Alternative or Failure Flow:**

- Unauthenticated user accesses protected admin route or API: Redirect to login in frontend; return `401 Unauthorized` in backend.
- Authenticated non-admin (`USER`) accesses protected admin route or API: Redirect/deny in frontend navigation; return `403 Forbidden` in backend.

**Postconditions:**
- The administrator views filtered registered-user status safely with no mutation of user data or exposure of sensitive credentials.

---

## 7. Important Business Rules Across Workflows

1. Every new user starts with `User.role = USER`, `User.status = PENDING_VERIFICATION`, and `email_verified_at = NULL`.
2. Passwords must be hashed using Argon2id.
3. Email OTP verification uses Redis (6-digit numeric OTP, HMAC-SHA256 hash, 10-minute TTL, max 5 attempts, 60-second resend cooldown, max 5 resends/hour, atomic single-use consumption), and email delivery runs outside PostgreSQL transactions.
4. Creating a `PlayerProfile` is optional during registration.
5. Player discovery must respect each user's `is_discoverable` preference, and current club membership is derived from active `ClubMembership` records. When `is_discoverable = false`, direct profile access is restricted to `self` and active members of the same club (returning `404 Not Found` otherwise, and never exposing private `User` account fields).
6. A rejected `ManagerApplication` triggers a **30-day** cooldown before the user can reapply; Version 1 does not support self-service manager application cancellation (`PENDING | APPROVED | REJECTED` only).
7. Club creation requires an `APPROVED` `ManagerApplication`, unique `Club(name, district)`, and no existing active `ClubMembership` for the creator. Operational club profile fields are directly editable by the active `MANAGER`; `name` and `district` are locked after creation in MVP. Only the active `MANAGER` may deactivate a club (`status = INACTIVE`) when zero active `PLAYER`s remain, closing the manager's membership (`LEFT`), cancelling pending invites/requests/transfers, and reserving `(name, district)`.
8. A user can have at most one active `ClubMembership` across all clubs; each club must have **exactly one active manager** (`ClubMembership.role = MANAGER`).
9. `ClubInvitation` (manager-initiated, 7-day expiry, max 1 pending per club/user) and `ClubJoinRequest` (player-initiated, 7-day rejection cooldown, cancellable with no cooldown) are separate workflows; neither creates a membership until accepted/approved inside a transaction.
10. Membership history (`ACTIVE`, `LEFT`, `REMOVED`) must be preserved; rejoining creates a new `ClubMembership` record, and a player whose latest membership in a club is `REMOVED` can return only via manager `ClubInvitation`.
11. Manager transfer (`ClubManagerTransfer`) requires the proposed new manager to be an active `PLAYER` in the same club, no `UserBlock` between participants in either direction, and explicit acceptance within 7 days; upon acceptance, the previous manager becomes a `PLAYER` and the new manager becomes `MANAGER` automatically in one transaction.
12. Directional `UserBlock` relationships restrict DMs, discovery, profile viewing (with minimal identifying fields in the blocker's own blocked-users list only), notifications, invitations, blocked-manager join requests, and manager transfers via backend authorization while preserving existing `ClubMembership` records and staying completely separate from administrative `User.status = BLOCKED` suspension.

## 8. Main Workflow Summary

The following diagrams summarize the important Week 1 workflows.

### 8.1 Registration and Redis OTP Verification

```mermaid
flowchart TD
    A[Guest opens registration] --> B[Enter email and password]
    B --> C{Valid and email available?}
    C -- No --> D[Display validation error]
    D --> B
    C -- Yes --> E[Hash password with Argon2id]
    E --> F[Create PENDING_VERIFICATION User in PostgreSQL]
    F --> G[Store hashed OTP with TTL and attempt limit in Redis]
    G --> H[Send OTP email outside DB transaction]
    H --> I[User enters OTP]
    I --> J{Valid, unexpired, within attempt limit?}
    J -- No --> K[Increment attempts or resend after cooldown]
    K --> I
    J -- Yes --> L[Activate User in PostgreSQL and consume OTP in Redis]
    L --> M[Verification complete]
```

### 8.2 Manager Application, 30-Day Cooldown and Club Creation

```mermaid
flowchart TD
    A[Authenticated user] --> B{Eligible and past 30-day cooldown?}
    B -- No --> C[Reject application]
    B -- Yes --> D[Submit ManagerApplication + proof document]
    D --> E[Application PENDING]
    E --> F[Admin reviews application]
    F --> G{Approved?}
    G -- No --> H[Application REJECTED - 30-day cooldown starts]
    G -- Yes --> I[Application APPROVED]
    I --> J{Unique name + district and no active membership?}
    J -- No --> K[Reject club creation]
    J -- Yes --> L[Transaction: create Club + MANAGER membership + link application]
```

### 8.3 Separate Club Invitation and Join Request Workflows

```mermaid
flowchart TD
    subgraph Club Invitation
        I1[Manager invites eligible user] --> I2[ClubInvitation PENDING]
        I2 --> I3{User response}
        I3 -- Decline / Expire --> I4[No membership created]
        I3 -- Accept --> I5{No active membership?}
        I5 -- No --> I6[Reject acceptance]
        I5 -- Yes --> I7[Transaction: ACCEPTED + PLAYER ClubMembership]
    end

    subgraph Club Join Request
        J1[User without active club submits request] --> J2[ClubJoinRequest PENDING]
        J2 --> J3{Manager decision}
        J3 -- Reject --> J4[Request REJECTED]
        J3 -- Approve --> J5{User still has no active membership?}
        J5 -- No --> J6[Reject approval]
        J5 -- Yes --> J7[Transaction: APPROVED + PLAYER ClubMembership]
    end
```

### 8.4 Club Manager Transfer

```mermaid
flowchart TD
    A[Current active MANAGER requests transfer] --> B{Target is active PLAYER in same club?}
    B -- No --> C[Reject transfer request]
    B -- Yes --> D[ClubManagerTransfer PENDING - 7d expiry]
    D --> E{Proposed player accepts within 7 days?}
    E -- Reject / Cancel / Expire --> F[Memberships unchanged]
    E -- Accept --> G[Transaction: previous MANAGER to PLAYER, new manager to MANAGER, status ACCEPTED]
```

---

## 9. Pre-Production Policy Verification

All six core Week 1 design decisions, account verification rules, club `(name, district)` reservation (`INACTIVE` reserves identity until permanent deletion), and object-storage provider selections (**AWS S3** with separate development, staging, and production buckets) have been resolved. Prior to production launch, validate the proposed operational retention defaults against applicable legal and business requirements:

- **90-day** post-resolution deletion of `ManagerApplication` proof files from object storage (absent active dispute/legal hold).
- **30-day** grace period for user-requested account erasure (login blocked with clear request status during grace period) before anonymizing/erasing eligible personal data while retaining documented operational, security, financial, or legal exception records.
- **30-day** Loki centralized log retention in staging and production (restricted to authorized administrators).

## 10. Future Module Dependencies

Some Week 1 operations will affect modules developed later:

- When a player leaves (`LEFT`) or is removed (`REMOVED`) from a club, their access to that club's group chat must be revoked immediately while preserving existing club chat messages.
- Membership history (`ClubMembership`) must remain available for future club-related features.
- Directional `UserBlock` relationships must be enforced by backend authorization in future direct messaging and notifications.

These behaviours will be integrated progressively in later modules without altering Week 1 boundaries.

## 11. Document Status

**Document Status:** Approved