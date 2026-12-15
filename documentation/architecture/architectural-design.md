# TryTrial – Architectural Design Document

**Document Status:** Draft – Pending Review  
**Project:** TryTrial  
**Architecture Style:** Clean Architecture  
**Backend:** NestJS + TypeScript  
**Frontend:** React + TypeScript + Vite  
**Database:** PostgreSQL + Prisma ORM

---

## 1. Introduction

This document defines the architectural design of the TryTrial application.

TryTrial is a football-focused digital platform designed to connect football players, clubs, academies and football communities, initially targeting Kerala, India.

The purpose of this document is to describe how the application is structured internally, how its components communicate, how responsibilities are separated and how the system can evolve as new modules are introduced.

The application will follow Clean Architecture principles to maintain separation of concerns, testability, maintainability and flexibility.

## 2. Architectural Goals

The architecture should achieve the following goals:

- Maintain clear separation between business logic and infrastructure.
- Keep business rules independent of frameworks and external services.
- Support modular development.
- Make application components independently testable.
- Maintain secure authentication and authorization.
- Support reliable database operations.
- Reduce unnecessary dependencies between modules.
- Allow new features to be introduced without restructuring the entire application.
- Support continuous integration, testing and deployment.

## 3. Overall System Architecture

TryTrial will use a frontend-backend architecture.

The frontend communicates with the backend through REST APIs. The backend handles business logic, authentication, authorization, database operations and external service integrations.

### Main components

**Frontend**
- React
- TypeScript
- Vite
- Tailwind CSS
- Zustand
- TanStack Query
- Axios
- React Router
- React Hook Form
- Zod

**Backend**
- Node.js
- NestJS
- TypeScript
- Clean Architecture
- Prisma ORM
- JWT authentication

**Data and infrastructure**
- PostgreSQL
- Redis
- S3-compatible object storage
- Email provider

**Engineering and operations**
- Jest
- Supertest
- Vitest
- React Testing Library
- Playwright
- GitHub Actions
- Docker
- Pino
- Prometheus
- Loki
- Grafana

## 4. Clean Architecture Design

The backend will follow four main architectural layers.

### 4.1 Domain Layer

The Domain layer contains the core business rules of TryTrial.

Responsibilities:

- Domain entities.
- Value objects.
- Domain services.
- Business rules and invariants.
- Domain-level validation.

Examples:

- User.
- Player profile.
- Club.
- Club membership.
- Manager application.

The Domain layer must not depend on NestJS, Prisma, Redis or external service providers.

### 4.2 Application Layer

The Application layer coordinates application workflows and use cases.

Responsibilities:

- Use cases.
- Application services.
- Input and output boundaries.
- Repository interfaces.
- Transaction coordination.
- Application-level business workflows.

Examples:

- Register user.
- Verify email OTP.
- Login user.
- Update player profile.
- Search players.
- Submit manager application.
- Approve manager application.
- Create club.
- Accept club invitation.
- Approve club join request.
- Transfer club manager.

The Application layer communicates with the Domain layer and uses interfaces to access external dependencies.

### 4.3 Infrastructure Layer

The Infrastructure layer implements external technical dependencies.

Responsibilities:

- Prisma repository implementations.
- PostgreSQL database access.
- Redis integration.
- Email service integration.
- Object-storage integration.
- External provider adapters.

Examples:

- Prisma user repository.
- Prisma club repository.
- Redis OTP service.
- Email provider adapter.
- S3-compatible storage adapter.

Infrastructure implementations must follow interfaces defined by the inner layers.

### 4.4 Presentation Layer

The Presentation layer handles communication with clients.

Responsibilities:

- NestJS controllers.
- Request DTOs.
- Response DTOs.
- Authentication guards.
- Authorization guards.
- Validation pipes.
- Exception filters.
- HTTP response handling.

Controllers should receive requests, validate input and invoke application use cases. Business rules should not be implemented directly inside controllers.

## 5. Dependency Rules

Clean Architecture follows the Dependency Rule.

Dependencies must point towards the inner layers.

Expected dependency direction:

Presentation → Application → Domain

Infrastructure implements interfaces required by the Application and Domain layers.

Important rules:

- Domain must not import NestJS or Prisma.
- Application must not directly depend on database implementations.
- Presentation must not contain core business logic.
- Infrastructure must not control business decisions.
- Dependencies should be supplied using Dependency Injection.
- Interfaces should be owned by the layer that requires the dependency.

### 5.1 Entity and Response Mapping Boundaries

To prevent Prisma persistence types and internal domain fields from leaking across Clean Architecture boundaries, dedicated static mappers handle cross-layer conversions:

- **Infrastructure Mappers (`backend/src/infrastructure/mappers/`):**
  - Example: `UserPrismaMapper` (`user-prisma.mapper.ts`).
  - Responsibilities: Convert Prisma persistence models (`User`, `UserProfile`) and Prisma enums (`UserRole`, `AccountStatus`) into clean Domain Entities (`toEntity()`, `toProfileEntity()`) and purpose-built application projections (`toCreatedPendingUser()`, `toVerificationUserRecord()`, `toLoginUserRecord()`).
  - Security rule: `UserPrismaMapper.toEntity()` strips sensitive persistence-only attributes (such as `passwordHash` and `blockedBy`). Credentials such as `passwordHash` remain isolated to purpose-built login verification projections.
- **Presentation Mappers (`backend/src/presentation/http/mappers/`):**
  - Examples: `UserResponseMapper` (`user-response.mapper.ts`) and `AuthResponseMapper` (`auth-response.mapper.ts`).
  - Responsibilities: Convert Domain Entities (`UserResponseMapper.toResponse(entity)`) or Application execution results (`AuthResponseMapper.toLoginResponse(result)`) into explicit HTTP response DTOs (`UserResponseDto`, `LoginResponseDto`), serialize `Date` values to ISO-8601 strings, handle nullable fields safely, and exclude sensitive/internal fields (such as cookie-bound `refreshToken` and `csrfToken`, `passwordHash`, or internal moderation/erasure timestamps) from HTTP JSON payloads.
- **Data Transformation Flow:**
  `PostgreSQL / Prisma Model` -> `Infrastructure Mapper (toEntity / projection helper)` -> `Domain Entity / Application Result` -> `Presentation Mapper (toResponse / toLoginResponse)` -> `Controller (buildEnvelope + cookies)` -> `HTTP JSON Response`.
- **Intentionally Retained Inline Transformations:** Controllers continue inline mapping from validated Request DTOs to Application Commands, and Application use cases continue constructing flat serializable command results (such as `RegisterUserResult`, `VerifyEmailResult`, `ResendOtpResult`, and `VerificationStatusResult`) without redundant wrapper mappers.

## 6. Backend Module Architecture

The backend will be divided into independent business modules.

### Week 1 modules

**Authentication and User Management**
- Registration.
- Email verification.
- Login and logout.
- Token management.
- User profile management.
- User blocking.
- Admin account suspension.

**Player Profiles and Discovery**
- Player profile management.
- Position management.
- Skill management.
- Player discovery.
- Search and filtering.
- Discovery visibility.

**Club Management**
- Manager applications.
- Admin approval.
- Club creation.
- Club profile management.
- Club invitations.
- Club join requests.
- Membership management.
- Manager transfer.

Each module should maintain clear responsibilities and communicate through defined application interfaces.

### Future modules

The following modules will be designed and added as their respective weeks are planned:

- Week 2: Football Social Media, AI Opportunity Discovery and Content Moderation.
- Week 3: Individual and Club Chat, Live Streaming Infrastructure.
- Week 4: Streaming Payments, Administration and System Integration.

Do not implement these future modules as part of Week 1.

## 7. Frontend Architecture

The frontend will follow a feature-oriented structure.

Responsibilities will be separated into:

**Presentation**
- Pages.
- Reusable components.
- Forms.
- Layouts.

**Application and data access**
- Feature hooks.
- API service functions.
- Query and mutation definitions.
- Client-side workflows.

**State management**
- Zustand for shared client-side state.
- TanStack Query for server-side data and caching.

**Validation**
- React Hook Form for form management.
- Zod for schema-based validation.

**Communication**
- Axios for REST API communication.
- React Router for application navigation.

Frontend validation improves user experience, but the backend remains responsible for authoritative validation and authorization.

### Week 1 Admin Frontend Workflow & Protected Routing

- **Shared Authentication Entry:** Administrators sign in through the standard login screen (`POST /api/v1/auth/login`); there is no public admin sign-up screen.
- **Role-Based Navigation & Protected Routes:** After login, the client reads `user.role` from the in-memory auth store and exposes protected `/admin` routes (`AdminRoute` guard) solely to users with `role === 'ADMIN'`, redirecting unauthenticated or non-admin users away. Frontend route guards are purely UX—backend NestJS guards remain authoritative on every `/api/v1/admin/*` request.
- **Basic Week 1 Admin Views Only:**
  - **Admin Dashboard:** Minimal entry hub linking to Manager Applications and Registered Users (no Week 2–4 analytics, moderation, or streaming controls).
  - **Manager Application List & Detail / Proof Review:** Paginated/filtered list (`GET /api/v1/admin/manager-applications`), application detail view (`GET /api/v1/admin/manager-applications/:applicationId`), private proof inspection via short-lived presigned URL (`GET /api/v1/manager-applications/:applicationId/proof-url`), and Approve / Reject actions (`POST .../approve`, `POST .../reject`).
  - **Basic User Listing:** Paginated read-only table (`GET /api/v1/admin/users`) displaying non-sensitive fields, `role`, and `status` with filters and account suspend/reactivate triggers (no unnecessary user create/edit/delete CRUD).

## 8. Frontend-to-Backend Communication

The frontend will communicate with the backend through versioned REST APIs.

Example request flow:

1. User interacts with a React component.
2. React Hook Form manages form state.
3. Zod validates the frontend input.
4. A feature hook invokes the API service.
5. Axios sends the HTTP request.
6. NestJS receives the request through a controller.
7. DTO validation checks the request.
8. Authentication and authorization are enforced.
9. The controller invokes the relevant application use case.
10. The use case executes the business workflow.
11. Repository interfaces access the infrastructure implementation.
12. Prisma communicates with PostgreSQL.
13. The result returns through the application and presentation layers.
14. The API returns a structured JSON response.
15. TanStack Query updates the frontend server state.

## 9. Authentication Architecture

Authentication will use email and password registration, email OTP verification and JWT-based authentication.

### Registration flow

1. User submits registration details.
2. Backend validates the input.
3. Password is hashed using Argon2id.
4. An unverified user account is created.
5. OTP is generated and stored securely in Redis with expiry and attempt controls.
6. Email provider sends the verification OTP.
7. User submits the OTP.
8. Backend verifies the OTP.
9. User account becomes active after successful verification.

### Login flow

1. User submits email and password.
2. Backend retrieves the user account.
3. Account status and verification are checked.
4. Password is verified.
5. JWT tokens are issued according to the approved security design.
6. Authenticated requests are validated by backend guards.

### Security responsibilities

- Argon2id password hashing.
- Redis-based OTP handling.
- JWT authentication.
- Refresh token security.
- Role-based and resource-based authorization.
- Rate limiting.
- Secure cookies and CSRF protection where applicable.
- Account suspension enforcement.

### Google Authentication – Clean Architecture Integration

Google OAuth 2.0 / OpenID Connect integrates cleanly across all four backend layers without coupling business logic to Google SDKs, NestJS, or external OAuth libraries:

- **Domain Layer:** Defines provider-independent identity concepts (`ExternalAuthIdentity`, `AuthProvider`), account-status rules (`ACTIVE`, `BLOCKED`, `INACTIVE`), duplicate-account prevention invariants, and explicit account-linking rules (never auto-linking an existing email/password account solely by matching email). The Domain layer has zero dependency on Google SDKs, NestJS, Prisma, or OAuth libraries.
- **Application Layer:** Implements provider-independent authentication use cases (`AuthenticateWithGoogleUseCase`, `LinkGoogleAccountUseCase`), transaction orchestration, and ports/interfaces (`OAuthProviderPort`, `ExternalAuthIdentityRepository`, `OAuthStateStore`).
- **Infrastructure Layer:** Contains the Google-specific `GoogleOAuthAdapter` (encapsulating Google OAuth/OIDC client libraries, authorization code exchange, JWKS signature verification, and `iss`/`aud`/`exp`/`nonce`/`email_verified` claim checks), `PrismaExternalAuthIdentityRepository`, and `RedisOAuthStateStore` (hashed single-use `state` and `nonce` storage).
- **Presentation Layer:** NestJS `AuthController` exposes the Google initiation and OAuth callback endpoints, validates `code`/`state` DTOs, invokes Application use cases, and sets TryTrial's standard `HttpOnly` refresh and `XSRF-TOKEN` cookies.
- **Dependency Inversion:** Infrastructure adapters implement Application ports, and NestJS modules wire `OAuthProviderPort → GoogleOAuthAdapter` at the composition root so authentication business rules remain provider-independent.

#### Google Registration – Automatic Username Generation (Clean Architecture)

Automatic username generation for new Google users follows the same inward dependency rule and separation of responsibilities:

- **Domain Layer:** Holds username uniqueness invariants, prefix/suffix naming rules (base email prefix first, then `<prefix>01`, `<prefix>02`, ...), and the rule that existing Google accounts keep their saved `userName` and `displayName` on login rather than regenerating them, with zero framework or database dependencies.
- **Application Layer:** `AuthenticateWithGoogleUseCase` (with a provider-independent username-generation policy/service) orchestrates the new-user branch: derives `displayName` from the verified profile `name`, extracts the email prefix, checks availability through a repository port (`UserProfileRepository`), and retries candidate suffixes safely if a concurrent registration triggers a unique-constraint conflict error from persistence.
- **Infrastructure Layer:** `PrismaUserProfileRepository` executes PostgreSQL lookups against `UserProfile.user_name`, enforces the database `UNIQUE` constraint on `user_name`, and maps PostgreSQL/Prisma unique-constraint violations into a domain/application conflict signal so the use case can retry without exposing Prisma details to inner layers.
- **Presentation Layer:** `AuthController` remains thin—forwarding the OAuth callback request to `AuthenticateWithGoogleUseCase` and returning the standard session response—while users may update their `userName` later through the existing profile-update controller/use case.

## 10. Database Architecture

PostgreSQL will be the primary relational database.

Prisma will act as the database access layer.

Responsibilities:

- Manage entities and relationships.
- Enforce primary and foreign key constraints.
- Apply unique constraints and indexes.
- Maintain schema migrations.
- Execute database transactions.
- Support pagination and query optimization.

Important Week 1 data areas:

- Users.
- Player profiles.
- Positions and skills.
- Manager applications.
- Clubs.
- Club memberships.
- Club invitations.
- Club join requests.
- Manager transfers.
- User blocking.

The database design document and approved ER diagram remain the source of truth for detailed table structures.

## 11. External Service Architecture

External services must be accessed through Infrastructure-layer adapters.

**Redis**
- Temporary OTP storage.
- OTP expiry and attempt management.
- Other approved temporary data requirements.

**Email provider**
- Verification emails.
- Account-related notifications.

**Object storage**
- User profile images.
- Club logos and cover images.
- Manager application proof documents.

Use private storage for sensitive documents and enforce authorization when generating access URLs.

External providers must not be directly coupled to core business logic.

## 12. Transaction and Data Consistency Design

Database transactions are required for operations involving multiple related changes.

Important Week 1 examples:

- User registration and verification state changes.
- Manager application approval and club creation.
- Club invitation acceptance and membership creation.
- Club join request approval and membership creation.
- Club membership leave and removal.
- Manager transfer.

The system must enforce important business invariants:

- One active club membership per user.
- Exactly one active manager per club.
- A manager can manage only one club.
- Club name and district combination must be unique.
- Membership history must be preserved.

Use database constraints, transactions and appropriate concurrency controls to protect these rules.

## 13. Security Architecture

Security must be enforced at multiple levels.

**Authentication**
- Verify user identity using JWT.
- Enforce email verification.
- Protect refresh token handling.

**Authorization**
- Enforce platform roles (`USER`, `ADMIN`, verifying `ADMIN` on all `/api/v1/admin/*` routes and admin proof access; initial `ADMIN` provisioned exclusively via secure idempotent seed using environment variables hashed with Argon2id).
- Enforce club membership roles.
- Verify ownership and resource access.
- Protect administrator operations.

**Data protection**
- Hash passwords.
- Protect OTP information.
- Restrict access to private files.
- Avoid exposing sensitive information in API responses and logs.

**Application security**
- Validate incoming requests.
- Apply rate limiting.
- Configure CORS and security headers.
- Handle errors without exposing internal implementation details.

## 14. Error Handling and Logging Architecture

Use centralized exception handling in the backend.

Pino and pino-http will provide structured application and HTTP request logging.

Logging should include:

- Request ID.
- HTTP method and route.
- Response status.
- Execution duration.
- Relevant application errors.

Never log passwords, OTP values, access tokens or sensitive personal information.

The planned monitoring architecture:

- Pino produces structured logs.
- Loki aggregates and stores logs.
- Prometheus collects metrics.
- Grafana visualizes logs and metrics.

## 15. Testing Architecture

Testing must be performed at different architectural levels.

**Domain**
- Unit tests for business rules and invariants.

**Application**
- Unit tests for use cases using mock dependencies.

**Infrastructure**
- Integration tests for Prisma, PostgreSQL, Redis and external adapters.

**Presentation**
- API tests for controllers, validation, authentication and authorization.

**Frontend**
- Component and interaction tests.

**System**
- End-to-end tests for complete user workflows.

Use Jest, Supertest, Vitest, React Testing Library and Playwright according to the testing strategy document.

## 16. Deployment and CI/CD Architecture

GitHub Actions will automate quality checks and deployment workflows.

The CI pipeline should include:

1. Dependency installation.
2. ESLint checks.
3. Prettier checks.
4. TypeScript type checking.
5. Backend tests.
6. Frontend tests.
7. Application builds.
8. Selected integration and E2E tests.

Docker will support consistent development and deployment environments.

Environment variables and secrets must be managed securely.

Development, staging and production environments must remain separated.

## 17. Architecture Evolution

The architecture will evolve as the project moves through its four-week development plan.

**Week 1**
- Authentication and User Management.
- Player Profiles and Discovery.
- Club Management.

**Week 2**
- Social Media.
- AI Opportunity Discovery.
- Content Moderation.

**Week 3**
- Individual and Club Chat.
- Live Streaming Infrastructure.

**Week 4**
- Streaming Payments.
- Administration.
- System Integration and Deployment Preparation.

New modules should follow the same architectural principles and must not introduce unnecessary dependencies into existing modules.

## 18. Architectural Constraints

The following constraints must be maintained:

- Use NestJS for the backend.
- Use React with Vite for the frontend.
- Use TypeScript.
- Use PostgreSQL and Prisma.
- Follow Clean Architecture.
- Do not use Next.js.
- Keep business logic independent of frameworks.
- Avoid unnecessary CRUD operations.
- Avoid unnecessary abstractions and overengineering.
- Enforce backend authorization.
- Maintain consistency with approved project requirements and database design.

## 19. Open Architectural Decisions

Record architectural decisions that still require confirmation, including:

- Exact backend and frontend deployment providers.
- Final email service provider.
- Final object-storage configuration.
- Refresh token storage and revocation implementation details.
- Production database connection and pooling configuration.
- Detailed scaling and availability requirements.

Do not treat proposed solutions as approved until they are confirmed.

## 20. Document Maintenance

This document will be updated as the project develops.

- Week 1: Document and review the initial architecture.
- Week 2: Extend the architecture for social and AI modules.
- Week 3: Extend it for chat and live streaming.
- Week 4: Extend it for payments, administration, integration and deployment.

Changes must remain consistent with the approved requirements, database design, API documentation and testing strategy.

---

**Document Status:** Approved