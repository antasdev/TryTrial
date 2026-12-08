# TryTrial

**TryTrial** is a football-focused digital platform designed to connect football players, clubs, academies, and football communities. Starting with local and amateur football players and clubs in Kerala, India, TryTrial helps players showcase their profiles, connect with verified club managers, and discover football opportunities safely.

> **Repository Status:** Architecture, database, API, security, testing, and deployment documentation are in place alongside initial React/Vite (`frontend/`) and NestJS/Prisma (`backend/`) project scaffolding.

---

## Table of Contents

- [Project Objectives](#project-objectives)
- [Main Modules and Features](#main-modules-and-features)
- [Technology Stack](#technology-stack)
- [Architecture Overview](#architecture-overview)
- [Project Folder Structure](#project-folder-structure)
- [Prerequisites](#prerequisites)
- [Installation and Setup](#installation-and-setup)
- [Environment Variable Setup](#environment-variable-setup)
- [Development Commands](#development-commands)
- [Testing Instructions](#testing-instructions)
- [Documentation](#documentation)
- [Contribution Guidelines](#contribution-guidelines)

---

## Project Objectives

- Enable secure user registration and account verification via email/password (Argon2id + Email OTP) and Google OAuth 2.0 / OpenID Connect.
- Allow users to create optional football player profiles (`PlayerProfile`) and control visibility in player discovery.
- Enable eligible users to apply for club manager status with supporting proof documents and administrator review.
- Allow approved managers to create and govern football clubs, manage memberships with full history retention, invite players, review join requests, and transfer club management safely.
- Enforce clear separation between platform roles (`USER`, `ADMIN`), club membership roles (`PLAYER`, `MANAGER`), administrative account suspension, and directional user-to-user blocking.

---

## Main Modules and Features

### Week 1 Core Scope

1. **Authentication and User Management**
   - Email/password registration with Argon2id hashing and Redis-backed 6-digit HMAC-SHA256 Email OTP verification.
   - Google Authentication (OAuth 2.0 / OIDC) with explicit account linking (never auto-linking unverified/existing local accounts by email alone) and automatic sequential username generation (`<prefix>`, `<prefix>01`, `<prefix>02`, ...).
   - 15-minute in-memory JWT access tokens, 7-day rotating `HttpOnly; Secure; SameSite=Lax` refresh cookies, Redis session/revocation state, and `XSRF-TOKEN` double-submit CSRF protection.
   - User profile management (`UserProfile`), directional user blocking (`UserBlock`), administrative suspension (`BLOCKED`), and 30-day account erasure grace period.

2. **Player Profiles and Discovery**
   - Optional `PlayerProfile` creation and editing (playing positions, primary position, skills, experience years, district, discovery visibility toggle).
   - Player discovery and search filtering that derives current club from active `ClubMembership` and respects visibility and bidirectional block rules.

3. **Club Management**
   - Manager application submission (`ManagerApplication`) with private proof document upload, admin approval/rejection, and 30-day reapplication cooldown after rejection.
   - Club creation with composite `(name, district)` uniqueness, club profile updates, and club deactivation.
   - Separate manager-initiated invitations (`ClubInvitation`) and player-initiated join requests (`ClubJoinRequest`).
   - Active and historical `ClubMembership` tracking (at most one active membership per user across all clubs; exactly one active manager per club) and manager transfer workflow (`ClubManagerTransfer`).

### Planned Subsequent Phases

- **Week 2:** Football Social Media & home feed, AI Opportunity Discovery (LangChain / Tavily / LLM), and AI Content Moderation.
- **Week 3:** Individual & club chat and live streaming infrastructure.
- **Week 4:** Streaming payments, advanced administration, and end-to-end integration.

---

## Technology Stack

| Layer / Area | Technologies |
|---|---|
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS v4, React Router, Zustand, TanStack Query, React Hook Form, Zod, Axios, Lucide React |
| **Backend** | NestJS 11, TypeScript, Clean Architecture, Zod / `nestjs-zod`, Passport JWT, Argon2id, Helmet, `@nestjs/throttler`, Nodemailer, Pino, Swagger |
| **Database & Cache** | PostgreSQL (Neon), Prisma ORM 7 (`@prisma/adapter-neon`), Redis (OTP state, refresh sessions, revocation flags, BullMQ queues) |
| **Object Storage** | MinIO (local S3-compatible development) / AWS S3 (staging & production) |
| **Testing & Quality** | Jest, Supertest, Vitest, React Testing Library, Playwright (planned E2E), ESLint, Prettier, TypeScript |
| **DevOps & Observability** | Docker, GitHub Actions, Pino + Grafana Loki, Prometheus + Grafana |

---

## Architecture Overview

TryTrial uses a client-server monorepo split between a React SPA (`frontend/`) and a NestJS REST API (`backend/`) structured around **Clean Architecture**:

- **Backend Layers (Inward Dependency Rule):**
  1. **Domain Layer:** Framework-free entities, value objects, invariants, domain exceptions, and repository interfaces.
  2. **Application Layer:** Use cases, transaction boundaries, and ports (OTP store, OAuth provider, file storage, email sender).
  3. **Infrastructure Layer:** Prisma/PostgreSQL repositories, Redis stores, Google OAuth adapter, S3/MinIO storage adapter, and Nodemailer adapter.
  4. **Presentation Layer:** NestJS controllers, DTO validation, auth/role guards, and HTTP response formatting.
- **Frontend Architecture:** Feature-based React modules using React Hook Form + Zod for client validation, Zustand for client/auth state, TanStack Query for server-state caching, and Axios for versioned `/api/v1` REST requests.
- **Security & Data Integrity:** Temporary OTPs and OAuth/session tokens live in Redis; business entities live in PostgreSQL with transactional guarantees and partial unique indexes; external email and S3 cleanup side effects execute outside database transactions.

---

## Project Folder Structure

```text
trytrial/
├── .env.example                 # Monorepo environment reference template
├── .gitignore                   # Root Git ignore rules
├── README.md                    # Monorepo overview and setup guide
├── frontend/                    # React + TypeScript + Vite SPA
│   ├── .env.example             # Frontend environment variable template
│   ├── .gitignore               # Frontend ignore rules
│   ├── eslint.config.js         # ESLint configuration
│   ├── index.html               # Vite entry HTML
│   ├── package.json             # Frontend scripts and dependencies
│   ├── vite.config.ts           # Vite + Tailwind configuration
│   ├── public/                  # Static public assets
│   └── src/                     # Frontend application source
├── backend/                     # NestJS + Prisma + PostgreSQL API
│   ├── .env.example             # Backend environment variable template
│   ├── .gitignore               # Backend ignore rules
│   ├── package.json             # Backend scripts and dependencies
│   ├── prisma7.config.ts        # Prisma 7 CLI/datasource configuration
│   ├── prisma/
│   │   └── schema.prisma        # Prisma schema
│   └── src/                     # Backend application source (Clean Architecture modules)
└── documentation/               # Approved architecture, API, DB, security, testing & ops docs
    ├── api/
    ├── architecture/
    ├── database/
    ├── deployment/
    ├── setup/
    └── testing/
```

---

## Prerequisites

- **Node.js** (LTS recommended; compatible with TypeScript 6 / Prisma 7 / Vite 8) and **npm**
- **PostgreSQL** (local instance or Neon PostgreSQL database)
- **Redis** (local instance or container)
- **S3-Compatible Storage** (MinIO for local development, AWS S3 for staging/production)
- **SMTP Server** (local test SMTP like Mailpit/MailHog for dev, or provider credentials)
- **Google Cloud OAuth 2.0 Web Client** (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and authorized redirect URI) if testing Google Authentication

---

## Installation and Setup

Install dependencies independently in both workspaces:

```bash
# Install frontend dependencies
cd frontend
npm install

# Install backend dependencies
cd ../backend
npm install
```

Generate Prisma client (once schema models/migrations are ready in `backend/prisma/schema.prisma`):

```bash
cd backend
npx prisma generate
```

---

## Environment Variable Setup

Never commit `.env` files or real credentials to version control.

1. Review the monorepo reference template in [`.env.example`](.env.example).
2. Create the backend environment file:
   ```bash
   cp backend/.env.example backend/.env
   ```
   Fill in `DATABASE_URL`, `REDIS_URL`, JWT secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`), `OTP_HMAC_SECRET`, `FRONTEND_ORIGIN`, cookie flags, S3/MinIO keys, SMTP settings, and Google OAuth credentials.
3. Create the frontend environment file:
   ```bash
   cp frontend/.env.example frontend/.env
   ```
   Set `VITE_API_BASE_URL` to match the running backend API base URL (e.g. `http://localhost:3000/api/v1`).

> **Security Note:** Vite exposes all `VITE_*` variables to the browser bundle. Never place database URLs, JWT secrets, SMTP passwords, storage keys, or `GOOGLE_CLIENT_SECRET` in `frontend/.env`.

---

## Development Commands

### Frontend (`frontend/`)

```bash
cd frontend
npm run dev        # Start Vite development server
npm run build      # Type-check (tsc -b) and build production bundle
npm run lint       # Run ESLint across frontend files
npm run preview    # Preview built production bundle locally
```

### Backend (`backend/`)

```bash
cd backend
npm run start:dev  # Start NestJS API in watch mode (requires backend/src entrypoints)
npm run start      # Start NestJS API
npm run start:prod # Run compiled production build (node dist/main)
npm run typecheck  # Run TypeScript compiler type-check (tsc --noEmit)
npm run build      # Build NestJS application
npm run lint       # Run ESLint across src/ and test/
npm run format     # Format TypeScript files with Prettier
```

---

## Testing Instructions

### Backend Tests (`backend/`)

Backend testing uses **Jest** and **Supertest** (`testing-strategy.md`):

```bash
cd backend
npm test             # Run Jest test suite
npm run test:watch   # Run Jest in watch mode
npm run test:cov     # Run Jest with coverage report
```

### Frontend Tests (`frontend/`)

`vitest`, `@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`, and `jsdom` are installed in `frontend/package.json` (`testing-strategy.md` also specifies Playwright for E2E journeys):

```bash
cd frontend
npx vitest           # Run Vitest unit/component tests (or configure a "test" script later)
```

> **Note:** Always run automated database and integration tests against an isolated test database and test Redis/storage bucket—never against production data.

---

## Documentation

| Area | Document |
|---|---|
| **Requirements (SRS)** | [documentation/setup/project-requirements.md](documentation/setup/project-requirements.md) |
| **Use Cases & Workflows** | [documentation/setup/use-cases-and-workflows.md](documentation/setup/use-cases-and-workflows.md) |
| **Auth & Security** | [documentation/setup/authentication-security.md](documentation/setup/authentication-security.md) |
| **System Architecture** | [documentation/architecture/system-architecture.md](documentation/architecture/system-architecture.md) |
| **Clean Architecture Design** | [documentation/architecture/architectural-design.md](documentation/architecture/architectural-design.md) |
| **Architecture Diagram** | [documentation/architecture/architectural-design.png](documentation/architecture/architectural-design.png) |
| **Database Design** | [documentation/database/database-design.md](documentation/database/database-design.md) |
| **Week 1 ER Diagram** | [documentation/database/er-diagrams/weekly/week-1/week-1-auth-player-club-er-diagram.png](documentation/database/er-diagrams/weekly/week-1/week-1-auth-player-club-er-diagram.png) |
| **Full Project ER Diagram** | [documentation/database/er-diagrams/full-project/trytrial-full-er-diagram.png](documentation/database/er-diagrams/full-project/trytrial-full-er-diagram.png) |
| **Week 1 API Docs** | [documentation/api/api-documentation.md](documentation/api/api-documentation.md) |
| **Testing Strategy** | [documentation/testing/testing-strategy.md](documentation/testing/testing-strategy.md) |
| **Deployment & Env Guide** | [documentation/deployment/deployment-guide.md](documentation/deployment/deployment-guide.md) |

---

## Contribution Guidelines

1. **Follow Approved Specifications:** Align schema, endpoints, validation, and security behavior with `documentation/`. Keep Week 1 implementation scoped to the approved Week 1 modules unless implementing a subsequent phase explicitly.
2. **Preserve Clean Architecture:** Never import NestJS, Prisma, Redis, S3/MinIO, Google OAuth SDKs, or Nodemailer inside backend Domain or Application layers.
3. **Protect Secrets:** Never commit `.env` files, API keys, OAuth secrets, private certificates, or sample production credentials. Only update `.env.example` with sanitized placeholders when configuration keys change.
4. **Verify Before Opening a PR:** Ensure linting (`npm run lint`), TypeScript compilation (`tsc`), formatting, and unit/integration tests pass without warnings or skipped security assertions.
5. **Keep Documentation Synchronized:** Update the relevant specification in `documentation/` when approved requirements, endpoints, or data models change.
