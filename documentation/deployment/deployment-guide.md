# TryTrial – Deployment and Environment Configuration Guide

**Document Version:** 1.0  
**Project Name:** TryTrial  
**Document Status:**  Approved
**Related Documents:** `system-architecture.md`, `authentication-security.md`, `database-design.md`, `architectural-design.md`

---

## 1. Purpose

This document describes the deployment strategy, infrastructure requirements, environment configuration, CI/CD pipeline, security requirements and operational procedures for TryTrial.

It covers three deployment environments:

- Local development
- Staging
- Production

The objective is to establish a reliable, secure and repeatable deployment process while keeping infrastructure configuration consistent with the approved system architecture and authentication security requirements.

---

## 2. Technology Stack

| Component | Technology |
|---|---|
| Frontend | React, TypeScript, Vite |
| Backend | NestJS, Node.js |
| Database | PostgreSQL (Neon) |
| ORM | Prisma |
| Cache and Queue | Redis, BullMQ |
| Containerization | Docker |
| CI/CD | GitHub Actions |
| Logging | Pino, Grafana Loki |
| Monitoring | Prometheus, Grafana |
| Object Storage | AWS S3 (separate development, staging, and production buckets) |
| Email Delivery | Nodemailer with SMTP |

---

## 3. Required Infrastructure Services

The following infrastructure services are required by the TryTrial architecture.

| Service | Purpose | Deployment Notes |
|---|---|---|
| PostgreSQL (Neon) | Primary relational database through Prisma ORM | Apply production migrations using `prisma migrate deploy`. Include custom SQL migrations for partial unique indexes. |
| Redis | OTP hashes, cooldowns, refresh token families, revocation flags and BullMQ queues | Must remain reachable by the NestJS backend. Staging and production require authentication and TLS. |
| Object Storage | Public media and private documents | AWS S3 (separate buckets for development, staging, and production) behind an application-level storage interface |
| SMTP / Email Provider | Email OTP delivery | Use Nodemailer. Inject credentials through environment variables. Email delivery must happen outside PostgreSQL transactions. |

### 3.1 PostgreSQL

PostgreSQL is the primary persistent data store.

Deployment requirements:

- Use Neon PostgreSQL for the database.
- Configure separate databases or isolated environments for staging and production.
- Use Prisma ORM for database access.
- Apply reviewed migrations during deployment.
- Include custom SQL migrations for database constraints and partial unique indexes.
- Configure secure database credentials.
- Restrict database access to authorized application services.

Production migrations must use:

```bash
npx prisma migrate deploy
```

Do not use `prisma migrate dev` in production.

### 3.2 Redis

Redis is used for temporary and operational data.

Responsibilities include:

- OTP hashes and verification cooldowns.
- Refresh token families.
- Immediate token revocation flags.
- BullMQ background job queues.

Deployment requirements:

- Keep Redis reachable by the NestJS backend.
- Enable password authentication.
- Use TLS in staging and production.
- Configure appropriate persistence and recovery settings based on the data stored.
- Avoid treating Redis as the permanent source of application records.

### 3.3 Object Storage

TryTrial uses AWS S3 through an application-level storage interface (`IFileStorageService`) in both development and production environments, with isolated buckets per environment.

| Environment | Storage Provider |
|---|---|
| Development | AWS S3 (development public & private buckets) |
| Staging | AWS S3 (staging public & private buckets) |
| Production | AWS S3 (production public & private buckets) |

Storage responsibilities include:

- Profile images.
- Club logos and cover images.
- Post media.
- Club manager proof documents.
- Trial or selection registration documents.

Security requirements:

- Keep sensitive proof documents and temporary presigned uploads (`staging/*`) in the **private** bucket (`STORAGE_PRIVATE_BUCKET`) with public access and public ACLs blocked, and configure an S3 lifecycle rule to expire abandoned `staging/` objects (e.g., after 1 day).
- Generate short-lived presigned POST policies (`staging/users/{userId}/{uuid}.{ext}`) targeting the private bucket for uploads, and issue short-lived presigned GET URLs for authorized private document inspection.
- Validate uploaded file types, magic bytes, sizes, single-use `jti` upload tokens (Redis-tracked), and image dimensions server-side; re-encode sanitized images to WebP (stripping EXIF/embedded metadata) and promote server-side to immutable keys (`public/users/{userId}/{uuid}.webp`) in `STORAGE_PUBLIC_BUCKET` so browsers never have write access to public profile-image keys.
- Configure S3 CORS on the private staging bucket allowing `POST`, `GET`, and `HEAD` from configured `FRONTEND_ORIGIN` values (presigned POST does not require `PUT`).
- Scope backend IAM permissions with distinct bucket-level (`arn:aws:s3:::<bucket>`) and object-level (`arn:aws:s3:::<bucket>/<prefix>/*`) ARNs using valid AWS IAM actions only (note: AWS S3 `HeadObject` API calls are authorized via `s3:GetObject`; `s3:HeadObject` is not a valid IAM action):
  - Private bucket staging & proof objects (`arn:aws:s3:::<private-bucket>/staging/users/*`, `arn:aws:s3:::<private-bucket>/private/*`): `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`.
  - Public bucket finalized media (`arn:aws:s3:::<public-bucket>/public/*`): `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` (never grant bucket policy/administration permissions like `s3:PutBucketPolicy` or `s3:DeleteBucket` to application runtime credentials, and isolate dev vs. prod IAM credentials).
- Configure `STORAGE_PUBLIC_BASE_URL` (S3 bucket URL or CloudFront distribution origin) so public profile/club media keys resolve consistently without storing full URLs in PostgreSQL.
- Do not expose storage credentials or upload token secrets (`UPLOAD_TOKEN_SECRET`) to the frontend.
- Use lifecycle rules or application cleanup jobs for approved document deletion.

Manager proof documents are intended to be deleted 90 days after application resolution, subject to dispute or legal hold requirements.

### 3.4 SMTP / Email Provider

Nodemailer is used to send verification emails.

Deployment requirements:

- Configure SMTP credentials through environment variables.
- Do not store SMTP credentials in source code.
- Handle email delivery failures.
- Keep email delivery outside database transactions.
- Avoid logging OTP values or sensitive email information.

---

## 4. Deployment Environments

### 4.1 Local Development

Used by developers for implementing and testing features.

Expected configuration:

- React frontend runs locally.
- NestJS backend runs locally.
- PostgreSQL is provided through the development database.
- Redis runs locally or through Docker.
- AWS S3 provides object storage via environment-specific development buckets.
- Local `.env` files provide development configuration.

Local development must use test data and development credentials.

### 4.2 Staging Environment

Used to validate application changes before production deployment.

Expected configuration:

- Deploy the latest approved application build.
- Use a separate PostgreSQL environment.
- Use a separate Redis instance.
- Use AWS S3 for file storage.
- Configure SMTP credentials for staging.
- Enable HTTPS.
- Run automated tests and integration checks.
- Verify authentication, file uploads and critical application workflows.

Staging must not share production secrets or sensitive production data without an approved data-handling process.

### 4.3 Production Environment

Used by real users.

Expected configuration:

- Deploy only approved and tested application builds.
- Use production PostgreSQL and Redis services.
- Use private AWS S3 storage.
- Enable HTTPS.
- Configure production environment variables securely.
- Enable centralized logging and monitoring.
- Configure automated database backups.
- Restrict access to infrastructure and administrative services.

The final hosting platform and production infrastructure topology remain pending selection.

---

## 5. Backend Environment Variables

Environment-specific configuration must be stored outside the source code.

### 5.1 Application

| Variable | Purpose |
|---|---|
| `NODE_ENV` | Application environment |
| `PORT` | Backend server port |
| `FRONTEND_ORIGIN` | Explicit allowed frontend origin |

### 5.2 Database

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |

### 5.3 Redis

| Variable | Purpose |
|---|---|
| `REDIS_URL` | Redis connection string |

Alternatively, Redis host, port, password and TLS settings may be provided as separate configuration variables.

### 5.4 JWT and Authentication Security

| Variable | Purpose |
|---|---|
| `JWT_ACCESS_SECRET` | Access token signing secret |
| `JWT_ACCESS_EXPIRES_IN` | Access token expiration (`15m`) |
| `JWT_REFRESH_SECRET` | Refresh token signing secret |
| `JWT_REFRESH_EXPIRES_IN` | Refresh token expiration (`7d`) |
| `OTP_HMAC_SECRET` | Dedicated secret used to key Redis OTP hashes |

The actual secret values must be generated securely and must never be committed to source control.

### 5.5 Cookies and CORS

| Variable | Purpose |
|---|---|
| `COOKIE_SECURE` | Enables the Secure cookie attribute |
| `COOKIE_DOMAIN` | Cookie domain when frontend and API use sibling subdomains |
| `FRONTEND_ORIGIN` | Explicit frontend origin allowed by CORS |

Staging and production must use HTTPS.

Refresh cookies must use:

- `HttpOnly`
- `Secure`
- `SameSite=Lax`

Configure `COOKIE_SECURE=true` in HTTPS staging and production environments.

CORS must use an explicit allowed origin. Never use `*` when credentialed requests are enabled.

The authentication security design also requires CSRF protection using the `XSRF-TOKEN` double-submit mechanism.

### 5.6 Object Storage

| Variable | Purpose |
|---|---|
| `STORAGE_REGION` | AWS S3 region (e.g. `us-east-1`) |
| `STORAGE_ACCESS_KEY_ID` | AWS IAM access key ID (optional when using IAM roles/instance profiles) |
| `STORAGE_SECRET_ACCESS_KEY` | AWS IAM secret access key (optional when using IAM roles/instance profiles) |
| `STORAGE_PUBLIC_BUCKET` | Environment-specific AWS S3 public media bucket (final promoted public media) |
| `STORAGE_PRIVATE_BUCKET` | Environment-specific AWS S3 private bucket (staging uploads & private documents; must differ from public bucket in production) |
| `STORAGE_PUBLIC_BASE_URL` | Base public delivery URL (S3 bucket URL or CloudFront CDN origin) |
| `UPLOAD_TOKEN_SECRET` | Dedicated secret (>= 32 chars) signing short-lived single-use `jti` upload tokens |
| `UPLOAD_TOKEN_PREVIOUS_SECRET` | Optional prior upload-token secret (>= 32 chars) for zero-downtime key rotation |

### 5.7 Email Service

| Variable | Purpose |
|---|---|
| `SMTP_HOST` | SMTP server hostname |
| `SMTP_PORT` | SMTP server port |
| `SMTP_USER` | SMTP username |
| `SMTP_PASS` | SMTP password |
| `EMAIL_FROM` | Sender email address |

### 5.8 Frontend

| Variable | Purpose |
|---|---|
| `VITE_API_BASE_URL` | Backend API base URL |

Never place backend secrets, JWT secrets, SMTP credentials or storage credentials in frontend environment variables. Vite exposes `VITE_` variables to the browser.

### 5.9 Environment Variable Security

- Never commit `.env` files to source control.
- Maintain separate credentials for local, staging and production environments.
- Store production secrets in GitHub Actions Secrets or an appropriate secrets manager.
- Rotate compromised credentials immediately.
- Validate required environment variables when the backend starts.
- Do not print secret values in application logs or CI/CD output.

### 5.10 Initial Admin Seeding Variables

The idempotent database seed script provisions the initial platform `ADMIN` account using environment variables rather than hardcoded credentials:

| Variable | Purpose |
|---|---|
| `SEED_ADMIN_EMAIL` | Email address for the initial `ADMIN` account |
| `SEED_ADMIN_PASSWORD` | Initial admin plaintext password hashed with Argon2id during seeding |
| `SEED_ADMIN_USERNAME` | Initial `UserProfile.user_name` for the seeded `ADMIN` |
| `SEED_ADMIN_DISPLAY_NAME` | Initial `UserProfile.display_name` for the seeded `ADMIN` |

Never commit real admin seed passwords to Git or `.env.example`. Set environment-specific values securely per environment (local, staging, production) and rotate bootstrap passwords in production after initial verification.

---

## 6. Docker Configuration

Docker is used to package application services into consistent environments.

Expected local development services:

- React frontend.
- NestJS backend.
- PostgreSQL.
- Redis.

Docker Compose can be used to start and manage local infrastructure services.

Production infrastructure may use managed PostgreSQL and Redis services rather than self-hosted containers.

Docker images should:

- Use reproducible build steps.
- Avoid including development dependencies in production images where unnecessary.
- Avoid copying `.env` files or secrets into images.
- Use appropriate non-root users where possible.
- Be tagged with a version or commit identifier.

---

## 7. CI/CD Pipeline

GitHub Actions is used to automate code validation, testing, building and deployment.

### 7.1 Pipeline Workflow

1. Developer pushes code or creates a pull request.
2. GitHub Actions starts the CI pipeline.
3. Install project dependencies.
4. Run linting and code quality checks.
5. Run TypeScript type checking.
6. Run backend unit tests.
7. Run frontend tests.
8. Run integration tests.
9. Build frontend and backend applications.
10. Build Docker images.
11. Deploy approved changes to staging.
12. Run staging health checks.
13. Approve production deployment.
14. Deploy the approved build to production.
15. Verify application health after deployment.

Production deployment must not proceed when required validation checks fail.

### 7.2 CI/CD Requirements

- Use separate deployment environments for staging and production.
- Protect production deployment credentials.
- Require approval before production deployment.
- Use the same tested build artifact when promoting from staging to production where practical.
- Keep deployment logs for troubleshooting.
- Do not expose secrets in workflow output.

---

## 8. Database Deployment and Migrations

Prisma is used to manage database schema changes.

### 8.1 Deployment Procedure

1. Review the Prisma schema changes.
2. Generate and review the migration.
3. Check migration correctness in CI.
4. Include custom SQL for constraints and partial unique indexes when required.
5. Back up the production database before risky migrations.
6. Apply approved migrations using `prisma migrate deploy`.
7. Verify database connectivity.
8. Run application health checks.

### 8.2 Migration Safety

- Do not use `prisma migrate dev` in production.
- Do not manually modify production schema without a documented migration.
- Prefer backward-compatible database changes.
- Avoid removing columns or tables while an older application version may still depend on them.
- Review data migrations separately from schema migrations.
- Have a recovery plan for risky migrations.

Application rollback does not automatically reverse database migrations.

### 8.3 Initial Admin Seed Procedure

TryTrial does **not** allow public self-registration of `ADMIN` accounts. The initial administrator account is created via a dedicated, idempotent backend seed process after database migrations:

1. Read `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_USERNAME`, and `SEED_ADMIN_DISPLAY_NAME` from the target environment configuration (fail cleanly or skip without hardcoding defaults in staging/production if unconfigured).
2. Hash `SEED_ADMIN_PASSWORD` using **Argon2id**.
3. Create the `User` record (`role = ADMIN`, `status = ACTIVE`, `email_verified_at = now()`) and its `UserProfile` transactionally only if the account does not already exist, making repeated seed runs idempotent without overwriting active admin state.
4. Administrators authenticate afterward using the shared `/api/v1/auth/login` endpoint, with backend guards verifying `User.role = ADMIN` on protected admin APIs.

---

## 9. HTTPS, Cookies and CORS

Staging and production must serve both the React frontend and NestJS API over HTTPS.

Deployment requirements:

- Configure valid TLS certificates.
- Enable HTTPS redirects where appropriate.
- Use `HttpOnly; Secure; SameSite=Lax` refresh cookies.
- Configure the correct cookie domain when sibling subdomains are used.
- Use an explicit frontend origin for credentialed CORS requests.
- Configure CSRF protection using the `XSRF-TOKEN` double-submit mechanism.
- Never expose refresh tokens to frontend JavaScript.

The final cookie domain and cross-origin configuration depend on the selected hosting domains.

---

## 10. Security During Deployment

- Enable HTTPS in staging and production.
- Configure Helmet and appropriate CORS policies.
- Store secrets securely.
- Enable secure cookie settings.
- Apply API rate limiting.
- Validate environment configuration at application startup.
- Restrict database and Redis network access.
- Keep private object storage inaccessible to public users.
- Validate uploaded files.
- Never log passwords, OTPs, access tokens, refresh tokens or unnecessary personal information.
- Keep dependencies updated and review security vulnerabilities.
- Restrict access to deployment credentials and infrastructure dashboards.

---

## 11. Logging and Monitoring

### 11.1 Logging

Pino is used for structured application logging.

Grafana Loki is used for centralized log collection and querying.

Monitor:

- Application errors.
- Authentication failures.
- API failures.
- Background job failures.
- Payment webhook failures.
- Streaming errors.
- Database and Redis connection failures.

**Log retention:** 30 days in staging and production is the proposed operational default.

Logs must be accessible only to authorized administrators.

Never log passwords, OTPs, tokens or unnecessary personal data.

### 11.2 Monitoring

Prometheus collects application and infrastructure metrics.

Grafana provides dashboards and visualization.

Monitor:

- Backend availability.
- API response times.
- CPU and memory usage.
- Database connections.
- Redis health.
- Background queue processing.
- File storage access failures.
- Streaming health.

Configure alerts for critical service failures.

---

## 12. Backup and Recovery

Database backups must be configured for production.

### 12.1 Backup Requirements

- Schedule automated PostgreSQL backups.
- Define backup retention policies.
- Protect backups from unauthorized access.
- Verify backup completion.
- Test database restoration periodically.
- Document recovery procedures.

The exact backup frequency and retention period must be finalized before production deployment.

### 12.2 Recovery Procedure

1. Identify the failure.
2. Stop or isolate affected services if necessary.
3. Identify the latest valid backup.
4. Restore the database into a controlled environment.
5. Verify data integrity.
6. Restore application availability.
7. Review logs and document the incident.

Recovery procedures should be tested before the production launch.

---

## 13. Rollback Strategy

If a deployment introduces a critical problem:

1. Identify the failed deployment.
2. Stop further deployment activities.
3. Roll back the application to the previous stable build.
4. Check database compatibility.
5. Restore the database only when necessary and after assessing data-loss implications.
6. Verify application health.
7. Investigate and fix the issue before attempting another release.

Database migrations should be designed carefully because application rollback does not automatically reverse database changes.

---

## 14. Health Checks

The backend should provide health-check endpoints.

Verify the following services:

- Backend application is running.
- PostgreSQL connection is available.
- Redis connection is available.
- Required storage service is accessible.
- Background workers are operational.

For deployments that include live streaming, also verify the required streaming processes and media pipeline health.

Run health checks after every deployment.

---

## 15. Retention and Cleanup Requirements

The following retention periods are proposed operational requirements and must be verified against applicable legal and business requirements before production.

| Data | Proposed Retention / Policy |
|---|---|
| Manager proof documents | Delete 90 days after application resolution, subject to dispute or legal hold |
| Account erasure | 30-day grace period before scheduled completion |
| Centralized Loki logs | 30 days in staging and production |
| OTP data | Temporary Redis storage with configured expiry |
| Refresh token families | Redis-backed lifecycle and revocation management |

Cleanup processes must be designed to avoid deleting records subject to an active dispute, legal hold or other approved retention requirement.

---

## 16. Deployment Checklist

### Before Deployment

- [ ] Code review completed.
- [ ] Required tests passed.
- [ ] TypeScript checks passed.
- [ ] Build completed successfully.
- [ ] Environment variables verified.
- [ ] Secrets configured securely.
- [ ] Database migrations reviewed.
- [ ] Backup completed when required.
- [ ] Docker images built successfully.
- [ ] Staging deployment verified.

### After Deployment

- [ ] Backend health check passed.
- [ ] Frontend loads successfully.
- [ ] HTTPS works correctly.
- [ ] PostgreSQL connection verified.
- [ ] Redis connection verified.
- [ ] Authentication tested.
- [ ] Refresh cookie and CSRF behavior tested.
- [ ] Email delivery tested.
- [ ] File uploads tested.
- [ ] Background jobs checked.
- [ ] Logs and monitoring checked.
- [ ] Critical application workflows verified.

---

## 17. Pending Infrastructure Decisions

The following decisions must be finalized before production deployment:

1. Final hosting platform for the frontend and backend.
2. Production deployment topology and Docker hosting approach.
3. Redis hosting provider and persistence configuration.
4. SMTP provider and production email configuration.
5. Database backup frequency and retention period.
6. Production alerting and incident notification configuration.
7. Final cookie domain and frontend/API domain arrangement.
8. Final legal and business approval of the proposed retention periods.

These are deployment decisions and should not be treated as already implemented.

---

## 18. Future Improvements

- Blue-green or rolling deployments.
- Infrastructure as Code.
- Automated backup verification.
- Automated vulnerability scanning.
- Advanced alerting and incident management.
- Automated deployment approval workflows.
- Improved disaster recovery procedures.

---

## 19. Google OAuth Deployment Configuration

TryTrial supports Google Authentication using OAuth 2.0 / OpenID Connect via the NestJS backend.

### 19.1 Required Backend Environment Variables

Add the following environment variables to the backend configuration (`.env.development` for local development, staging, and production secrets manager):

```env
FRONTEND_ORIGIN=http://localhost:5173
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_CALLBACK_URL=http://localhost:3000/api/v1/auth/google/callback
```

| Variable | Purpose |
|---|---|
| `FRONTEND_ORIGIN` | Allowed SPA origin(s) for CORS, CSRF validation, and Google OAuth post-callback redirects (`/auth/google/callback` or `/login?oauthError=...`) |
| `GOOGLE_CLIENT_ID` | OAuth 2.0 Client ID issued by Google Cloud Console (used as expected `aud` claim on ID token validation) |
| `GOOGLE_CLIENT_SECRET` | Confidential OAuth 2.0 Client Secret used exclusively by the backend during authorization code + PKCE exchange |
| `GOOGLE_CALLBACK_URL` | Exact environment-specific backend OAuth callback URI (`/api/v1/auth/google/callback`) |

### 19.2 Google Cloud Console & Environment Configuration

- **Google Cloud Console Setup:** Configure an OAuth 2.0 **Web application** client in Google Cloud Console with the OAuth consent screen configured for `openid`, `email`, and `profile` scopes.
- **Authorized JavaScript Origins & Redirect URIs:** Register `FRONTEND_ORIGIN` under **Authorized JavaScript origins** (e.g., `http://localhost:5173` in local development) and register each environment's exact `GOOGLE_CALLBACK_URL` under **Authorized redirect URIs** in Google Cloud Console (separate OAuth client credentials are recommended per environment: local development, staging, and production).
- **Environment-Specific URLs:**
  - **Local development:** `http://localhost:3000/api/v1/auth/google/callback`
  - **Staging and production:** Dedicated HTTPS backend callback URLs matching the deployed API origin for each environment (e.g., `https://api.trytrial.com/api/v1/auth/google/callback`).
- **Frontend Configuration:** The React SPA initiates login directly via `${VITE_API_BASE_URL}/auth/google` and restores its session on `/auth/google/callback` via cookies (`refreshToken` + `XSRF-TOKEN`); no `VITE_GOOGLE_CLIENT_ID` or client secret is required in `frontend/.env`.
- **Credential Security:** Store `GOOGLE_CLIENT_SECRET` exclusively in backend environment variables or a secure cloud secrets manager. **Never** commit credentials to source control and **never** expose `GOOGLE_CLIENT_SECRET` in frontend `VITE_*` variables or browser bundles.
- **HTTPS & Cookie Domain Requirement:** Staging and production deployments **must** enforce HTTPS on both `GOOGLE_CALLBACK_URL` and `FRONTEND_ORIGIN` (`COOKIE_SECURE=true`), and keep API and SPA under the same site (or configured `COOKIE_DOMAIN`) so `HttpOnly; Secure; SameSite=Lax` refresh cookies, `trytrial_oauth_state`, and `XSRF-TOKEN` CSRF headers operate reliably. Never log authorization codes, PKCE verifiers, OAuth tokens, or client secrets.

---

**Document Status:** Approved
**Project:** TryTrial  
**Deployment Strategy:** Docker + GitHub Actions CI/CD  
**Database:** PostgreSQL (Neon) + Prisma  
**Cache and Queue:** Redis + BullMQ  
**Object Storage:** AWS S3 (separate development, staging, and production buckets)