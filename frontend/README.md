# TryTrial Frontend

React 19 + TypeScript + Vite + Tailwind CSS v4 web client for **TryTrial** player onboarding, authentication, Digital Football Passport, and profile management.

For UI tokens and component layering rules, see [`docs/DESIGN_SYSTEM.md`](./docs/DESIGN_SYSTEM.md) and [`docs/ATOMIC_DESIGN_ARCHITECTURE.md`](./docs/ATOMIC_DESIGN_ARCHITECTURE.md).

---

## Environment Variables

Copy [`.env.example`](./.env.example) to `.env` for local development:

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `VITE_API_BASE_URL` | `/api/v1` | Base URL for backend HTTP requests (must include the `/api/v1` global prefix). Use `/api/v1` in local dev to route through the Vite proxy. |
| `VITE_BACKEND_ORIGIN` | `http://localhost:3000` | Dev-server proxy target used by `vite.config.ts` when forwarding `/api/*` calls to the NestJS backend. |

> **Security:** Never place backend secrets, database URLs, JWT secrets, or AWS credentials into frontend `.env` files.

---

## Local Development Against the NestJS Backend

1. Start the NestJS backend (default `http://localhost:3000` with `FRONTEND_ORIGIN` configured for the frontend origin, e.g. `http://localhost:5173`).
2. Ensure `frontend/.env` sets `VITE_API_BASE_URL=/api/v1`.
3. Install dependencies and start Vite:

```bash
npm install
npm run dev
```

---

## Authentication Integration

Implemented in [`src/services/api.ts`](./src/services/api.ts), [`src/services/auth.service.ts`](./src/services/auth.service.ts), [`src/store/auth.store.ts`](./src/store/auth.store.ts), and [`src/App.tsx`](./src/App.tsx):

- **In-memory access tokens:** `accessToken` is kept exclusively in Zustand memory and attached via `Authorization: Bearer <token>` on authenticated API requests (never stored in `localStorage`/`sessionStorage`).
- **HttpOnly refresh & CSRF double-submit:** Refresh and logout cookies rely on `withCredentials: true`. On `/auth/refresh` and `/auth/logout`, `apiClient` reads `XSRF-TOKEN` and sends the `X-CSRF-Token` header alongside browser `Origin` checks.
- **Single-flight `401` refresh:** Concurrent `401` responses share one `/auth/refresh` call and retry with the rotated token. If refresh fails, `clearAuthSession()` wipes auth state and clears TanStack Query cache so `<ProtectedRoute>` redirects to `/login`.
- **Cache isolation:** `setAuthenticatedSession()` and `clearAuthSession()` clear `queryClient` on login/logout/account switching while preserving cached queries during same-user session restoration.

---

## Profile API Integration

Implemented across [`src/types/profile.types.ts`](./src/types/profile.types.ts), [`src/schemas/profile.schemas.ts`](./src/schemas/profile.schemas.ts), [`src/services/profile.service.ts`](./src/services/profile.service.ts), [`src/hooks/useOwnProfile.ts`](./src/hooks/useOwnProfile.ts), [`src/pages/ProfilePage.tsx`](./src/pages/ProfilePage.tsx), and [`src/components/organisms/profile/`](./src/components/organisms/profile/):

- **`GET /api/v1/users/me/profile`** (`useOwnProfile`, query key `profileKeys.own()`): Fetches the authenticated user's profile (`OwnUserProfile`), handles nullable fields cleanly, and displays an explicit recovery state for `404 PROFILE_NOT_FOUND`.
- **`PATCH /api/v1/users/me/profile`** (`useUpdateOwnProfile` + `ProfileEditForm`): Validates with `profileFormSchema`, submits minimal diffs via `buildUpdateProfileDiff()` (omitting unchanged fields and converting cleared optional strings to `null`), maps `409 USERNAME_TAKEN` and `400 VALIDATION_ERROR` field issues, updates `profileKeys.own()` cache, and synchronizes `currentUser` summary fields in Zustand via `syncCurrentUserSummary()` without triggering extra `/auth/me` calls.

---

## Profile-Image Upload Flow (S3 Presigned POST)

Implemented in [`ProfileImageEditor.tsx`](./src/components/organisms/profile/ProfileImageEditor.tsx), [`useUpdateOwnProfileImage`](./src/hooks/useOwnProfile.ts), and [`profile.service.ts`](./src/services/profile.service.ts):

1. **Client Validation & Local Preview:** Accepts `image/jpeg`, `image/png`, and `image/webp` between `1 byte` and `5 MB` (`validateProfileImageFile`), renders a local `URL.createObjectURL` preview, and revokes object URLs on replacement, cancel, upload completion, or unmount.
2. **Stage 1 (`POST /api/v1/uploads/presign`):** Requests a single-use presigned staging upload policy for `purpose: "USER_PROFILE_IMAGE"`.
3. **Stage 2 (Direct S3 `POST`):** Uses standalone `axios` (`withCredentials: false`, no `Authorization` header, no manual multipart `Content-Type`) appending all returned policy `fields` strictly before `file`, with `AbortSignal` cancellation and progress updates.
4. **Stage 3 (`PATCH /api/v1/users/me/profile/image`):** Confirms the upload using `{ objectKey, uploadToken }`, then updates `profileKeys.own()` and Zustand summary with the returned `profileImageUrl`. Failed confirmations do not update cache and always require starting a fresh Stage 1 presign request.

---

## Admin Portal & User Management (Stages 3–4)

Implemented across [`src/hooks/useAdminLoginFlow.ts`](./src/hooks/useAdminLoginFlow.ts), [`src/hooks/useAdminUsers.ts`](./src/hooks/useAdminUsers.ts), [`src/services/adminUsers.service.ts`](./src/services/adminUsers.service.ts), [`src/pages/AdminLoginPage.tsx`](./src/pages/AdminLoginPage.tsx), [`src/pages/AdminDashboardPage.tsx`](./src/pages/AdminDashboardPage.tsx), [`src/pages/AdminUsersPage.tsx`](./src/pages/AdminUsersPage.tsx), [`src/components/templates/AdminPageTemplate.tsx`](./src/components/templates/AdminPageTemplate.tsx), [`src/components/molecules/admin/`](./src/components/molecules/admin/), and [`src/components/organisms/admin/`](./src/components/organisms/admin/):

- **Dedicated Admin Login (`/admin/login`):** Reuses `POST /api/v1/auth/login`, `useAuthStore`, and `apiClient`. Non-admin (`USER`) credential submissions are cleared locally and revoked via `POST /api/v1/auth/logout`, returning `"This account does not have administrator access."` Already-authenticated `ADMIN` users redirect to validated internal `/admin` routes; already-authenticated `USER` accounts remain on `/admin/login` with a notice and link back to `/passport` without forced logout.
- **Role-Based Route Guard (`AdminRoute`):** Protects `/admin` and `/admin/users`, waiting on `isRestoringSession` (and pending initial cookie restoration), redirecting unauthenticated visitors to `/admin/login`, redirecting non-admin `USER` accounts to `/passport` without logging them out, and permitting `ADMIN` sessions.
- **Admin Dashboard (`/admin`):** Displays the signed-in administrator's identity, `Dashboard` and `User Management` (`/admin/users`) navigation, and logout returning to `/admin/login`.
- **Admin User Management (`/admin/users`):**
  - Integrates `GET /api/v1/admin/users` with server-side search (`q`, debounced `300 ms`), role filter (`USER` | `ADMIN`), status filter (`ACTIVE` | `INACTIVE` | `BLOCKED` | `PENDING_VERIFICATION`), sorting (`createdAt` | `status` | `role` in `asc` | `desc`), and server-side pagination (`page >= 1`, `limit` `10` | `20` | `50`, max `50`).
  - Integrates `POST /api/v1/admin/users/:userId/suspend` (confirmation modal with optional audit `reason` validated up to `500` characters) and `POST /api/v1/admin/users/:userId/reactivate` (confirmation modal surfacing backend `422 INVALID_ACCOUNT_STATE` rules for pending verification, pending erasure, and completed erasure).
  - Uses TanStack Query (`adminUsersKeys`) with `keepPreviousData` during pagination/filtering and invalidates cached user-list queries upon mutation success without duplicating server state in Zustand.

---

## Verification & Tests

```bash
npm run lint    # Run ESLint across frontend sources and tests
npm test        # Run Vitest + React Testing Library suite
npm run build   # Type-check with tsc -b and build Vite production bundle
```
