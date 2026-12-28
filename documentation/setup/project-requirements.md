# TryTrial – Project Requirements (SRS)

**Document Version:** 1.1  
**Project Name:** TryTrial  
**Project Type:** Responsive Web Application  
**Initial Target Location:** Kerala, India  
**Language:** English  
**Development Phase:** Week 1 – Authentication, Player Profiles & Club Management  
**Source of Truth:** `documentation/database/database-design.md`

---

## 1. Project Overview

TryTrial is a football-focused digital platform designed to connect football players, clubs, academies and football communities.

The platform aims to help players discover football opportunities, connect with clubs and build their football profiles.

The initial target audience is local and amateur football players and clubs in Kerala, India.

This document defines the functional and non-functional requirements for the first development phase of TryTrial.

## 2. Project Objectives

The main objectives of TryTrial are:

- Allow users to register and securely verify their accounts.
- Allow users to optionally create and manage football player profiles.
- Help users discover players based on football-related information while respecting visibility controls.
- Allow eligible users to apply to become club managers with supporting proof.
- Allow administrators to review, approve or reject manager applications.
- Allow approved managers to create and manage football clubs.
- Provide separate player invitation, player join-request, club membership and manager-transfer workflows.
- Support directional user-to-user blocking separately from administrative account suspension.

## 3. Project Scope

### 3.1 Week 1 – Included Modules

The first development phase includes three core modules.

**Module 1: Authentication and User Management**

- User registration with email and password.
- Argon2id password hashing.
- Email OTP verification with expiry, attempt limits and resend cooldown.
- JWT-based authentication.
- User profile management (`UserProfile`).
- Platform role and permission management.
- Secure idempotent initial `ADMIN` seeding, basic read-only admin user listing (by role and status), administrative account suspension, and directional user-to-user blocking (without unnecessary user CRUD).

**Module 2: Player Profiles and Discovery**

- Optional football player profile creation (`PlayerProfile`) during or after registration.
- Manage playing positions (including optional primary position) and football skills.
- Manage experience and district information, with current club derived from active club membership.
- Search players using relevant football-related filters.
- Allow users to control their visibility in player discovery.

**Module 3: Club Management**

- Apply to become a club manager with supporting proof and proposed club details.
- Admin review (approve or reject) of manager applications, with a 30-day reapplication cooldown after rejection.
- Club creation by approved managers, enforcing composite uniqueness on club name and district.
- Club profile management.
- Separate club invitation workflow (manager invites user) and join-request workflow (user requests to join club).
- Club membership management with full membership history retention.
- Manager transfer workflow to an eligible active player in the same club.

### 3.2 Out of Scope for Week 1

The following modules are planned for later development phases:

- Football social media and home feed.
- AI opportunity discovery.
- AI content moderation.
- Individual and club-based chat.
- Live streaming infrastructure.
- Streaming payments.
- Advanced administration features unrelated to Week 1.

## 4. User Roles and Membership Roles

TryTrial separates platform-level account roles (`User.role`) from club-level membership roles (`ClubMembership.role`):

### 4.1 Platform Roles (`User.role`)

| Role | Description |
|---|---|
| `USER` | Default role assigned to every registered user. |
| `ADMIN` | Platform-level administrator who reviews manager applications and manages administrative account suspensions and platform operations. |

### 4.2 Club Membership Roles (`ClubMembership.role`)

| Role | Description |
|---|---|
| `PLAYER` | An active club member participating in a football club as a player. |
| `MANAGER` | The active manager of a football club, represented by an active `ClubMembership` record. |

**Important role and membership rules:**

- Every new registration starts with the `USER` role.
- Club manager permissions are determined by an active `ClubMembership` record (`role = MANAGER`, `status = ACTIVE`), not by a separate global role on `User`.
- A user must submit a `ManagerApplication` with supporting proof and receive `ADMIN` approval before creating a club. Version 1 does not support self-service cancellation of submitted manager applications (`PENDING`, `APPROVED`, `REJECTED` only).
- A user can have at most one active `ClubMembership` across all clubs (whether as `PLAYER` or `MANAGER`).
- Each club must have exactly one active `MANAGER`.
- Assistant managers are not supported.
- A `PlayerProfile` is optional during registration; a user with the `USER` role may create or update a `PlayerProfile` without belonging to a club.

## 5. Functional Requirements

### 5.1 Authentication, User Management and Blocking

**FR-AUTH-01:** The system shall allow users to register using their email address and password.

**FR-AUTH-02:** The system shall validate registration information before creating an account.

**FR-AUTH-03:** The system shall securely hash passwords using Argon2id.

**FR-AUTH-04:** The system shall create a new `User` account with `PENDING_VERIFICATION` status (`email_verified_at = NULL`) and the default `USER` role.

**FR-AUTH-05:** The system shall generate a 6-digit numeric OTP, store its keyed HMAC-SHA256 hash and metadata in Redis with a 10-minute TTL (not in PostgreSQL), issue a short-lived single-use hashed verification-status token at registration (never allowing unauthenticated verification-status lookups by email address), and send the OTP to the user's registered email address outside the PostgreSQL transaction.

**FR-AUTH-06:** The system shall verify the user's email address using the submitted OTP while enforcing 10-minute expiry, a maximum of 5 verification attempts, and atomic single-use consumption.

**FR-AUTH-07:** The system shall support OTP resend requests while enforcing a 60-second resend cooldown and a maximum of 5 resends per hour (clearing/bypassing cooldown penalty if synchronous email delivery failed).

**FR-AUTH-08:** The system shall activate the `User` account (`ACTIVE` status) and record `email_verified_at` after successful email verification.

**FR-AUTH-09:** The system shall allow verified, active users to log in, and reject login attempts for unverified (`PENDING_VERIFICATION`), `INACTIVE` or administratively suspended (`BLOCKED`) accounts.

**FR-AUTH-10:** The system shall issue short-lived JWT access tokens (15 minutes, kept in memory) and rotating refresh tokens (7 days, stored hashed in Redis and delivered via `HttpOnly; Secure; SameSite=Lax` cookies with CSRF protection), supporting logout and reuse detection.

**FR-AUTH-11:** The system shall allow users to view and update their general profiles (`UserProfile`).

**FR-AUTH-12:** The system shall enforce platform role-based and club membership-based access permissions, immediately revoking access when a user is suspended (`BLOCKED`) or deactivated (`INACTIVE`).

**FR-AUTH-13:** The system shall allow an `ADMIN` to administratively suspend (`User.status = BLOCKED`, recording `blocked_at` and `blocked_by`) or reactivate a user account.

**FR-AUTH-14:** The system shall allow a user to block or unblock another user (`UserBlock`), retrieve minimal identifying details of blocked users solely to identify and unblock them, and enforce directional interaction restrictions in backend authorization independent of administrative account suspension.

**FR-AUTH-15:** The system shall allow an authenticated user to request account erasure (`erasure_requested_at`, 30-day grace period to `erasure_scheduled_at`), block normal login during the grace period while allowing status check and cancellation (`erasure_cancelled_at`), and anonymize/erase eligible personal data after 30 days (`erasure_completed_at`) while retaining documented exception records.

**FR-AUTH-16:** The system shall prohibit public self-registration of `ADMIN` accounts and shall provision the initial `ADMIN` account (`role = ADMIN`, `status = ACTIVE`, `email_verified_at` populated, password hashed using Argon2id) via a secure, idempotent seed process configured through environment variables; administrators shall authenticate through the shared login endpoint and protected admin APIs shall verify `User.role = ADMIN`.

**FR-AUTH-17:** The system shall allow an authenticated `ADMIN` to retrieve a paginated list of registered users (`GET /api/v1/admin/users`) displaying non-sensitive account summary fields (`id`, `email`, `role`, `status`, `emailVerifiedAt`, `blockedAt`, `createdAt`, basic profile summary) with role and status filtering, without introducing unnecessary user-management CRUD operations.

### 5.2 Player Profiles and Discovery

**FR-PLAYER-01:** The system shall allow users to create optional football player profiles (`PlayerProfile`) after registration without requiring a player profile during initial registration.

**FR-PLAYER-02:** The player profile shall support multiple playing positions (`PlayerPosition`) with at most one primary position (`is_primary`).

**FR-PLAYER-03:** The player profile shall support football skills (`PlayerSkill`) and playing experience (`experience_years`).

**FR-PLAYER-04:** The player profile shall include district information (`district`), and current club membership shall be derived from the user's active `ClubMembership` record rather than duplicated on `PlayerProfile`.

**FR-PLAYER-05:** The system shall allow users to update their football profiles, positions and skills.

**FR-PLAYER-06:** The system shall allow users to search for players by name, with pagination.

**FR-PLAYER-07:** The system shall support player discovery filters including playing position, skills, experience, district and current club.

**FR-PLAYER-08:** The system shall allow users to control their player discovery visibility (`is_discoverable`), opt out of player discovery, and restrict direct football-profile access when `is_discoverable = false` strictly to the profile owner and active members of the same club (returning `404 Not Found` to all other users without exposing private account fields).

### 5.3 Club Management

**FR-CLUB-01:** The system shall allow eligible users to submit a `ManagerApplication` with a supporting proof document (`proof_document_url`) and proposed club information.

**FR-CLUB-02:** The system shall enforce a 30-day cooldown period before a rejected applicant can submit another `ManagerApplication`.

**FR-CLUB-03:** The system shall allow administrators (`ADMIN`) to view pending/filtered manager applications, inspect full application details and private proof documents (via authorized short-lived presigned URL), and approve or reject pending applications (recording `reviewed_by`, `reviewed_at` and `rejection_reason` on rejection). *(Open decision: whether Week 1 also sends active email or in-app notifications upon approval/rejection beyond pull-based status checks remains to be confirmed.)*

**FR-CLUB-04:** Only users with an approved `ManagerApplication` and no existing active club membership shall be allowed to create a club.

**FR-CLUB-05:** The system shall allow an approved manager to create a `Club`, enforcing composite uniqueness on `(name, district)` and automatically creating their active `ClubMembership` with `role = MANAGER` and linking `ManagerApplication.club_id`.

**FR-CLUB-06:** The system shall allow active club managers to view and directly update operational club profile fields (`description`, `location`, `contact_email`, `contact_phone`, `logo_url`, `cover_image_url`), while keeping club `name` and `district` locked after creation in MVP. Active club managers may also deactivate their club (`status = INACTIVE`) when no active `PLAYER` memberships remain, cancelling pending invitations/join requests and closing their own membership transactionally while preserving membership history and reserving `(name, district)`.

**FR-CLUB-07:** The system shall provide a club invitation workflow (`ClubInvitation`) allowing a club manager to invite eligible registered users (with a 7-day expiry and at most one pending invitation per user and club), cancel pending invitations, and allow invited users to accept or decline pending invitations.

**FR-CLUB-08:** The system shall provide a separate club join-request workflow (`ClubJoinRequest`) allowing eligible registered users without an active club membership to request to join a club, cancel their own pending requests (with no cooldown), and allow the club's active manager to approve or reject pending requests (with a 7-day re-request cooldown after rejection).

**FR-CLUB-09:** The system shall maintain `ClubMembership` records and preserve full membership history (`ACTIVE`, `LEFT`, `REMOVED`, `joined_at`, `left_at`, `removed_by`, `removal_reason`).

**FR-CLUB-10:** The system shall allow active `PLAYER` members to leave a club (`status = LEFT`), and allow the club's active `MANAGER` to remove a `PLAYER` member (`status = REMOVED`).

**FR-CLUB-11:** The system shall provide a manager transfer workflow (`ClubManagerTransfer`) allowing the active manager of a club to request a transfer to an active `PLAYER` member of the same club; upon the proposed player's acceptance (within 7 days), the transfer completes automatically in a single transaction, updating the previous manager's membership role to `PLAYER` and the new manager's membership role to `MANAGER`.

## 6. Business Rules

### 6.1 User, Authentication and Blocking Rules

- Every newly registered user starts with `User.role = USER`, `User.status = PENDING_VERIFICATION`, and `email_verified_at = NULL`.
- Email verification updates `User.status` to `ACTIVE` and records `email_verified_at`; `INACTIVE` and `BLOCKED` accounts preserve `email_verified_at` and are never treated as `PENDING_VERIFICATION`.
- Passwords must be hashed using Argon2id and never stored as plain text.
- Email OTPs are 6-digit temporary codes stored in Redis as HMAC-SHA256 hashes (`otp_hash`) with a 10-minute TTL, max 5 verification attempts, 60-second resend cooldown, max 5 resends per hour, and atomic single-use consumption—never stored in PostgreSQL.
- Access tokens expire in 15 minutes (in-memory) and refresh tokens expire in 7 days (rotating `HttpOnly` cookie backed by hashed Redis sessions with reuse detection and CSRF protection).
- Only authorized users with `ACTIVE` accounts can access protected resources; administrative suspension (`BLOCKED`) or deactivation (`INACTIVE`) revokes refresh sessions and active access immediately via Redis.
- Administrative account suspension (`User.status = BLOCKED`) is an `ADMIN` action and is completely separate from user-to-user blocking (`UserBlock`).
- User-to-user blocking (`UserBlock`) is directional (`blocker_user_id` -> `blocked_user_id`), cannot target oneself, cannot be duplicated for the same pair and does not alter `User.status`.
- When `UserBlock(A -> B)` exists, backend authorization blocks 1-to-1 DMs (future module) and notifications, mutually excludes A and B from player discovery/search, prevents B from viewing A's profile, and blocks `ClubInvitation`, blocked-manager `ClubJoinRequest`, and `ClubManagerTransfer` interactions between A and B—while allowing A minimal identifying fields in A's own blocked-users list to unblock B and preserving existing `ClubMembership` records and unrelated public club data.
- Removing a `UserBlock` only removes that user-to-user block relationship and does not change administrative suspension status.

### 6.2 Player Rules

- Creating a `PlayerProfile` is optional during registration; users may create or update their football profile afterward.
- A user can have at most one `PlayerProfile`.
- A player can have multiple positions (`PlayerPosition`) with no duplicates and at most one primary position (`is_primary = true`), and multiple non-duplicate skills (`PlayerSkill`).
- Current club membership is determined solely by an active `ClubMembership` record (no duplicated `current_club_id` on `PlayerProfile`).
- Users can control whether they appear in player discovery (`is_discoverable`), and player discovery must respect this visibility preference.
- When `is_discoverable = false`, only the profile owner and active members of the same club may access the football profile directly (unauthorized requests return `404 Not Found`), and club membership never exposes private `User` account fields (`email`, `password_hash`, `phone_no`, etc.). Leaving or being removed from the club immediately revokes teammates' and the manager's access to a non-discoverable profile.

### 6.3 Club Rules

- A user must submit a `ManagerApplication` with supporting proof and receive `ADMIN` approval before creating a club. Version 1 does not support self-service cancellation of submitted manager applications (`PENDING`, `APPROVED`, `REJECTED` only).
- A user cannot submit duplicate `PENDING` manager applications or apply while already managing a club.
- A rejected manager applicant must wait **30 days** before submitting another manager application.
- Club names may repeat across different districts, but the combination of `Club.name` and `Club.district` must be unique.
- A user can have at most one active `ClubMembership` across all clubs at any time (and therefore can manage or play for only one club at a time).
- Each club must have **exactly one active manager** (`ClubMembership` with `role = MANAGER` and `status = ACTIVE`); assistant managers are not supported.
- Manager authorization is derived from the active `ClubMembership` record, not a global user role.
- Club invitations (`ClubInvitation`) and player join requests (`ClubJoinRequest`) are separate workflows:
  - In `ClubInvitation`, only the club manager invites a user, at most one `PENDING` invitation can exist per `(club_id, invited_user_id)`, invitations expire after **7 days**, managers may cancel pending invitations, and the user must accept before an active `PLAYER` membership is created.
  - In `ClubJoinRequest`, a user without an active membership submits a request (no duplicate `PENDING` requests for the same club), the user may cancel a pending request with no cooldown, a `REJECTED` request enforces a **7-day** cooldown (`eligible_to_request_at`) before re-requesting the same club, and manager approval creates an active `PLAYER` membership only after rechecking that the user still has no active membership.
- Membership history must be retained: when a player leaves (`LEFT`) or is removed (`REMOVED`), the existing `ClubMembership` row is updated with `left_at` (and `removed_by`/`removal_reason` on removal) rather than deleted. If the same user rejoins later, a new `ClubMembership` record is created.
- When a member leaves or is removed, access to club-only features (and club chat in the future chat module) must be revoked immediately.
- A player whose latest `ClubMembership` in a club has `status = REMOVED` cannot independently submit a `ClubJoinRequest` to that club and can only return through a manager-initiated `ClubInvitation`. (Players who voluntarily `LEFT` may submit a join request.)
- Operational club profile fields (`description`, `location`, `contact_email`, `contact_phone`, `logo_url`, `cover_image_url`) are directly editable by the club's active `MANAGER`; club `name` and `district` are locked after creation in Week 1 MVP (exceptional changes require `ADMIN` support), avoiding a separate club-edit-request table.
- Manager transfer (`ClubManagerTransfer`) eligibility requires the proposed new manager to already be an active `PLAYER` member of the same club (and not managing another club), and neither participant may have blocked the other via `UserBlock`. Only one `PENDING` transfer request may exist per club at a time, and requests expire after **7 days**.
- Only the club's active `MANAGER` may deactivate the club (`status = INACTIVE`), and only when zero active `PLAYER` memberships remain; deactivation runs transactionally to close the manager's active membership (`LEFT`), cancel pending `ClubInvitation`, `ClubJoinRequest`, and `ClubManagerTransfer` records, and preserve membership history and `(name, district)` reservation.
- Manager transfer follows dual consent (current manager initiates, proposed player accepts; no admin approval bottleneck in MVP). Upon acceptance, the previous manager's `ClubMembership` role changes to `PLAYER` and the new manager's `ClubMembership` role changes to `MANAGER` within a single transaction, preserving membership records and ensuring the club still has exactly one active manager.

## 7. Non-Functional Requirements

### 7.1 Security

- Passwords must be securely hashed using Argon2id.
- Temporary 6-digit OTP values must be stored in Redis as HMAC-SHA256 hashes (`otp_hash`) with a 10-minute TTL, max 5 verification attempts, 60-second resend cooldown, and 5/hour resend cap, never in plain text and never in PostgreSQL.
- Authentication must use 15-minute in-memory JWT access tokens and 7-day rotating `HttpOnly; Secure; SameSite=Lax` cookie refresh tokens stored hashed in Redis with reuse detection and double-submit CSRF protection.
- Protected APIs must enforce authentication, immediate suspension/deactivation revocation, platform role checks, club membership-based authorization and directional `UserBlock` checks in the backend (never relying solely on frontend hiding).
- Manager application proof documents must be stored in a private bucket behind an application-level AWS S3 storage interface (using separate AWS S3 buckets for development, staging, and production), with only the object key stored in PostgreSQL and short-lived presigned GET URLs issued exclusively to the applicant and `ADMIN` users; uploads must validate MIME types, magic bytes, image dimensions, and size limits (5 MB images, 10 MB proof documents).
- Input data must be validated.
- Sensitive information (passwords, OTPs, tokens, presigned URLs, secrets) must not be exposed in application logs or error responses.

### 7.2 Performance

- Player search should support pagination.
- Database queries should be optimized.
- The application should avoid unnecessary database operations.
- API responses should be reasonably fast under normal usage.

### 7.3 Maintainability

- Backend development shall follow Clean Architecture.
- Business logic must remain independent of external frameworks and services.
- The application shall use TypeScript.
- Code should follow consistent naming and formatting conventions.

### 7.4 Reliability

- The application shall handle invalid requests and unexpected errors safely.
- Critical multi-step PostgreSQL operations (club creation, invitation acceptance, join-request approval, manager transfer, membership leave/removal) shall execute within database transactions and enforce invariants via constraints and partial unique indexes.
- External service operations and Redis operations (such as OTP storage and email delivery) shall be kept outside PostgreSQL transactions, with safe retry/resend handling when email delivery fails.

### 7.5 Usability

- The application shall provide a responsive interface.
- The application shall support desktop, tablet and mobile screen sizes.
- Forms shall provide clear validation and error messages.

### 7.6 Data Retention and Deletion Policy

The following retention and erasure windows are **proposed operational defaults** and must be verified against applicable legal and business requirements before production:

- **Soft deactivation & club identity reservation:** User accounts (`INACTIVE`) and clubs (`INACTIVE` / `SUSPENDED`) are not hard-deleted when historical `ClubMembership`, `ManagerApplication`, or `ClubManagerTransfer` records exist. `INACTIVE` does not constitute permanent deletion: the `Club(name, district)` combination remains reserved while the `Club` record exists and is released only after permanent deletion once applicable retention requirements are satisfied.
- **Manager application proof documents:** Delete the proof document file from object storage (not just its database key/URL) **90 days** after the `ManagerApplication` is resolved (`APPROVED` or `REJECTED`), unless the application is subject to an active dispute or legal hold.
- **User-requested account erasure:** Enforce a **30-day grace period** (`erasure_requested_at`, `erasure_scheduled_at`) before anonymizing or permanently erasing eligible personal data (`email`, `user_name`, `display_name`, `phone_no`, `bio`, `profile_image`). During the 30-day grace period, prevent normal login, expose clear erasure-request status, and allow cancellation (`erasure_cancelled_at`, returning `ACTIVE` only if verified and not `BLOCKED`). On completion (`erasure_completed_at`), preserve only documented operational, security, financial, or legal exception records.
- **Retained exception records:** Retain only records required for legitimate operational, security, financial, or legal reasons—specifically anonymized relational integrity for `ClubMembership` history (`ACTIVE`, `LEFT`, `REMOVED`), rejected `ManagerApplication` records (30-day cooldown and audit trail), `ClubManagerTransfer` records, and administrative moderation metadata (`blocked_by`, `reviewed_by`, `removed_by`).
- **Centralized Loki logs:** Retain Loki logs for **30 days** in staging and production, with access restricted to authorized administrators. Never log passwords, OTPs, access/refresh tokens, presigned URLs, or unnecessary personal data.

## 8. Validation and Error Scenarios

The system must handle the following scenarios:

| Scenario | Expected Behaviour |
|---|---|
| Email already registered | Reject registration and display an appropriate message. |
| Invalid email format | Reject the submitted data. |
| Weak or invalid password | Display validation feedback. |
| Incorrect OTP | Increment attempt count and reject email verification. |
| OTP attempt limit exceeded | Block further attempts for that OTP and require a new OTP after cooldown. |
| Expired OTP | Ask the user to request a new OTP. |
| OTP resend requested during cooldown | Reject the resend request until the cooldown period expires. |
| Unverified login (`PENDING_VERIFICATION`) | Prevent normal login and prompt email verification. |
| Suspended account login (`BLOCKED`) | Reject login and protected resource access. |
| Invalid JWT | Reject the protected request. |
| Unauthorized role or non-manager club action | Deny access to the requested operation. |
| Duplicate pending manager application | Prevent an invalid duplicate application. |
| Manager reapplication within 30 days of rejection | Reject the application until the 30-day cooldown has elapsed. |
| Unapproved manager creates club | Reject club creation. |
| Duplicate club name in the same district | Reject club creation due to `(name, district)` uniqueness. |
| Invitation declined or expired | Do not create club membership. |
| Duplicate pending join request for same club | Prevent duplicate pending `ClubJoinRequest`. |
| User already has an active club membership | Reject invitation acceptance, join-request approval or club creation. |
| Refresh token reuse detected | Revoke the entire token family in Redis, clear cookie, and require re-login. |
| Manager transfer target is not an active `PLAYER` in the same club | Reject the manager transfer request. |
| Expired manager transfer request | Reject acceptance and mark the transfer `EXPIRED`. |
| Removed player submits a join request to the same club | Reject the request (removed players require manager `ClubInvitation`). |
| User submits join request within 7-day rejection cooldown | Reject until `eligible_to_request_at` elapses. |
| User attempts to block themselves or duplicate a `UserBlock` | Reject the blocking request. |

## 9. Acceptance Criteria

Week 1 will be considered complete when:

- Users can register, receive and verify an email OTP (with expiry, attempt limits and resend cooldown enforced via Redis).
- Verified users can log in securely, while unverified and administratively suspended accounts are blocked from normal access.
- JWT authentication protects authorized endpoints.
- Users can view and update their `UserProfile`.
- Users can optionally create and update football `PlayerProfile` records (with positions, skills and discovery visibility controls) after registration.
- Player discovery supports the agreed search filters and enforces `is_discoverable`.
- Users can submit manager applications with proof documents, administrators can inspect details/proof and approve or reject them via the protected Week 1 admin workflow, and the 30-day rejection cooldown is enforced.
- Initial `ADMIN` account is provisioned via a secure idempotent seed process, administrators log in via the shared login flow, and an authenticated `ADMIN` can list users by role/status and suspend/reactivate accounts without unnecessary user CRUD.
- Approved managers can create clubs enforcing `(name, district)` uniqueness and one active manager per club.
- Separate club invitation (`ClubInvitation`) and club join-request (`ClubJoinRequest`) workflows operate transactionally and enforce one active club membership per user.
- Membership leave/removal preserves history, and manager transfer (`ClubManagerTransfer`) updates roles transactionally to an eligible active player in the same club.
- Directional user-to-user blocking (`UserBlock`) operates independently of administrative account suspension (`User.status = BLOCKED`).
- Important business rules and transactional invariants are covered by automated tests.

## 10. Technology and Architecture

The initial implementation will use:

**Backend**
- Node.js
- NestJS
- TypeScript
- Clean Architecture
- Prisma ORM

**Frontend**
- React
- TypeScript
- Tailwind CSS
- Zustand
- TanStack Query

**Database and Caching**
- PostgreSQL (Neon)
- Redis (temporary OTP verification data and future background jobs)

**Authentication and Validation**
- JWT
- Argon2id
- Zod

The backend shall separate responsibilities into:

1. Domain Layer
2. Application Layer
3. Infrastructure Layer
4. Presentation Layer

## 11. Pre-Production Policy Verification

All six core Week 1 design decisions, account verification status rules, club identity reservation, and object-storage provider choices (**AWS S3** with separate development, staging, and production buckets) have been resolved and documented. Before production launch, confirm the following proposed operational defaults against applicable legal and business requirements:

- **90-day** post-resolution object-storage deletion window for `ManagerApplication` proof documents (subject to active dispute/legal hold exceptions).
- **30-day** grace period for user-requested account erasure prior to PII anonymization/erasure.
- **30-day** retention window for centralized Loki logs in staging and production.
- **Open Week 1 Admin Decisions:** Confirm (1) applicant notification delivery mechanism on manager application approval/rejection (email vs. in-app notification vs. status view only), and (2) whether `rejectionReason` is mandatory or optional when an `ADMIN` rejects a `ManagerApplication`.

## 12. Future Documentation

The following documents will provide additional technical details:

- Use Cases and Workflows
- System Architecture
- Database Design and ER Diagram
- Authentication and Security
- API Documentation
- Testing Strategy
- Deployment Guide

---

**Document Status:** Approved