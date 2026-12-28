# TryTrial – System Architecture Documentation

**Document Version:** 1.1  
**Project Name:** TryTrial  
**Architecture Style:** Clean Architecture  
**Application Type:** Responsive Web Application  
**Backend:** NestJS + TypeScript  
**Frontend:** React + TypeScript  
**Database:** PostgreSQL  
**ORM:** Prisma  
**Cache / Temporary Storage:** Redis  
**Source of Truth:** `documentation/database/database-design.md`

---

## 1. Introduction

This document describes the overall system architecture of TryTrial.

TryTrial is a football-focused digital platform designed to connect football players, clubs, academies and football communities.

The system follows Clean Architecture principles to maintain separation of concerns, testability, maintainability and independence from external frameworks.

The architecture defines:

- Frontend and backend structure.
- Backend architectural layers.
- Communication between application components.
- Database and data-access architecture.
- External service integrations.
- Authentication and authorization flow.
- Error handling and logging.

## 2. Architecture Overview

TryTrial follows a client-server architecture.

The frontend communicates with the backend through REST APIs. The backend processes application requests using Clean Architecture, interacts with PostgreSQL through Prisma, and uses Redis for temporary email OTP verification state and background job queues.

External services are integrated through infrastructure components so that domain and application business logic never depend directly on specific providers.

### 2.1 High-Level Architecture

```mermaid
flowchart TD
    U[Users]
    U --> FE

    subgraph Frontend
        FE[React + TypeScript]
        FE --> UI[Pages and Components]
        FE --> STATE[Zustand]
        FE --> QUERY[TanStack Query]
        FE --> API[Axios API Client]
        UI --> STATE
        UI --> QUERY
        QUERY --> API
    end

    API --> BE

    subgraph Backend
        BE[NestJS REST API]
        BE --> PRES[Presentation Layer]
        PRES --> APP[Application Layer]
        APP --> DOMAIN[Domain Layer]
        APP --> INFRA[Infrastructure Layer]
        INFRA --> DB[Prisma Data Access]
        INFRA --> CACHE[Redis / OTP Store & Queues]
    end

    DB --> PG[(PostgreSQL)]
    CACHE --> RD[(Redis)]

    INFRA --> EXT[External Services]
```

### 2.2 Main Components

| Component | Technology | Responsibility |
|---|---|---|
| Frontend | React + TypeScript | User interface and interactions |
| Styling | Tailwind CSS | Responsive user interface styling |
| Client State | Zustand | Authentication and shared client state |
| Server State | TanStack Query | API data fetching and caching |
| HTTP Client | Axios | Frontend-backend communication |
| Backend | NestJS | REST API and application composition |
| Architecture | Clean Architecture | Separation of responsibilities |
| ORM | Prisma | PostgreSQL database access and migrations |
| Database | PostgreSQL | Persistent relational application data |
| Temporary OTP / Cache | Redis | Temporary hashed OTP verification state, cooldowns and queues |
| Validation | Zod | Schema-based data validation |
| Authentication | JWT | Stateless API authentication |
| Password Security | Argon2id | Password hashing |

## 3. Backend Architecture – Clean Architecture

The backend will follow four main architectural layers:

1. Domain Layer
2. Application Layer
3. Infrastructure Layer
4. Presentation Layer

Each layer has a separate responsibility.

### 3.1 Domain Layer

**Purpose:** Contains the core business rules and domain models of TryTrial.

Responsibilities:

- Define domain entities.
- Define value objects.
- Define business rules and constraints.
- Define domain exceptions.
- Define repository interfaces.
- Maintain business logic independent of external frameworks.

Examples:

- `User`
- `UserProfile`
- `PlayerProfile`
- `Position` / `PlayerPosition`
- `Skill` / `PlayerSkill`
- `ManagerApplication`
- `Club`
- `ClubMembership`
- `ClubInvitation`
- `ClubJoinRequest`
- `ClubManagerTransfer`
- `UserBlock`

The Domain Layer must not depend on NestJS, Prisma, Redis, email providers or any other external infrastructure services.

### 3.2 Application Layer

**Purpose:** Coordinates application operations and implements use cases.

Responsibilities:

- Implement application use cases.
- Coordinate domain entities and domain rules.
- Define application-level interfaces (such as OTP store, password hasher, email sender and transaction runner ports).
- Handle application workflows and coordinate repository operations.
- Manage transaction boundaries around critical PostgreSQL updates while keeping external I/O (email delivery, Redis OTP operations) outside PostgreSQL transactions.

Examples:

- `RegisterUserUseCase`
- `VerifyEmailOtpUseCase`
- `ResendEmailOtpUseCase`
- `LoginUserUseCase`
- `UpdateUserProfileUseCase`
- `CreatePlayerProfileUseCase`
- `SearchPlayersUseCase`
- `ApplyForClubManagerUseCase`
- `ReviewManagerApplicationUseCase`
- `CreateClubUseCase`
- `InvitePlayerToClubUseCase`
- `RespondToClubInvitationUseCase`
- `SubmitClubJoinRequestUseCase`
- `ReviewClubJoinRequestUseCase`
- `LeaveClubUseCase`
- `RemoveClubMemberUseCase`
- `TransferClubManagerUseCase`
- `BlockUserUseCase`
- `UnblockUserUseCase`
- `SuspendUserAccountUseCase`

The Application Layer depends on Domain and Application abstractions, never on concrete infrastructure implementations.

### 3.3 Infrastructure Layer

**Purpose:** Implements technical operations and communicates with external systems.

Responsibilities:

- Implement repository interfaces and transaction management through Prisma.
- Implement temporary OTP storage and cooldown tracking in Redis.
- Integrate email services (outside PostgreSQL transactions).
- Implement object storage adapters for profile images, club media and manager proof documents.
- Integrate external AI services (for future phases).
- Handle background jobs and messaging infrastructure.
- Provide technical implementations for application interfaces.

Examples:

- `PrismaUserRepository`
- `PrismaClubRepository`
- `PrismaClubMembershipRepository`
- `PrismaClubInvitationRepository`
- `PrismaClubJoinRequestRepository`
- `PrismaClubManagerTransferRepository`
- `PrismaUserBlockRepository`
- `RedisOtpStore`
- `EmailService`
- `FileStorageService`
- `AIProviderAdapter`

Infrastructure implementations are injected into the application through NestJS dependency injection (`modules/`).

### 3.4 Presentation Layer

**Purpose:** Handles incoming requests and outgoing responses.

Responsibilities:

- Define REST API controllers (and future WebSocket gateways).
- Receive HTTP requests.
- Validate incoming data (pipes/DTOs).
- Apply authentication, role, membership-based and user-block authorization guards.
- Call application use cases.
- Return consistent HTTP responses.
- Handle request-level exceptions through filters and interceptors.

Examples:

- `AuthController`
- `UserController`
- `PlayerController`
- `ClubController`
- `ManagerApplicationController`
- `UserBlockController`

Controllers should not contain business logic or directly access Prisma or Redis.

## 4. Clean Architecture Dependency Flow

The dependency rule is important.

Inner layers must not depend on outer layers.

```mermaid
flowchart TD
    P[Presentation Layer]
    A[Application Layer]
    D[Domain Layer]
    I[Infrastructure Layer]

    P --> A
    A --> D
    I --> D
    I --> A
```

**Dependency principles:**

- Domain contains the core business rules and entity invariants.
- Application coordinates use cases and transaction boundaries.
- Infrastructure implements technical interfaces (Prisma, Redis, email, object storage).
- Presentation handles HTTP/WebSocket communication and request-level guards.
- Infrastructure implementations are wired through NestJS modules (`backend/src/modules/`) via dependency injection.
- Domain and Application business logic must never depend directly on NestJS, Prisma, Redis, email providers or external services.

### 4.1 Entity and Response Mapping Flow

- **Infrastructure Mapper (`backend/src/infrastructure/mappers/user-prisma.mapper.ts`):** Converts Prisma `User` and `UserProfile` models into clean domain entities via `UserPrismaMapper.toEntity()` and `UserPrismaMapper.toProfileEntity()`, converts Prisma enums (`UserPrismaMapper.toRole()`, `UserPrismaMapper.toAccountStatus()`), omits sensitive persistence-only fields (such as `passwordHash` and `blockedBy`) from `UserEntity`, and supplies projection helpers for narrow auth queries.
- **Presentation Mappers (`backend/src/presentation/http/mappers/`):**
  - `UserResponseMapper.toResponse(entity)` converts `UserEntity` (and nested `UserProfileEntity`) into a public `UserResponseDto` with ISO-8601 date formatting and explicit field allowlisting.
  - `AuthResponseMapper.toLoginResponse(result)` converts `LoginExecutionResult` into `LoginResponseDto`, enforcing an HTTP boundary so `HttpOnly` cookie tokens (`refreshToken`, `csrfToken`) never enter the JSON response body while `AuthController.login()` retains cookie configuration.
- **Flow:** `Prisma Model -> Infrastructure Mapper (toEntity) -> Domain Entity / Use Case Result -> Presentation Mapper (toResponse / toLoginResponse) -> Controller Envelope -> Client`.

## 5. Backend Request Flow

A typical API request follows this flow:

1. A user performs an action in the frontend.
2. Axios sends an HTTP request to the NestJS backend.
3. NestJS receives the request through a controller.
4. Authentication and authorization checks are performed where required.
5. The request data is validated.
6. The controller calls the appropriate application use case.
7. The use case executes the business workflow.
8. The use case interacts with domain entities and repository interfaces.
9. The infrastructure repository communicates with PostgreSQL through Prisma.
10. The result returns through the application and presentation layers.
11. NestJS sends the HTTP response to the frontend.
12. TanStack Query updates the relevant server-state data.

### 5.1 Example – User Registration

External Redis operations and email delivery are kept explicitly outside the PostgreSQL transaction.

```mermaid
sequenceDiagram
    participant U as User
    participant FE as React Frontend
    participant C as AuthController
    participant UC as RegisterUserUseCase
    participant R as UserRepository
    participant DB as PostgreSQL
    participant OTP as RedisOtpStore
    participant E as Email Service

    U->>FE: Submit registration form
    FE->>C: POST /auth/register
    C->>UC: Execute registration
    UC->>R: Check email availability
    R->>DB: Find user
    DB-->>R: User lookup result
    R-->>UC: Result
    UC->>UC: Validate & hash password (Argon2id)
    UC->>R: Create PENDING_VERIFICATION user (role = USER)
    R->>DB: Insert User & UserProfile (tx commit)
    DB-->>R: Created user
    UC->>OTP: Store hashed OTP, TTL, attempts=0, cooldown
    UC->>E: Send verification OTP (outside PostgreSQL tx)
    E-->>UC: Delivery result
    UC-->>C: Registration response
    C-->>FE: Show verification message
```

## 6. Frontend Architecture

The frontend will use React with TypeScript and a feature-based folder structure.

### 6.1 Frontend Responsibilities

- Display application pages and components.
- Handle user interactions.
- Manage forms and client-side validation.
- Communicate with backend REST APIs.
- Manage authentication state.
- Manage server-side data and caching.
- Handle loading, success and error states.
- Support responsive layouts.

### 6.2 Frontend Technologies

| Technology | Responsibility |
|---|---|
| React | UI development |
| TypeScript | Type safety |
| Vite | Development server and build tooling |
| Tailwind CSS | Styling |
| Zustand | Client-side global state |
| TanStack Query | Server-state management |
| Axios | HTTP communication |
| React Router | Navigation |
| React Hook Form | Form management |
| Zod | Form and data validation |

### 6.3 Frontend Data Flow

```mermaid
flowchart TD
    A[User Interaction] --> B[React Component]
    B --> C[React Hook Form]
    C --> D[Zod Validation]
    D --> E[TanStack Query]
    E --> F[Axios API Client]
    F --> G[NestJS Backend]
    G --> H[API Response]
    H --> E
    E --> I[Update UI]
```

Zustand will be used for shared client-side state, while TanStack Query will manage data received from the backend.

### 6.4 Week 1 Admin Frontend Navigation and Route Protection

- **Shared Login & Role-Aware Navigation:** Administrators authenticate through the same login screen (`POST /api/v1/auth/login`) as regular users (no public admin registration exists). Role-aware navigation renders admin entry links only when the authenticated in-memory user state has `role = ADMIN`.
- **Protected Admin Routes:** Frontend routing guards `/admin` routes for `ADMIN` users only (redirecting guests to login and `USER` accounts to standard user pages), while authoritative enforcement always occurs in backend NestJS guards.
- **Week 1 Admin Screens (Minimal Scope):**
  1. **Basic Admin Dashboard:** Landing overview linking directly to manager application review and user listing.
  2. **Manager Application List & Detail View:** Status-filtered queue (`GET /api/v1/admin/manager-applications`), full application details (`GET /api/v1/admin/manager-applications/:applicationId`), proof document preview/download via short-lived presigned URL (`GET /api/v1/manager-applications/:applicationId/proof-url`), and Approve / Reject actions.
  3. **Basic Registered Users View:** Read-only paginated table (`GET /api/v1/admin/users`) filtered by `role` and `status`, displaying safe fields only and supporting administrative suspend/reactivate without unnecessary user CRUD.

## 7. Database and Persistence Architecture

TryTrial uses **PostgreSQL** (hosted on Neon) as its relational database, **Prisma ORM** for schema management, migrations and parameterized data access, and **Redis** for temporary email OTP verification data.

Temporary OTP data is stored exclusively in Redis and must **not** be represented as a PostgreSQL OTP table.

### 7.1 Database Responsibilities

- Store user accounts (`User`) and general profiles (`UserProfile`).
- Store optional football player profiles (`PlayerProfile`), positions (`Position`, `PlayerPosition`) and skills (`Skill`, `PlayerSkill`).
- Store club manager applications (`ManagerApplication`) and review metadata.
- Store clubs (`Club`) with composite `(name, district)` uniqueness.
- Store active and historical club memberships (`ClubMembership`), preserving history across leaves, removals and rejoins.
- Store separate club invitations (`ClubInvitation`) and club join requests (`ClubJoinRequest`).
- Store club manager transfer requests (`ClubManagerTransfer`).
- Store directional user-to-user blocking relationships (`UserBlock`), separate from administrative account suspension on `User`.
- Enforce data integrity through foreign keys, unique constraints, check constraints and PostgreSQL partial unique indexes (via custom Prisma migrations where Prisma schema syntax alone is insufficient).
- Execute critical multi-step operations inside PostgreSQL transactions with appropriate locking/isolation.

### 7.2 Week 1 Persistent Entities (PostgreSQL) and Temporary OTP Store (Redis)

| Entity / Store | Storage | Responsibility |
|---|---|---|
| `User` | PostgreSQL | Account credentials (Argon2id), platform `role` (`USER`/`ADMIN`), account `status` and administrative suspension metadata (`blocked_at`, `blocked_by`) |
| `UserProfile` | PostgreSQL | Personal profile details (`user_name`, `display_name`, contact info, online status preferences) |
| `PlayerProfile` | PostgreSQL | Optional football profile (`experience_years`, `district`, `is_discoverable`); current club is derived from `ClubMembership` |
| `Position` / `PlayerPosition` | PostgreSQL | Available football positions and player-position mappings (`is_primary`) |
| `Skill` / `PlayerSkill` | PostgreSQL | Available football skills and player-skill mappings |
| `ManagerApplication` | PostgreSQL | Manager applications, proof document reference, proposed club info, review status and 30-day rejection cooldown source (`reviewed_at`) |
| `Club` | PostgreSQL | Club details with composite unique `(name, district)` |
| `ClubMembership` | PostgreSQL | Active and historical memberships (`role = MANAGER`/`PLAYER`, `status = ACTIVE`/`LEFT`/`REMOVED`) |
| `ClubInvitation` | PostgreSQL | Manager-initiated club invitations (`PENDING`, `ACCEPTED`, `DECLINED`, `CANCELLED`, `EXPIRED`) |
| `ClubJoinRequest` | PostgreSQL | Player-initiated club join requests (`PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`) |
| `ClubManagerTransfer` | PostgreSQL | Manager transfer requests (`PENDING`, `ACCEPTED`, `REJECTED`, `CANCELLED`, `EXPIRED`; 7-day expiry) |
| `UserBlock` | PostgreSQL | Directional user-to-user block relationships (`blocker_user_id`, `blocked_user_id`) |
| Email OTP & Verification Status State | Redis | Temporary 6-digit HMAC-SHA256 hashed OTP (`otp_hash`), 10-minute TTL, max 5 attempts, 60s cooldown, 5/hour resend cap, consumed state, and hashed single-use verification-status token (`auth:verify_status:*`) |
| Refresh Sessions, Revocation & Erasure Tokens | Redis | Hashed 7-day rotating refresh tokens (`auth:refresh:*`), immediate `BLOCKED`/`INACTIVE` revocation flags (`auth:revoked_user:*`), and short-lived scoped erasure-action tokens (`auth:erasure_action:*`) |

### 7.3 Constraints, Partial Unique Indexes and Transactions

Because standard Prisma unique constraints cannot express conditional uniqueness on active rows alone, custom Prisma SQL migrations are used to define PostgreSQL partial unique indexes and constraints for:

- **One active membership per user:** At most one `ClubMembership` row with `status = 'ACTIVE'` per `user_id`.
- **At most one active manager per club:** At most one `ClubMembership` row with `role = 'MANAGER'` and `status = 'ACTIVE'` per `club_id`.
- **No duplicate pending join requests:** At most one `ClubJoinRequest` row with `status = 'PENDING'` per `(club_id, user_id)`.
- **No duplicate pending invitations:** At most one `ClubInvitation` row with `status = 'PENDING'` per `(club_id, invited_user_id)`.
- **At most one pending manager transfer:** At most one `ClubManagerTransfer` row with `status = 'PENDING'` per `club_id`.
- **Composite club uniqueness:** Unique `(name, district)` on `Club`.
- **User blocking integrity:** Unique `(blocker_user_id, blocked_user_id)` and self-block prevention (`blocker_user_id <> blocked_user_id`) on `UserBlock`.

The **exactly one active manager per club** invariant is enforced jointly by the partial unique index and transactional application logic. Critical operations run inside PostgreSQL transactions:

- **Club creation:** Creates `Club`, creates creator's `MANAGER` `ClubMembership` and links `ManagerApplication.club_id` atomically.
- **Invitation acceptance:** Verifies pending/unexpired `ClubInvitation` (7-day expiry) and no active membership, marks invitation `ACCEPTED` and creates active `PLAYER` `ClubMembership` atomically.
- **Join-request approval:** Verifies pending `ClubJoinRequest`, manager authorization and no active membership, marks request `APPROVED` and creates active `PLAYER` `ClubMembership` atomically.
- **Manager transfer:** Verifies pending/unexpired `ClubManagerTransfer` (7-day expiry), proposed player acceptance, current active `MANAGER`, target active `PLAYER` in the same club, and absence of any `UserBlock` between participants; updates previous manager's membership role to `PLAYER`, updates new manager's membership role to `MANAGER`, and marks the transfer `ACCEPTED` with `responded_at` and `completed_at` atomically (no admin approval step in MVP).
- **Membership leave/removal:** Updates existing `ClubMembership` row (`LEFT` or `REMOVED`, `left_at`, `removed_by`, `removal_reason`) without deleting history; rejoining later creates a new `ClubMembership` record (a `REMOVED` player can return only via manager `ClubInvitation`).
- **Club deactivation:** Active `MANAGER` initiates deactivation; checks inside the final PostgreSQL transaction verify zero active `PLAYER` memberships, close the manager's `ClubMembership` (`LEFT`), cancel all `PENDING` `ClubInvitation`, `ClubJoinRequest`, and `ClubManagerTransfer` records (`CANCELLED`), set `Club.status = INACTIVE`, and retain the `Club` record and `(name, district)` reservation.

### 7.4 Database Access Flow

```mermaid
flowchart TD
    A[Application Use Case]
    B[Repository & Transaction Interfaces]
    C[Prisma Repository Implementation]
    D[Prisma Client]
    E[(PostgreSQL)]

    A --> B
    B -. Implemented by .-> C
    C --> D
    D --> E
```

## 8. Authentication, Club Authorization and Blocking Architecture

### 8.1 Authentication and Redis OTP Flow

1. **Registration:** The backend validates input, hashes the password with **Argon2id**, and commits the `User` (`status = PENDING_VERIFICATION`, `email_verified_at = NULL`, `role = USER`) and `UserProfile` in PostgreSQL.
2. **OTP & Verification-Status Token Generation (outside PostgreSQL transaction):** The application generates a **6-digit** numeric OTP and a short-lived single-use `verificationToken`, stores `otp_hash` (10m TTL, max 5 attempts, 60s cooldown, 5/hr cap) and the hashed `verificationToken` (`auth:verify_status:<tokenHash>`) in **Redis**, dispatches the OTP email, and returns `verificationToken` in the registration body (never via URL/query string and never allowing unauthenticated email-based status lookup). If synchronous email delivery fails, the user remains `PENDING_VERIFICATION` and the resend cooldown is cleared.
3. **OTP Verification:** An atomic Redis check verifies existence, 10-minute TTL, unconsumed state, and `attempts < 5`, and compares hashes in constant time. On match, it marks the OTP consumed atomically in Redis, activates the `User` (`status = ACTIVE`, `email_verified_at = now`) in a PostgreSQL transaction, and deletes the Redis key.
4. **Login & JWT Lifecycle:** The backend verifies the Argon2id password hash, confirms `User.status = ACTIVE` and `email_verified_at != NULL` (rejecting `PENDING_VERIFICATION`, `INACTIVE` and administratively suspended `BLOCKED` accounts), issues a **15-minute** in-memory JWT access token, and stores a hashed **7-day** rotating refresh token in Redis delivered via an `HttpOnly; Secure; SameSite=Lax` cookie with double-submit CSRF protection (`X-CSRF-Token`).
5. **Token Rotation, Reuse Detection & Immediate Revocation:** Each `POST /auth/refresh` verifies `User.status = ACTIVE`, rotates the refresh token in Redis, and revokes the entire token family if reuse of an old token is detected. Logout deletes the Redis session and clears the cookie. Administrative suspension (`BLOCKED`) or deactivation (`INACTIVE`) deletes all user refresh sessions and sets `auth:revoked_user:<userId>` in Redis so the NestJS JWT guard rejects active access tokens immediately.

### 8.2 Platform and Club Membership Authorization

TryTrial separates platform roles from club-level authority:

- **Platform roles (`User.role`):** `USER` (default for all registrations) and `ADMIN` (platform administration, manager application review, basic read-only user listing, and administrative account suspension). Public registration never grants `ADMIN`; the initial `ADMIN` account (`role = ADMIN`, `status = ACTIVE`, Argon2id password hash) is created exclusively via a secure, idempotent database seed script reading credentials from environment variables.
- **Club roles (`ClubMembership.role`):** `MANAGER` and `PLAYER`. Manager authorization is determined by querying the user's active `ClubMembership` (`role = MANAGER`, `status = ACTIVE`) for the target club, never from a global `CLUB_MANAGER` role on `User`.

Key authorization rules enforced in backend guards and use cases:

- A user can update only their own `UserProfile` and optional `PlayerProfile`. When `PlayerProfile.is_discoverable = false`, direct profile access is restricted solely to `self` and authorized active members of the same club (`404 Not Found` for all other callers; never exposing private `User` fields to teammates or managers; immediately revoked on leave/removal).
- Only an `ADMIN` (`User.role = ADMIN`, `status = ACTIVE`) can list registered users (`GET /api/v1/admin/users`), view/list/approve/reject `ManagerApplication` records (Version 1 does not support self-service manager application cancellation), or suspend/reactivate `User` accounts.
- Only a user with an `APPROVED` `ManagerApplication` and no active `ClubMembership` can create a club.
- Only the active `MANAGER` of a club can directly update operational club profile fields (`description`, `location`, `contact_email`, `contact_phone`, `logo_url`, `cover_image_url`) while `name` and `district` remain locked after creation in MVP (avoiding a separate edit-request table), or deactivate the club (`INACTIVE`) when zero active `PLAYER` members remain.
- Only the active `MANAGER` of a club can send/cancel `ClubInvitation`s (7-day expiry, max 1 pending), approve/reject `ClubJoinRequest`s (7-day rejection cooldown; user may cancel with no cooldown; `REMOVED` players blocked from self-requesting), remove `PLAYER` members, or initiate `ClubManagerTransfer` (completed automatically upon eligible `PLAYER` acceptance within 7 days, provided neither participant has blocked the other via `UserBlock`).
- `ClubInvitation` and `ClubJoinRequest` are implemented as separate application use cases and presentation endpoints.

### 8.3 User Blocking vs. Administrative Account Suspension

- **Administrative Suspension (`User.status = BLOCKED`):** An `ADMIN` action that records `blocked_at` and `blocked_by` on `User` and blocks platform login, token refresh, and protected API access immediately via Redis revocation.
- **User-to-User Blocking (`UserBlock`):** A directional relationship (`blocker_user_id` -> `blocked_user_id`) managed by users via dedicated block/unblock use cases. `UserBlock` does not change `User.status`, is enforced in backend authorization (blocking 1-to-1 DMs and notifications, mutually excluding A and B from player discovery, denying B access to A's profile, and blocking `ClubInvitation`, blocked-manager `ClubJoinRequest`, and `ClubManagerTransfer` interactions while preserving existing `ClubMembership` and public club data), exposes only minimal identifying fields in A's own blocked-users list to unblock B without restoring general profile access, and unblocking removes only the `UserBlock` record.

Full authentication, cookie/CSRF, and security failure-handling specifications are documented in `documentation/setup/authentication-security.md`.

### 8.4 Google Authentication (External OIDC Provider Flow)

TryTrial integrates **Google** as an external OAuth 2.0 / OpenID Connect (OIDC) authentication provider through an Infrastructure-layer adapter (`GoogleOAuthAdapter`), keeping core authentication use cases and Domain entities independent of Google SDKs.

**Google Sign-In and Registration Flow:**

1. The user selects **Continue with Google** in the React frontend (`GET /api/v1/auth/google`), and the backend stores hashed, single-use `state` and `nonce` values in Redis before redirecting to Google.
2. The user authenticates with Google and grants consent under the Authorization Code flow (`openid`, `email`, `profile`).
3. Google redirects the browser back to the configured backend callback (`GET /api/v1/auth/google/callback?code=...&state=...`).
4. NestJS validates `state` against Redis, exchanges `code` via back-channel using `GOOGLE_CLIENT_SECRET`, and validates the OIDC `id_token` (JWKS signature, `iss`, `aud` == `GOOGLE_CLIENT_ID`, `exp`, `nonce`, and `email_verified === true`).
5. TryTrial identifies an existing linked account via `(GOOGLE, sub)` or creates a new `USER` + `UserProfile` + `ExternalAuthIdentity` transactionally (without automatically linking an unlinked existing email/password account solely by matching email).
6. TryTrial checks `User.status` (`ACTIVE` required; rejects `BLOCKED`, `INACTIVE`, or pending erasure) and enforces all standard authorization rules.
7. TryTrial issues its own 15-minute in-memory JWT access token and 7-day rotating `HttpOnly` refresh cookie (with `XSRF-TOKEN` CSRF protection and Redis session storage), without storing Google access/refresh tokens.
8. The user is authenticated in TryTrial and redirected cleanly to the frontend application.

#### Google New-User Automatic Username Generation Flow

Because Google does not supply a TryTrial `userName`, new Google registrations follow this end-to-end authentication and username-generation sequence:

1. **Google Authentication:** User authenticates via Google OAuth 2.0 / OIDC (`GET /api/v1/auth/google` → `/api/v1/auth/google/callback`).
2. **Validate Google identity:** Backend verifies `state`, `nonce`, authorization code exchange, and OIDC `id_token` claims (`sub`, `email`, `email_verified`, `name`).
3. **Check existing Google account:** Lookup `(GOOGLE, sub)` in `ExternalAuthIdentity`. If found, load the existing `User` and `UserProfile` directly—retaining the saved `userName` and `displayName` without regeneration—and proceed to step 8 (after status checks).
4. **Create new user:** If no linked Google account exists (and no unlinked email conflict blocks creation), begin creating the new `USER`, `UserProfile`, and `ExternalAuthIdentity` with `displayName` initialized from Google's `name`.
5. **Generate username:** Extract the email prefix before `@` (e.g., `rahul@example.com` → `rahul`), then try `<prefix>` followed sequentially by `<prefix>01`, `<prefix>02`, ... as needed.
6. **Check username availability:** Query `UserProfile.user_name` availability for each candidate until an unused username is found.
7. **Save user:** Persist `User`, `UserProfile` (with the generated `user_name` and `display_name`), and `ExternalAuthIdentity` transactionally. PostgreSQL enforces `UNIQUE` on `UserProfile.user_name`; if a concurrent registration causes a unique-constraint conflict, retry steps 5–7 with the next available sequential suffix. (Users may change `userName` later via profile settings.)
8. **Issue TryTrial JWT:** Enforce `User.status = ACTIVE` and issue TryTrial's 15-minute access JWT and 7-day rotating `HttpOnly` refresh cookie.
9. **Return authentication response:** Return the authenticated session response and redirect the user to the frontend.

## 9. External Services and Integrations

External services will be accessed through infrastructure adapters.

This prevents business logic from depending directly on external providers.

| Service | Purpose | Planned Technology |
|---|---|---|
| Email | OTP and notifications | Nodemailer with an email provider |
| File Storage | Profile images, club logos and documents | AWS S3 (separate dev and prod buckets) behind an application-layer storage interface |
| AI Opportunity Discovery | Discover and extract football opportunities | LangChain, Tavily API and LLM |
| AI Content Moderation | Football relevance and content-safety checks | CLIP-based processing |
| Background Jobs | Scheduled tasks and asynchronous processing | BullMQ and Redis |
| Real-time Communication | Individual and club chat | Socket.IO |
| Live Streaming | Live video ingestion and delivery | Streaming infrastructure, HLS and CDN |
| Payments | Streaming package payments | Payment gateway integration |

Specific providers and infrastructure choices will be confirmed during implementation planning.

### 9.1 Object Storage and Data Retention Architecture

- **Application-level storage abstraction:** Business logic depends on an application-layer storage interface (`IFileStorageService` port), implemented in infrastructure by `S3FileStorageService` using the official AWS SDK v3 (`@aws-sdk/client-s3` and `@aws-sdk/s3-presigned-post`) against **AWS S3** in both **development** and **production** (using isolated buckets per environment and `STORAGE_PUBLIC_BASE_URL` / S3 or CloudFront public delivery) so storage internals stay cleanly decoupled from domain/application logic.
- **Private bucket, staging promotion & presigned access:** Profile image uploads are presigned to a private staging prefix (`staging/users/...` in `STORAGE_PRIVATE_BUCKET`), validated (magic bytes, dimensions, pixel limit, single-use Redis `jti` token), stripped of EXIF/embedded metadata and re-encoded to WebP via `Sharp`, and promoted server-side to immutable `public/users/...` keys in `STORAGE_PUBLIC_BUCKET`. `ManagerApplication.proof_document_url` files are stored in the **private bucket** and served exclusively via short-lived **presigned GET URLs** to the applicant or `ADMIN`. Replacement commits the new object key to PostgreSQL first before deleting staging and prior managed public objects.
- **Data retention & erasure defaults (proposed operational defaults, subject to pre-production legal/business review):**
  - **Proof documents:** Delete the physical proof file from object storage (not just the database reference) **90 days** after application resolution (`APPROVED` or `REJECTED`), unless subject to an active dispute or legal hold.
  - **User account erasure:** Enforce a **30-day grace period** (`erasure_requested_at`, `erasure_scheduled_at`) during which normal login is blocked and status check / cancellation (`erasure_cancelled_at`) use a scoped `erasureActionToken`, before anonymizing/erasing eligible personal data (`erasure_completed_at`) and retaining only documented exception records needed for legitimate operational, security, financial, or legal reasons (`ClubMembership` history, `ManagerApplication` audit/cooldown records, `ClubManagerTransfer` records, and admin moderation metadata).
  - **Club identity reservation:** Reserve `Club(name, district)` while the `Club` record exists, including when `status = INACTIVE` (`INACTIVE` does not mean permanent deletion); release `(name, district)` only after permanent club deletion once retention requirements are satisfied.

## 10. Background Jobs and Real-Time Architecture

### 10.1 Background Jobs

Redis and BullMQ will be used for asynchronous and scheduled operations where appropriate.

Planned responsibilities:

- Email notification processing.
- Scheduled football opportunity monitoring.
- AI opportunity extraction.
- AI content moderation.
- Retry and failed-job handling.

Long-running operations should not unnecessarily block normal HTTP requests.

### 10.2 Real-Time Communication

Socket.IO will be used for real-time individual and club-based chat.

Planned capabilities:

- One-to-one messaging.
- Club group conversations.
- Message delivery status.
- Read status.
- Typing indicators.
- Online presence.
- Membership-based access control.

## 11. Logging, Monitoring and Error Handling

### 11.1 Logging

Pino and pino-http will be used for structured backend logging.

Responsibilities:

- Log application events.
- Log HTTP requests and responses.
- Record errors and execution times.
- Use request IDs for tracing requests.
- Avoid logging passwords, tokens and sensitive information.

### 11.2 Monitoring

The planned monitoring stack includes:

- Prometheus – Metrics collection.
- Loki – Centralized log aggregation (**30-day** proposed operational retention default in staging and production, with access restricted strictly to authorized administrators).
- Grafana – Dashboards and visualization.

Never log passwords, OTPs, access/refresh tokens, presigned URLs, or unnecessary personal data.

Logging flow:

```text
Pino / pino-http → Structured Logs → Loki → Grafana
```

Metrics flow:

```text
Prometheus → Metrics → Grafana
```

### 11.3 Error Handling

- Use centralized exception handling.
- Return consistent API error responses.
- Validate incoming requests.
- Handle database failures safely.
- Handle external-service failures.
- Log technical errors without exposing sensitive information to users.

## 12. Security Architecture

The application will follow these security practices:

- Hash passwords using Argon2id.
- Store 6-digit OTPs in Redis as keyed HMAC-SHA256 hashes (`otp_hash`) with a 10-minute TTL, max 5 attempts, 60-second resend cooldown, and 5/hour resend cap (never plain OTPs and never in PostgreSQL).
- Use 15-minute in-memory JWT access tokens and 7-day rotating `HttpOnly; Secure; SameSite=Lax` cookie refresh tokens hashed in Redis, with reuse detection, double-submit CSRF protection (`X-CSRF-Token`), and immediate Redis-backed revocation on `BLOCKED`/`INACTIVE`.
- Enforce platform role checks, membership-based club authorization and directional `UserBlock` checks in backend authorization (never relying solely on frontend hiding).
- Validate incoming data.
- Configure strict CORS (`Access-Control-Allow-Credentials: true` with explicit origins).
- Use Helmet for HTTP security headers.
- Apply API rate limiting.
- Protect sensitive environment variables.
- Restrict access to manager application proof documents in a private AWS S3 bucket using short-lived presigned GET URLs for the applicant and `ADMIN` only, and purge proof files from storage 90 days after resolution (unless under dispute/legal hold).
- Restrict centralized Loki log access (30-day retention in staging/production) to authorized administrators, and prevent logging passwords, OTPs, tokens, or unnecessary personal data.
- Use secure file upload validation (MIME type, magic bytes, size limits).
- Prevent unauthorized access to user and club resources.
- Avoid exposing sensitive information in logs.

## 13. Testing Architecture

The architecture will support testing at different levels.

| Testing Level | Technology | Purpose |
|---|---|---|
| Backend Unit Testing | Jest | Test domain logic and application use cases |
| Backend Integration Testing | Jest | Test repository and infrastructure interactions |
| API Testing | Supertest | Test HTTP endpoints and responses |
| Frontend Component Testing | Vitest + React Testing Library | Test UI components |
| End-to-End Testing | Playwright | Test complete user workflows |

Business logic should be testable independently of the NestJS framework and database implementation.

## 14. Deployment and CI/CD Architecture

The planned deployment workflow will use GitHub Actions.

Expected CI pipeline:

1. Developer pushes code to GitHub.
2. GitHub Actions starts the workflow.
3. Install project dependencies.
4. Run linting.
5. Run TypeScript type checking.
6. Execute automated tests.
7. Build frontend and backend.
8. Deploy after successful checks, according to the configured deployment workflow.

Docker will be used where appropriate to maintain consistent development and deployment environments.

Deployment providers and production infrastructure will be decided separately.

## 15. Architecture Principles

TryTrial will follow these engineering principles:

- Clean Architecture.
- SOLID principles where appropriate.
- Separation of concerns.
- Dependency inversion.
- Dependency injection.
- Reusable components and services.
- Secure coding practices.
- Consistent error handling.
- Automated testing.
- Avoid unnecessary CRUD operations.
- Keep business logic independent of frameworks and external services.

## 16. Future Architecture Extensions

The architecture must accommodate the remaining planned modules:

- Football social media.
- AI opportunity discovery.
- AI content moderation.
- Individual and club chat.
- Live streaming infrastructure.
- Streaming payments and administration.

These modules will be integrated progressively according to the four-week project plan.

## 17. Pre-Production Policy Verification

All six core Week 1 design decisions, account verification rules, club `(name, district)` reservation (`INACTIVE` reserves identity until permanent deletion), and storage provider choices (**AWS S3** with separate buckets for development, staging, and production) have been resolved. Before production launch, verify the proposed operational retention defaults against applicable legal and business requirements:

- **90-day** post-resolution object-storage deletion window for `ManagerApplication` proof files (absent active dispute or legal hold).
- **30-day** grace period for user-requested account erasure (login blocked with clear request status during grace period) before PII anonymization/erasure.
- **30-day** centralized Loki log retention in staging and production.

## 18. Document Status

**Document Status:** Approved