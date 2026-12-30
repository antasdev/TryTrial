# TryTrial – Database Design

## 1. Introduction

This document describes the Week 1 database design for TryTrial, a football-focused platform initially targeting Kerala, India.

The database uses **PostgreSQL** as the relational database and **Prisma ORM** for database access, schema management and migrations. **Redis** is used for temporary email OTP data, including expiry and attempt management.

The design follows relational database principles, including normalization, primary keys, foreign keys, unique constraints, indexes and transactional updates.

The initial database design focuses on these Week 1 modules:

1. Authentication and User Management
2. Player Profiles and Discovery
3. Club Management

Social media, AI opportunity discovery, chat, live streaming and payments will be designed separately in later stages.

## 2. Database Design Objectives

The database should:

- Maintain data consistency and integrity.
- Avoid unnecessary duplication.
- Support relationships between users, player profiles and clubs.
- Enforce important business rules through database constraints where possible.
- Support efficient player discovery and search.
- Maintain club membership history.
- Keep account suspension separate from user-to-user blocking.
- Store file references and metadata rather than large files directly in PostgreSQL.
- Support future modules without unnecessary complexity.

## 3. Database Technology

| Component | Technology |
|---|---|
| Primary database | PostgreSQL |
| ORM | Prisma |
| Database design | Relational database |
| Primary identifiers | UUID |
| Schema management | Prisma Schema |
| Migrations | Prisma Migrate |
| Database hosting | Neon |
| Temporary OTP storage | Redis |

## 4. Database Entities

### 4.1 User

Stores account and authentication information.

| Field | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| email | VARCHAR(255) | Unique email address |
| password_hash | VARCHAR(255) | Argon2id password hash |
| role | ENUM | USER or ADMIN |
| status | ENUM | PENDING_VERIFICATION, ACTIVE, INACTIVE, BLOCKED |
| email_verified_at | TIMESTAMP, nullable | Email verification time (`NULL` until verified) |
| created_at | TIMESTAMP | Account creation time |
| updated_at | TIMESTAMP | Last update time |
| blocked_at | TIMESTAMP, nullable | Time an administrator suspended the account |
| blocked_by | UUID, nullable | Admin user who suspended the account |
| erasure_requested_at | TIMESTAMP, nullable | When the user requested account erasure |
| erasure_scheduled_at | TIMESTAMP, nullable | When the 30-day grace period ends and erasure becomes eligible |
| erasure_cancelled_at | TIMESTAMP, nullable | When the user cancelled the erasure request |
| erasure_completed_at | TIMESTAMP, nullable | When the erasure/anonymization process completed |

**Rules:**

- Email must be unique.
- Passwords must be stored as Argon2id hashes.
- New registrations receive the `USER` role and `PENDING_VERIFICATION` status by default.
- Account verification state combines `User.status` (`PENDING_VERIFICATION` -> `ACTIVE`) with the nullable `email_verified_at` audit timestamp (`NULL` until verified, preserved on subsequent `INACTIVE` or `BLOCKED` transitions).
- `ADMIN` is a platform-level role.
- Club manager permissions are determined by the user's active club membership, not by a global role.
- Account suspension (`User.status = BLOCKED`) is an administrative action. It is separate from a user blocking another user.
- A blocked/suspended account must not be treated as a user-to-user block relationship.
- Account erasure lifecycle (30-day grace period):
  - On request: set `status = INACTIVE`, `erasure_requested_at = now`, `erasure_scheduled_at = now + 30 days`, and `erasure_cancelled_at = NULL`. Normal login is blocked while pending.
  - On cancellation during the grace period: set `erasure_cancelled_at = now`, clear `erasure_scheduled_at = NULL`, and restore `status = ACTIVE` only if `email_verified_at` is set and the account is not administratively `BLOCKED`.
  - On completion after `erasure_scheduled_at`: anonymize/erase eligible PII on `User`, `UserProfile` and `PlayerProfile`, keep `status = INACTIVE`, set `erasure_completed_at = now`, and preserve only records required for operational, security, financial or legal retention reasons (`ClubMembership` history, `ManagerApplication` audit/cooldown records, `ClubManagerTransfer` history, and moderation metadata).
- User accounts use soft deactivation/anonymization rather than hard deletion so historical `ClubMembership`, `ManagerApplication` and `ClubManagerTransfer` foreign keys remain intact.

### 4.2 UserProfile

Stores general profile information separately from authentication data.

| Field | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| user_id | UUID | Unique foreign key referencing User |
| user_name | VARCHAR(50) | Unique username |
| display_name | VARCHAR(100) | Public display name |
| phone_no | VARCHAR(20), nullable | Contact number |
| date_of_birth | DATE, nullable | Date of birth |
| profile_image | TEXT, nullable | Profile image storage reference |
| bio | TEXT, nullable | User biography |
| location | VARCHAR(150), nullable | User location |
| show_online_status | BOOLEAN | Online-status visibility preference |
| last_seen_at | TIMESTAMP, nullable | Last seen time |
| created_at | TIMESTAMP | Creation time |
| updated_at | TIMESTAMP | Last update time |

**Rules:**

- Each user has one general profile.
- A username must be unique.
- Profile information is separate from authentication credentials.
- The database stores the image reference, not the actual image file.
- Online-status visibility is a user preference.

### 4.3 PlayerProfile

Stores optional football-specific information about a player.

| Field | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| user_id | UUID | Unique foreign key referencing User |
| experience_years | INTEGER, nullable | Playing experience (`>= 0` enforced in PostgreSQL) |
| district | ENUM (`KeralaDistrict`), nullable | Player's district (fixed 14 Kerala districts) |
| is_discoverable | BOOLEAN | Whether the player appears in player discovery |
| created_at | TIMESTAMP | Creation time |
| updated_at | TIMESTAMP | Last update time |

**Rules:**

- A user can have one player profile (`is_discoverable` defaults to `true`).
- Creating a player profile is optional during registration.
- A user can create or complete a football profile after registration.
- A user can opt out of player discovery (`is_discoverable = false`). When `is_discoverable = false`:
  - The player must not appear in discovery or search results.
  - Only the profile owner (`self`) and authorized active members of the same club (`ClubMembership.status = ACTIVE`) may access the player's football profile directly; unauthorized requests must return `404 Not Found`.
  - Active club membership grants access only to permitted football-profile information—never private `User` account fields (`email`, `password_hash`, `phone_no`, etc.).
  - When the player leaves (`LEFT`) or is removed (`REMOVED`), former teammates and the manager immediately lose direct access to the non-discoverable football profile.
- Current club membership is represented by the active ClubMembership record. Do not maintain a separate `current_club_id` on PlayerProfile, because that would duplicate membership data.
- Player search can use profile district, positions, skills and experience.

### 4.4 Position

Stores available football playing positions.

| Field | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| name | VARCHAR(100) | Unique position name |
| code | VARCHAR(20) | Unique short position code |

**Approved Initial Position Catalog:**

| Name | Code | Group |
|---|---|---|
| `Goalkeeper` | `GK` | Goalkeeper |
| `Center Back` | `CB` | Defender |
| `Left Back` | `LB` | Defender |
| `Right Back` | `RB` | Defender |
| `Wing Back` | `WB` | Defender |
| `Defensive Midfielder` | `CDM` | Midfielder |
| `Central Midfielder` | `CM` | Midfielder |
| `Attacking Midfielder` | `CAM` | Midfielder |
| `Left Winger` | `LW` | Forward |
| `Right Winger` | `RW` | Forward |
| `Striker` | `ST` | Forward |

### 4.5 PlayerPosition

Connects player profiles with their playing positions.

| Field | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| player_profile_id | UUID | Foreign key referencing PlayerProfile |
| position_id | UUID | Foreign key referencing Position |
| is_primary | BOOLEAN | Whether this is the player's primary position |

**Rules:**

- A player can have multiple positions.
- A player should have no more than one primary position (enforced in PostgreSQL via partial unique index `player_positions_one_primary_per_player_idx` where `is_primary = true`).
- A player-position combination must not be duplicated.

### 4.6 Skill

Stores football skills that can be associated with players.

| Field | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| name | VARCHAR(100) | Unique skill name |

**Approved Initial Skill Catalog (18 skills, stored without category columns):**

`First Touch`, `Dribbling`, `Short Passing`, `Long Passing`, `Crossing`, `Finishing`, `Set Pieces`, `Tackling`, `Interceptions`, `Heading`, `Shot Stopping`, `Distribution`, `Positioning`, `Vision`, `Pressing`, `Pace`, `Stamina`, `Physical Strength`.

#### Catalog Seeding (`seed:catalog`)

Populate or refresh the `positions` and `skills` catalogs idempotently using:

```bash
npm run seed:catalog
```

- Catalog seeding is separate from initial admin seeding (`npm run seed:admin`).
- Executes inside a single PostgreSQL transaction using `Position.code` and `Skill.name` upserts (`onDelete: Restrict` foreign keys and existing UUIDs are preserved; rows are never deleted or recreated).
- Loads environment configuration using the active `NODE_ENV` (`.env.development` in development, `.env` in production, or explicit `DOTENV_CONFIG_PATH`).

### 4.7 PlayerSkill

Connects player profiles with skills.

| Field | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| player_profile_id | UUID | Foreign key referencing PlayerProfile |
| skill_id | UUID | Foreign key referencing Skill |

**Rule:** A player-skill combination must not be duplicated.

### 4.8 ManagerApplication

Stores applications submitted by users who want approval to become a club manager.

| Field | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| user_id | UUID | Applicant foreign key referencing User |
| reason | TEXT, nullable | Reason for applying |
| proof_document_url | TEXT | Supporting document storage reference |
| proposed_club_name | VARCHAR(150) | Proposed club name |
| proposed_description | TEXT, nullable | Proposed club description |
| proposed_location | VARCHAR(150) | Proposed club location |
| proposed_district | VARCHAR(100) | Proposed club district |
| proposed_contact_email | VARCHAR(255), nullable | Proposed club contact email |
| proposed_contact_phone | VARCHAR(20), nullable | Proposed club contact phone |
| proposed_logo_url | TEXT, nullable | Proposed club logo reference |
| proposed_cover_image_url | TEXT, nullable | Proposed club cover image reference |
| status | ENUM | PENDING, APPROVED, REJECTED |
| reviewed_by | UUID, nullable | Admin user who reviewed the application |
| reviewed_at | TIMESTAMP, nullable | Review time |
| rejection_reason | TEXT, nullable | Reason for rejection |
| club_id | UUID, nullable | Club created from the approved application |
| created_at | TIMESTAMP | Application time |
| updated_at | TIMESTAMP | Last update time |

**Rules:**

- Only registered users can apply.
- Supporting proof must be submitted.
- Admin approval is required before the applicant can create/manage a club.
- An application must be reviewed by an admin.
- A user must not manage more than one club.
- A rejected applicant must wait **30 days** before submitting another manager application.
- The 30-day cooldown applies after rejection.
- An approved application can be linked to the club created from it.

### 4.9 Club

Stores club information.

| Field | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| name | VARCHAR(150) | Club name |
| description | TEXT, nullable | Club description |
| logo_url | TEXT, nullable | Club logo storage reference |
| cover_image_url | TEXT, nullable | Club cover image storage reference |
| location | VARCHAR(150) | Club location |
| district | VARCHAR(100) | Club district |
| contact_email | VARCHAR(255), nullable | Club contact email |
| contact_phone | VARCHAR(20), nullable | Club contact phone |
| created_by | UUID | User who created the club |
| status | ENUM | ACTIVE, INACTIVE, SUSPENDED |
| created_at | TIMESTAMP | Creation time |
| updated_at | TIMESTAMP | Last update time |

**Rules:**

- A club must be created by a user with an approved manager application.
- Each club must have exactly one active manager membership.
- A user can manage only one club at a time.
- The active manager is represented by a ClubMembership record with `role = MANAGER` and `status = ACTIVE`.
- Do not store a second `manager_user_id` field on Club; the active manager membership is the source of truth.
- Club names can repeat in different districts.
- The combination of club name and district must be unique.
- In Week 1 MVP, the active `MANAGER` can directly edit operational club profile fields (`description`, `location`, `contact_email`, `contact_phone`, `logo_url`, `cover_image_url`), while `name` and `district` are locked after creation (exceptional changes require `ADMIN` intervention) so no separate club-edit-request table is needed.
- Clubs with membership or transfer history are deactivated (`INACTIVE` or `SUSPENDED`) rather than hard-deleted.
- The `(name, district)` combination remains reserved for as long as the `Club` record exists, including when `status = INACTIVE` or `SUSPENDED`. `INACTIVE` does not mean permanent deletion; `(name, district)` may be released only after permanent deletion once applicable retention requirements are satisfied.
- Club manager changes must be performed through the manager-transfer workflow.

### 4.10 ClubMembership

Stores current and historical club membership information.

| Field | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| club_id | UUID | Foreign key referencing Club |
| user_id | UUID | Foreign key referencing User |
| role | ENUM | MANAGER, PLAYER |
| status | ENUM | ACTIVE, LEFT, REMOVED |
| joined_at | TIMESTAMP | Membership start time |
| left_at | TIMESTAMP, nullable | Membership end time |
| removed_by | UUID, nullable | User/manager who removed the member |
| removal_reason | TEXT, nullable | Reason for removal |
| created_at | TIMESTAMP | Record creation time |
| updated_at | TIMESTAMP | Last update time |

**Rules:**

- A user can belong to only one club at a time.
- A club can have multiple players.
- Each club must have exactly one active manager.
- A manager must also have an active membership in the managed club.
- Membership history must be retained.
- When a user leaves or is removed, update the existing membership status and end time; do not delete the record.
- If the same user joins the club again later, create a new membership record.
- Leaving or removal must revoke access to club features and club chat immediately.
- A manager transfer changes the relevant membership roles while preserving the membership records.

### 4.11 ClubInvitation

Stores invitations sent by club managers to users.

| Field | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| club_id | UUID | Foreign key referencing Club |
| invited_user_id | UUID | Invited user foreign key |
| invited_by | UUID | Manager who sent the invitation |
| status | ENUM | PENDING, ACCEPTED, DECLINED, CANCELLED, EXPIRED |
| expires_at | TIMESTAMP | Invitation expiry |
| responded_at | TIMESTAMP, nullable | Response time |
| created_at | TIMESTAMP | Invitation creation time |
| updated_at | TIMESTAMP | Last update time |

**Rules:**

- Only the club manager can invite players.
- An invitation expires after **7 days** (`expires_at = created_at + 7 days`).
- At most **one `PENDING` invitation** may exist for the same `(club_id, invited_user_id)` at any time; a manager may cancel (`CANCELLED`) a pending invitation.
- An invitation must be accepted before membership is created.
- A user must not have multiple active club memberships.
- Only pending, unexpired invitations can be accepted or declined.
- Invitations are blocked if a directional `UserBlock` exists between the manager and the target user.
- Invitation history should be retained.
- A removed player can only be invited again by the club manager.
- Invitation acceptance and membership creation must happen in one database transaction.

### 4.12 ClubJoinRequest

Stores requests submitted by users who want to join a club.

| Field | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| club_id | UUID | Foreign key referencing Club |
| user_id | UUID | User who submitted the request |
| status | ENUM | PENDING, APPROVED, REJECTED, CANCELLED |
| reviewed_by | UUID, nullable | Club manager who reviewed the request |
| created_at | TIMESTAMP | Request creation time |
| reviewed_at | TIMESTAMP, nullable | Review time |
| eligible_to_request_at | TIMESTAMP, nullable | Earliest time the user can submit another request, if applicable |

**Rules:**

- Registered users with no active club membership can request to join a club.
- A club manager can approve or reject requests for their club.
- Only pending requests can be approved, rejected or cancelled.
- A requesting user can cancel (`CANCELLED`) their own pending join request at any time with no cooldown.
- After a request is `REJECTED`, a **7-day cooldown** applies before the user can submit another join request to the same club (`eligible_to_request_at = reviewed_at + 7 days`).
- A user whose latest `ClubMembership` in that club has `status = REMOVED` cannot submit a `ClubJoinRequest` to that club and can return only via a manager-initiated `ClubInvitation` (users whose latest membership ended with `LEFT` may submit a join request).
- An approved request creates an active ClubMembership record with the PLAYER role.
- A user cannot have multiple active club memberships.
- Request history should be retained.
- Cancelled and rejected requests must not create memberships.
- A user must not create duplicate pending requests for the same club.
- Requests are disallowed if a directional `UserBlock` exists between the requester and the club's active manager.
- The system must recheck active membership before approving a request.

### 4.13 ClubManagerTransfer

Stores requests to transfer manager responsibility from the current manager to an existing active `PLAYER` in the same club. Under the MVP workflow, the current manager initiates the request, the proposed player accepts or rejects it within 7 days, and acceptance completes the transfer automatically in a single transaction (no separate admin approval step).

| Field | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| club_id | UUID | Foreign key referencing Club |
| current_manager_id | UUID | Current manager user reference |
| new_manager_id | UUID | Proposed new manager user reference |
| status | ENUM | PENDING, ACCEPTED, REJECTED, CANCELLED, EXPIRED |
| requested_at | TIMESTAMP | Transfer request time |
| expires_at | TIMESTAMP | Request expiry time (`requested_at + 7 days`) |
| responded_at | TIMESTAMP, nullable | Time the proposed new manager accepted or rejected |
| completed_at | TIMESTAMP, nullable | Transfer completion time |

**Rules:**

- Only the current active `MANAGER` of the club can initiate or cancel (`CANCELLED`) a transfer request.
- The new manager must already be an active `PLAYER` member of the same club (`ClubMembership.role = PLAYER`, `status = ACTIVE`).
- The new manager must not manage another club.
- A manager transfer must not proceed (cannot be requested or accepted) if either participant has blocked the other via `UserBlock` (`current_manager -> new_manager` or `new_manager -> current_manager`). Once the block is removed, the transfer may proceed if all other eligibility criteria are met.
- The proposed new manager must explicitly accept (`ACCEPTED`) before the transfer completes; if they reject (`REJECTED`) or the 7-day window expires (`EXPIRED`), memberships remain unchanged.
- A transfer must not result in more than one active manager for the club.
- On acceptance, within one PostgreSQL transaction, update the previous manager's membership role to `PLAYER`, update the new manager's membership role to `MANAGER`, and set `status = ACCEPTED`, `responded_at = now` and `completed_at = now`.
- The club must always have exactly one active manager.
- Only one `PENDING` manager-transfer request may exist for a club at a time.

### 4.14 UserBlock

Stores user-to-user blocking relationships. This is separate from administrative account suspension.

| Field | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| blocker_user_id | UUID | User who blocks another user |
| blocked_user_id | UUID | User being blocked |
| blocked_at | TIMESTAMP | Time the block was created |

**Rules:**

- A user cannot block themselves.
- The same blocker/blocked user pair must not be duplicated.
- Blocking is directional: A blocking B does not automatically create a block from B to A, nor does it suspend B's account (`User.status` remains unchanged).
- Backend authorization must enforce interaction restrictions when a `UserBlock` exists:
  - 1-to-1 direct messaging (future chat module) and user-to-user notifications between A and B are blocked in both directions.
  - Player discovery and search mutually exclude A and B from each other's results.
  - B cannot view A's user/player profile, and club invitations (`ClubInvitation`) between A and B, join requests (`ClubJoinRequest`) to a club actively managed by the blocked/blocking counterpart, and manager transfers (`ClubManagerTransfer`) between A and B are disallowed.
  - Through the blocker's own blocked-users list, blocker A can view only minimal identifying fields (`blockId`, `blockedUserId`, `userName`, `displayName`, `profileImageUrl`, `blockedAt`) needed to identify and unblock B, without exposing unnecessary profile details or restoring general profile access.
  - Existing `ClubMembership` records and unrelated public `Club` information remain unaffected.
- Removing a block deletes only that `UserBlock` relationship; it does not change administrative account suspension status.

### 4.15 Email OTP Storage (Redis)

Email verification OTP data is stored exclusively in **Redis**, never in a PostgreSQL table.

The Redis verification record stores:

| Data | Description |
|---|---|
| Key (`otp:email_verify:<userId>`) | Identifies the account being verified |
| `otp_hash` | Keyed HMAC-SHA256 hash of the 6-digit OTP; never store plain OTPs |
| `expires_at` / Redis TTL | **10 minutes** (600 seconds) |
| `attempts` | Failed verification counter (max **5 attempts**) |
| `cooldown_until` | **60-second** resend cooldown timestamp |
| `consumed` | Prevents reuse after successful verification |
| Resend limit key (`otp:email_verify:resend:<userId>`) | Tracks resend count (max **5 resends per hour**, 3,600s TTL) |
| Verification-status token (`auth:verify_status:<tokenHash>`) | Stores hashed, single-use, short-lived verification-status token issued at registration (prevents email-enumeration lookups by email) |

**Rules:**

- OTPs are **6-digit** numeric codes generated with a cryptographically secure PRNG.
- OTP values must never be stored as plain text; store `otp_hash` using HMAC-SHA256 with a server secret.
- Unauthenticated verification-status lookups by raw email address are forbidden; verification status checks must validate a short-lived, single-use hashed token stored in Redis (and never passed in URLs or query strings).
- Redis TTL expires OTP data automatically after **10 minutes**.
- Verification allows up to **5 incorrect attempts**, after which the current OTP is invalidated and a new OTP must be requested after the cooldown.
- Resend requests enforce a **60-second** cooldown and a maximum of **5 resends per hour** per user.
- Atomic Redis check-and-consume logic prevents OTP reuse and race conditions under concurrent verification requests.
- Successful OTP verification activates the `User` in PostgreSQL (`status = ACTIVE`, `email_verified_at = now`) and consumes/invalidates the OTP in Redis.
- Email delivery runs outside PostgreSQL transactions; if synchronous email dispatch fails, the `User` remains `PENDING_VERIFICATION` and the resend cooldown is not penalized so the user can retry safely.

### 4.16 Refresh Token and Session Revocation Storage (Redis)

JWT refresh sessions and immediate account-revocation markers are stored in **Redis** (avoiding an extra PostgreSQL session table for MVP):

| Data | Description |
|---|---|
| Refresh session key (`auth:refresh:<userId>:<familyId>`) | Stores hashed refresh token (`token_hash`), token family status (`ACTIVE`/`REVOKED`) and **7-day** TTL |
| User session family index (`auth:user_families:<userId>`) | Redis `SET` indexing active `familyId`s for the user so all sessions can be revoked atomically without wildcard `KEYS`/`SCAN` deletion |
| Revocation key (`auth:revoked_user:<userId>`) | Set when an `ADMIN` suspends (`BLOCKED`), a user deactivates (`INACTIVE`), or an erasure request begins (TTL >= access token lifetime of **15 minutes**) |
| Scoped erasure-action token (`auth:erasure_action:<tokenHash>`) | Short-lived hashed token enabling status check and cancellation during the 30-day erasure grace period while normal login is blocked |

**Rules:**

- Refresh tokens are stored only as cryptographic hashes in Redis and delivered to clients via `HttpOnly; Secure; SameSite=Lax` cookies.
- Refresh token rotation issues a new refresh token on each refresh and invalidates the prior token in the family; reuse of an invalidated token revokes the entire token family.
- When an account becomes `BLOCKED` or `INACTIVE`, all Redis refresh sessions for the user are deleted and `auth:revoked_user:<userId>` is set so active access tokens lose access immediately.

## 5. Entity Relationships

| Relationship | Type |
|---|---|
| User – UserProfile | One-to-One |
| User – User (as suspending admin via `blocked_by`) | One-to-Many (self-referencing, optional) |
| User – PlayerProfile | One-to-One, optional |
| PlayerProfile – PlayerPosition | One-to-Many |
| Position – PlayerPosition | One-to-Many |
| PlayerProfile – PlayerSkill | One-to-Many |
| Skill – PlayerSkill | One-to-Many |
| User – ManagerApplication | One-to-Many |
| User – ManagerApplication (as reviewing admin via `reviewed_by`) | One-to-Many (optional) |
| User – Club (as creator) | One-to-Many |
| Club – ClubMembership | One-to-Many |
| User – ClubMembership | One-to-Many |
| Club – ClubInvitation | One-to-Many |
| User – ClubInvitation (as invitee) | One-to-Many |
| User – ClubInvitation (as inviter) | One-to-Many |
| Club – ClubJoinRequest | One-to-Many |
| User – ClubJoinRequest | One-to-Many |
| Club – ClubManagerTransfer | One-to-Many |
| User – ClubManagerTransfer (as current manager) | One-to-Many |
| User – ClubManagerTransfer (as proposed manager) | One-to-Many |
| User – UserBlock (as blocker) | One-to-Many |
| User – UserBlock (as blocked user) | One-to-Many |

A user may have multiple historical membership records, but only one active club membership at a time. OTP records are stored in Redis and therefore are not part of the PostgreSQL ER diagram.

## 6. ER Diagram

The following diagram represents the proposed Week 1 PostgreSQL database structure. Redis OTP data is intentionally excluded.

```mermaid
erDiagram
    USER ||--|| USER_PROFILE : has
    USER ||--o| PLAYER_PROFILE : has
    USER ||--o{ MANAGER_APPLICATION : submits
    USER ||--o{ CLUB : creates
    USER ||--o{ CLUB_MEMBERSHIP : has
    USER ||--o{ CLUB_INVITATION : receives
    USER ||--o{ CLUB_INVITATION : sends
    USER ||--o{ CLUB_JOIN_REQUEST : submits
    USER ||--o{ CLUB_MANAGER_TRANSFER : current_manager
    USER ||--o{ CLUB_MANAGER_TRANSFER : proposed_manager
    USER ||--o{ USER_BLOCK : blocks
    USER ||--o{ USER_BLOCK : blocked_by
    USER ||--o{ USER : suspends
    USER ||--o{ MANAGER_APPLICATION : reviews

    PLAYER_PROFILE ||--o{ PLAYER_POSITION : has
    POSITION ||--o{ PLAYER_POSITION : assigned
    PLAYER_PROFILE ||--o{ PLAYER_SKILL : has
    SKILL ||--o{ PLAYER_SKILL : assigned

    CLUB ||--o{ CLUB_MEMBERSHIP : contains
    CLUB ||--o{ CLUB_INVITATION : sends
    CLUB ||--o{ CLUB_JOIN_REQUEST : receives
    CLUB ||--o{ CLUB_MANAGER_TRANSFER : has
    CLUB ||--o{ MANAGER_APPLICATION : created_from

    USER {
        uuid id PK
        string email UK
        string password_hash
        string role
        string status
        datetime email_verified_at
        datetime blocked_at
        uuid blocked_by FK
        datetime erasure_requested_at
        datetime erasure_scheduled_at
        datetime erasure_cancelled_at
        datetime erasure_completed_at
        datetime created_at
        datetime updated_at
    }

    USER_PROFILE {
        uuid id PK
        uuid user_id FK,UK
        string user_name UK
        string display_name
        string phone_no
        date date_of_birth
        string profile_image
        string bio
        string location
        boolean show_online_status
        datetime last_seen_at
    }

    PLAYER_PROFILE {
        uuid id PK
        uuid user_id FK,UK
        int experience_years
        string district
        boolean is_discoverable
    }

    POSITION {
        uuid id PK
        string name
        string code
    }

    PLAYER_POSITION {
        uuid id PK
        uuid player_profile_id FK
        uuid position_id FK
        boolean is_primary
    }

    SKILL {
        uuid id PK
        string name
    }

    PLAYER_SKILL {
        uuid id PK
        uuid player_profile_id FK
        uuid skill_id FK
    }

    MANAGER_APPLICATION {
        uuid id PK
        uuid user_id FK
        string proposed_club_name
        string proposed_district
        string proof_document_url
        string status
        uuid reviewed_by FK
        uuid club_id FK
        datetime reviewed_at
        string rejection_reason
        datetime created_at
    }

    CLUB {
        uuid id PK
        string name
        string description
        string logo_url
        string cover_image_url
        string location
        string district
        string contact_email
        string contact_phone
        uuid created_by FK
        string status
    }

    CLUB_MEMBERSHIP {
        uuid id PK
        uuid club_id FK
        uuid user_id FK
        string role
        string status
        datetime joined_at
        datetime left_at
        uuid removed_by FK
    }

    CLUB_INVITATION {
        uuid id PK
        uuid club_id FK
        uuid invited_user_id FK
        uuid invited_by FK
        string status
        datetime expires_at
        datetime responded_at
    }

    CLUB_JOIN_REQUEST {
        uuid id PK
        uuid club_id FK
        uuid user_id FK
        string status
        uuid reviewed_by FK
        datetime created_at
        datetime reviewed_at
        datetime eligible_to_request_at
    }

    CLUB_MANAGER_TRANSFER {
        uuid id PK
        uuid club_id FK
        uuid current_manager_id FK
        uuid new_manager_id FK
        string status
        datetime requested_at
        datetime expires_at
        datetime responded_at
        datetime completed_at
    }

    USER_BLOCK {
        uuid id PK
        uuid blocker_user_id FK
        uuid blocked_user_id FK
        datetime blocked_at
    }
```

## 7. Important Database Constraints

The database should enforce the following rules wherever possible.

### 7.1 Unique constraints

- `User.email` must be unique.
- `UserProfile.user_name` must be unique.
- `UserProfile.user_id` must be unique.
- `PlayerProfile.user_id` must be unique.
- `Club(name, district)` must be unique as a composite constraint (`clubs_name_district_key`).
- A player-position combination must not be duplicated.
- A player-skill combination must not be duplicated.
- `UserBlock(blocker_user_id, blocked_user_id)` must be unique.
- A user must not have duplicate `PENDING` manager applications (`manager_applications_one_pending_per_user_idx` partial unique index where `status = 'PENDING'`).
- A `club_id` linked on `ManagerApplication` must be unique (`manager_applications_one_club_per_application_idx` partial unique index where `club_id IS NOT NULL`).
- A user must not have duplicate `PENDING` join requests for the same club (`club_join_requests_one_pending_per_club_user_idx` partial unique index where `status = 'PENDING'`).
- A club must not send duplicate `PENDING` invitations to the same user (`club_invitations_one_pending_per_club_user_idx` partial unique index on `(club_id, invited_user_id)` where `status = 'PENDING'`).
- A club must not have more than one `PENDING` manager transfer (`club_manager_transfers_one_pending_per_club_idx` partial unique index on `club_id` where `status = 'PENDING'`).

### 7.2 Active membership constraints

- A user must have no more than one active club membership across all clubs (`club_memberships_one_active_per_user_idx` partial unique index on `user_id` where `status = 'ACTIVE'`).
- A club must have no more than one active manager membership (`club_memberships_one_active_manager_per_club_idx` partial unique index on `club_id` where `role = 'MANAGER' AND status = 'ACTIVE'`).
- Each club must have exactly one active manager as a business invariant.
- A manager must also have an active membership in the managed club.
- Historical membership rows must be retained (`LEFT`, `REMOVED`).

These partial unique indexes are implemented in the custom Prisma migration SQL (`20261230034218_add_module3_club_management`) alongside `CHECK` constraints (`club_invitations_no_self_invite_chk`, `club_invitations_expires_after_created_chk`, `club_manager_transfers_no_self_transfer_chk`, `club_manager_transfers_expires_after_requested_chk`). The “exactly one active manager” rule also requires transactional application logic (coming in Phases 3C–3E) because a normal unique index cannot guarantee that every active club always has a manager.

### 7.3 Other integrity rules

- Use foreign keys to maintain valid relationships (`ON DELETE RESTRICT` on `User`/`Club` ownership and membership history references; `ON DELETE SET NULL` on nullable reviewer/remover audit references `reviewed_by` and `removed_by`).
- Prevent a user from blocking themselves.
- Ensure manager applications are reviewed by an admin.
- Ensure join requests are reviewed only by the manager of the relevant club.
- Ensure invitations are sent by the manager of the relevant club.
- Ensure a manager transfer's proposed manager is an active player in that club.
- Use appropriate `ON DELETE` behaviour.
- Avoid deleting users, clubs or membership history when historical records need to be retained.
- Use transactions for club creation, invitation acceptance, join-request approval and manager transfer.

## 8. Indexing Strategy

Indexes should support frequently used queries.

| Table | Index | Purpose |
|---|---|---|
| User | email | Login lookup |
| User | status | Account-status filtering |
| User | role, status | Admin user listing and role/status filtering |
| User | created_at | Admin user listing chronological ordering |
| UserProfile | user_name | Username lookup |
| PlayerProfile | district | District-based discovery |
| PlayerProfile | is_discoverable | Filter discoverable players |
| PlayerProfile | is_discoverable, district | Discoverable player filtering by district |
| PlayerProfile | is_discoverable, experience_years | Discoverable player filtering by experience |
| PlayerPosition | player_profile_id (partial: `is_primary = true`) | Enforce at most one primary position per player |
| PlayerPosition | position_id | Search by position |
| PlayerSkill | skill_id | Search by skill |
| ManagerApplication | user_id, status | Applicant history and status |
| ManagerApplication | status, created_at | Admin pending application list |
| ManagerApplication | user_id (partial: `status = 'PENDING'`) | Enforce at most one pending application per user |
| ManagerApplication | club_id (partial: `club_id IS NOT NULL`) | Enforce one-to-one link when `club_id` is populated |
| Club | district | Club discovery |
| Club | status, district | Active club filtering by district |
| Club | created_by | Creator reference lookup |
| Club | name, district | Club name and district lookup; also enforce composite uniqueness |
| ClubMembership | user_id, status | Active membership lookup |
| ClubMembership | club_id, status | Club member listing |
| ClubMembership | user_id (partial: `status = 'ACTIVE'`) | Enforce at most one active club membership per user |
| ClubMembership | club_id (partial: `role = 'MANAGER' AND status = 'ACTIVE'`) | Enforce at most one active manager per club |
| ClubInvitation | invited_user_id, status | Pending invitations |
| ClubInvitation | club_id, status | Sent club invitations |
| ClubInvitation | club_id, invited_user_id (partial: `status = 'PENDING'`) | Enforce max one pending invitation per `(club_id, invited_user_id)` |
| ClubJoinRequest | club_id, status | Manager's pending join requests |
| ClubJoinRequest | user_id, status | User's join-request history |
| ClubJoinRequest | club_id, user_id (partial: `status = 'PENDING'`) | Enforce max one pending join request per `(club_id, user_id)` |
| ClubManagerTransfer | club_id, status | Pending transfer lookup |
| ClubManagerTransfer | new_manager_id, status | Proposed new manager lookup |
| ClubManagerTransfer | club_id (partial: `status = 'PENDING'`) | Enforce max one pending manager transfer per club |
| UserBlock | blocker_user_id, blocked_user_id | Check whether a user has blocked another user |
| UserBlock | blocked_user_id | Find users who have blocked a user |

Additional indexes should be introduced based on actual query patterns and performance measurements.

## 9. Database Transaction Requirements

Some operations involve multiple database changes and should be executed inside transactions. Redis operations and external email delivery cannot be included in a PostgreSQL transaction, so the application must handle those boundaries explicitly.

### 9.1 Registration and OTP delivery

1. Validate registration details.
2. Hash the password using Argon2id.
3. Create the user with `PENDING_VERIFICATION` status and the default USER role.
4. Commit the PostgreSQL transaction.
5. Generate and store the hashed OTP in Redis with its TTL and attempt metadata.
6. Send the OTP through the email service.
7. If email delivery fails, provide a safe retry/resend flow and enforce the resend cooldown.

### 9.2 OTP verification

1. Retrieve the OTP data from Redis using the user's verification key.
2. Verify that the OTP exists and has not expired.
3. Check the attempt limit.
4. Compare the submitted OTP with the stored hash.
5. In a PostgreSQL transaction, activate the user and set `email_verified_at`.
6. Invalidate/consume the OTP in Redis after successful verification.
7. Ensure repeated requests cannot reuse the OTP or activate the account incorrectly.

### 9.3 Club creation

1. Verify the user's manager application is approved.
2. Confirm the user does not already manage a club.
3. Confirm the proposed club name and district combination is available.
4. Create the club.
5. Create the manager's active ClubMembership record with `role = MANAGER`.
6. Link the approved ManagerApplication to the created club.
7. Commit all PostgreSQL changes together.

### 9.4 Invitation acceptance

1. Verify that the invitation belongs to the user, is pending and has not expired.
2. Verify that the user does not already have an active club membership.
3. Recheck that the club still has an eligible manager and is accepting members.
4. Mark the invitation as accepted.
5. Create an active ClubMembership record with `role = PLAYER`.
6. Commit the changes together.

### 9.5 Club join-request approval

1. Verify that the request is pending.
2. Verify that the reviewer is the active manager of the requested club.
3. Verify that the user has no active club membership.
4. Mark the request as approved.
5. Create an active ClubMembership record with `role = PLAYER`.
6. Commit the changes together.

### 9.6 Manager transfer

1. Verify that the transfer request is `PENDING` and has not expired (`expires_at > now`), and that the acting user is the proposed `new_manager_id`.
2. Verify that `current_manager_id` is still the active `MANAGER` of the club.
3. Verify that `new_manager_id` is still an active `PLAYER` member of the same club.
4. Verify that `new_manager_id` does not manage another club.
5. Update the previous manager's membership role to `PLAYER`.
6. Update the new manager's membership role to `MANAGER`.
7. Mark the transfer as `ACCEPTED` and set `responded_at` and `completed_at`.
8. Commit all changes together.

### 9.7 Membership leave or removal

1. Verify that the membership is active.
2. Verify that the action is authorized.
3. Update the membership status to LEFT or REMOVED.
4. Set `left_at` and, for removal, record `removed_by` and the removal reason where applicable.
5. Revoke access to club-only features and club chat immediately.
6. Preserve the historical membership record.

### 9.8 Club deactivation

1. Verify that the acting user is the current active `MANAGER` of the `ACTIVE` club.
2. Verify that the club has **zero** active `PLAYER` memberships (reject if any active `PLAYER` remains).
3. Close the manager's own active `ClubMembership` (`status = LEFT`, `left_at = now`), preserving membership history.
4. Cancel all `PENDING` `ClubInvitation`s (`status = CANCELLED`), all `PENDING` `ClubJoinRequest`s (`status = CANCELLED`), and any `PENDING` `ClubManagerTransfer` (`status = CANCELLED`) for the club.
5. Set `Club.status = INACTIVE` while retaining the `Club` record and reserving `(name, district)`.
6. Commit all PostgreSQL changes together.

## 10. File Storage Strategy

Large files must not be stored directly in PostgreSQL.

Use an **application-level AWS S3 object storage interface** backed by **AWS S3** in both development and production (isolated environment buckets) with separated public and private buckets/prefixes:

- **Public media (non-guessable UUID object keys):** User profile images (`profile_image`), club logos (`logo_url`), club cover images (`cover_image_url`), and future social media images/videos.
- **Private documents (private bucket, never publicly addressable):** Manager application proof documents (`proof_document_url`). PostgreSQL stores only the private object key; access is restricted strictly to the submitting applicant and `ADMIN` users via short-lived **presigned GET URLs** (e.g., 2–5 minutes TTL).

Upload, replacement, and retention rules:

- Issue short-lived **presigned upload URLs** (or backend-validated upload streams) enforcing MIME type, magic-byte validation, and size limits (5 MB for profile/club images; 10 MB for PDF/image proof documents).
- When replacing `profile_image`, `logo_url`, or `cover_image_url`, persist the new object key in PostgreSQL first and delete the previous object afterward (logging any storage cleanup failure without rolling back the database update).
- Do not overwrite or delete `proof_document_url` objects while a `ManagerApplication` is `PENDING` or `APPROVED`.
- **Proof document purge (proposed operational default):** Delete the actual proof document file from object storage (not only the database key/reference) **90 days** after the `ManagerApplication` is resolved (`APPROVED` or `REJECTED`), unless it is subject to an active dispute or legal hold.
- **Account erasure grace period (proposed operational default):** User-requested account erasure enforces a **30-day grace period** (preventing login and displaying clear erasure-request status) before anonymizing/erasing eligible PII while retaining records required for legitimate operational, security, financial, or legal reasons (`ClubMembership` history, `ManagerApplication` audit/cooldown records, `ClubManagerTransfer` history, and moderation audit fields).

## 11. Database Security

- Store password hashes, never plain-text passwords.
- Store OTP hashes in Redis rather than plain OTP values.
- Restrict database and Redis access through environment variables and secure credentials.
- Use Prisma parameterized queries and avoid unsafe raw SQL.
- Validate data before database operations.
- Apply authorization checks in the backend.
- Do not expose internal database IDs or sensitive fields unnecessarily.
- Do not log passwords, OTPs, tokens or other secrets.
- Use migrations to manage schema changes.
- Back up important PostgreSQL data.
- Apply appropriate retention and access controls to manager proof documents.
- Enforce user-to-user blocking in backend authorization; do not rely only on frontend hiding.

## 12. Future Database Expansion

The following modules are outside the initial Week 1 schema and will receive separate database design when their requirements are finalized.

| Module | Possible future entities |
|---|---|
| Football Social Media | Post, PostMedia, Comment, Like, SavedPost, Report |
| AI Opportunity Discovery | Opportunity, Source, ExtractionJob, ModerationReview |
| Individual and Club Chat | Conversation, ConversationMember, Message, MessageRead |
| Live Streaming | Stream, StreamSession, StreamAccess |
| Streaming Payments | Package, PaymentOrder, Subscription, MatchUsage |

These entities should not be added to the Week 1 schema until their workflows and requirements are finalized.

## 13. Confirmed Design Decisions

The following decisions have been incorporated into this version:

1. **Account verification status:** Combine `User.status` (`PENDING_VERIFICATION`, `ACTIVE`, `INACTIVE`, `BLOCKED`) with nullable `email_verified_at` (`NULL` until verified).
2. **Email OTP configuration (Redis):** 6-digit numeric OTP, 10-minute TTL, max 5 verification attempts, 60-second resend cooldown, max 5 resends per hour, HMAC-SHA256 `otp_hash`, atomic consume, and email delivery outside PostgreSQL transactions.
3. **Club membership history:** Keep old membership records (`ACTIVE`, `LEFT`, `REMOVED`). If a user joins again later, create a new membership record.
4. **Manager application cooldown:** A user must wait 30 days after rejection before applying again.
5. **Player profile creation:** A football player profile is optional during registration.
6. **Club name uniqueness:** Club names may repeat in different districts; the combination of club name and district must be unique.
7. **Club profile edits:** Active managers can directly edit operational club fields; `name` and `district` are locked after creation in MVP (no extra edit-request table).
8. **Manager transfer approval:** Manager requests transfer, eligible active `PLAYER` in the same club accepts within 7 days, and the transfer completes automatically in one transaction (previous manager becomes `PLAYER`, no admin approval bottleneck).
9. **Invitations & join requests:** Separate workflows. Invitations expire after 7 days (max 1 pending per club/user); rejected join requests enforce a 7-day cooldown; users may cancel pending join requests with no cooldown; `REMOVED` players can return only via manager `ClubInvitation`.
10. **Account suspension vs. user blocking:** Separate features. `ADMIN` suspension uses `User.status = BLOCKED`; directional `UserBlock` restricts DMs, invitations, discovery, profile views, notifications, and blocked-manager join requests while preserving existing club memberships.
11. **JWT, object storage & retention:** 15-minute in-memory access tokens; 7-day rotating `HttpOnly` cookie refresh tokens hashed in Redis with reuse detection and immediate revocation on suspension/deactivation; AWS S3 (separate development, staging, and production buckets) behind an application-level storage interface with private bucket presigned URLs for proof documents; proposed operational retention defaults (to be verified against applicable legal/business requirements before production) of **90 days** post-resolution for proof file deletion (absent active dispute/legal hold), **30-day** grace period for user-requested account erasure (login blocked during grace period), **30-day** Loki log retention in staging/production, and reserving `Club(name, district)` while the `Club` record exists (including `INACTIVE`).
12. **Membership source of truth:** Active club membership records determine a user's current club and the club's active manager.
13. **Verification status & erasure tracking:** Unauthenticated verification status uses a single-use short-lived hashed token in Redis (no email lookup); user erasure tracks `erasure_requested_at`, `erasure_scheduled_at`, `erasure_cancelled_at`, and `erasure_completed_at` on `User`.
14. **Club deactivation & non-discoverable profiles:** Only the active `MANAGER` can deactivate a club (with zero active `PLAYER`s, cancelling pending invites/requests and closing the manager's membership transactionally while reserving `(name, district)`); non-discoverable profiles (`is_discoverable = false`) allow direct access only to `self` and active same-club members, returning `404` otherwise.

## 14. Implementation Notes and Items to Validate

Before implementing the Prisma schema, validate these technical details:

- Add PostgreSQL partial unique indexes through custom migrations where Prisma schema constraints alone are insufficient (`ClubMembership` active user/manager indexes, `ClubJoinRequest` pending index, `ClubInvitation` pending index, `ClubManagerTransfer` pending index).
- Use transactions and appropriate locking/isolation to prevent concurrent requests from creating multiple active memberships or managers.
- Implement an idempotent database seed script for initial `ADMIN` provisioning (`role = ADMIN`, `status = ACTIVE`, `email_verified_at` set, Argon2id `password_hash`) using environment variables rather than hardcoded credentials.
- Confirm the exact PostgreSQL enum and column mappings used by Prisma.
- Confirm the proposed operational retention defaults (90-day proof document file purge, 30-day account erasure grace period, and 30-day Loki log retention) against applicable legal and business requirements prior to production launch.
- Ensure object-storage lifecycle/cleanup jobs delete the physical proof file from AWS S3 (not just the database reference) and exclude records under active dispute or legal hold.

## 14A. Database Extension – Google Authentication

To support **Google OAuth 2.0 / OpenID Connect** with **Option A — Automatic Account Linking**, the schema includes the `AuthProvider` enum and `external_auth_identities` (`ExternalAuthIdentity`) table.

### 14A.1 ExternalAuthIdentity

Stores external OAuth/OIDC identity links for TryTrial users (`external_auth_identities`).

| Field | Type | Description |
|---|---|---|
| `id` | UUID | Primary key |
| `user_id` | UUID | Foreign key referencing `users.id` (`ON DELETE CASCADE`) |
| `provider` | ENUM | `AuthProvider` (`GOOGLE`) |
| `provider_user_id` | VARCHAR(255) | Immutable provider account subject (`sub` claim from Google ID token) |
| `created_at` | TIMESTAMP | Link creation time |
| `updated_at` | TIMESTAMP | Last update time |

**Relationships and Constraints:**

- **Relationship:** `User` `1` — `0..*` `ExternalAuthIdentity` (`user_id` references `users.id`).
- **Composite Unique `(provider, provider_user_id)`:** Prevents the same Google account (`sub`) from creating or linking to duplicate TryTrial accounts.
- **Composite Unique `(user_id, provider)`:** Ensures a TryTrial user links at most one account per external provider.
- **Index on `user_id`:** Supports fast lookup of linked authentication providers for a user.
- **No Google Token Storage:** Do **not** store Google OAuth access tokens or refresh tokens in PostgreSQL unless a future feature introduces a clearly justified Google API integration requirement.
- **Ephemeral OAuth State / Nonce / PKCE (Redis Only):** `stateHash`, `nonceHash`, `cookieBindingHash`, PKCE `code_verifier`, and optional relative `redirectPath` used during the OAuth 2.0 Authorization Code flow are stored in **Redis** (`auth:oauth:google:state:<stateHash>`) with a 600-second TTL and single-use atomic consumption, not in PostgreSQL.

### 14A.2 Schema Impact Note on `User` Table

- `users.password_hash` is nullable (`VARCHAR(255)`) so users who register via Google OAuth (or pending accounts safely promoted via Google login by clearing untrusted unverified passwords) can exist without a local password hash while preserving `users.email` uniqueness, `role`, `status`, `email_verified_at`, and erasure-tracking timestamps. Email/password registration continues requiring an Argon2id password hash.

### 14A.3 Automatic Username Generation and `user_name` Uniqueness

- **Persistence Target (`UserProfile.user_name` & `display_name`):** New users registering via Google Authentication receive an automatically generated `UserProfile.user_name` (`VARCHAR(50)`) derived from the email local-part before `@` (e.g., `rahul@example.com` → `rahul`, then `rahul01`, `rahul02`, ... until available) and have Google's `name` stored as their initial `UserProfile.display_name`. No new database columns or tables are required for this behavior.
- **Subsequent Logins:** For existing Google users (`ExternalAuthIdentity` already linked to `(GOOGLE, sub)`), authentication loads the existing `UserProfile` and preserves its saved `user_name` and `display_name`. Users can change `user_name` later via existing profile settings.
- **PostgreSQL-Level Uniqueness & Concurrent Conflict Handling:** Uniqueness of `UserProfile.user_name` continues to be enforced at the PostgreSQL database level by the existing `UNIQUE` constraint and index on `UserProfile.user_name` (Sections 4.2, 6, 7.1, and 8). Application-level availability checks are advisory only; if concurrent Google registrations attempt to persist the same generated `user_name` and PostgreSQL raises a unique-constraint violation (e.g., Prisma `P2002` / PostgreSQL `23505` on `user_name`), the registration transaction retries with the next available `<prefix>NN` suffix within a bounded retry limit.

## 15. Document Status

**Document Status:** Approved