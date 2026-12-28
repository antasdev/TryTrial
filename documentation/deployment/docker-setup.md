# TryTrial – Docker Setup and Deployment Documentation

**Document Version:** 1.0  
**Project Name:** TryTrial  
**Related Documents:** [deployment-guide.md](file:///d:/workspace/trytrial/documentation/deployment/deployment-guide.md), [system-architecture.md](file:///d:/workspace/trytrial/documentation/architecture/system-architecture.md), [architectural-design.md](file:///d:/workspace/trytrial/documentation/architecture/architectural-design.md)

---

## 1. Introduction

TryTrial uses Docker to package its **React + Vite + Nginx** frontend and **NestJS + Prisma** backend into reproducible, self-contained runtime images.

### Purpose and Benefits of Dockerization

- **Consistent runtime environments:** Both frontend and backend build and run on pinned Node.js 24 and Nginx Alpine base images regardless of the host operating system.
- **Dependency isolation:** Production containers ship only compiled build artifacts and production runtime dependencies (`npm prune --omit=dev` in the backend and static assets on Nginx in the frontend).
- **Single-origin local container preview:** Nginx serves the compiled React SPA and reverse-proxies `/api/` traffic directly to the backend container over an internal Docker bridge network.
- **Externalized stateful services:** Application containers remain stateless while PostgreSQL runs in Neon Cloud and Redis runs in Upstash Cloud.

---

## 2. Docker Architecture

In the Dockerized setup, only the **frontend (Nginx)** and **backend (NestJS)** run as local Docker containers on a shared custom bridge network (`trytrial-network`). Managed data stores—**Neon PostgreSQL** and **Upstash Redis**—and external OAuth/SMTP providers live outside Docker in the cloud.

```mermaid
flowchart LR
    Browser["User Browser\n(http://localhost:8080)"]

    subgraph DockerHost["Docker Host (Bridge Network: trytrial-network)"]
        Frontend["trytrial-frontend (service: frontend)\nNginx Alpine (:80 -> host :8080)\nServes React SPA + Proxies /api/"]
        Backend["trytrial-backend (service: backend)\nNestJS 11 on Node 24 (:3000 -> optional host :3000)"]
        Frontend -->|"http://backend:3000/api/*"| Backend
    end

    subgraph CloudServices["External Cloud Services (Outside Docker)"]
        Neon["Neon PostgreSQL\n(Pooled DATABASE_URL over TLS)"]
        Upstash["Upstash Redis\n(rediss:// over TLS)"]
        Google["Google OAuth 2.0 / OIDC"]
        SMTP["SMTP Provider\n(Brevo Relay)"]
    end

    Browser -->|"HTTP :8080 (HTML/JS/CSS & /api/*)"| Frontend
    Backend -->|"Prisma 7 + @prisma/adapter-neon"| Neon
    Backend -->|"ioredis (TLS)"| Upstash
    Backend -->|"google-auth-library"| Google
    Backend -->|"Nodemailer"| SMTP
```

| Component | Hosted Where | Container / Service Name | Role |
|---|---|---|---|
| Frontend Web Server | Docker (`trytrial-network`) | `trytrial-frontend` / service `frontend` (`trytrial-frontend:latest`) | Serves built React SPA and reverse-proxies `/api/` requests |
| Backend API Server | Docker (`trytrial-network`) | `trytrial-backend` / service `backend` (`trytrial-backend:latest`) | Runs NestJS REST API, authentication, Prisma client, and Redis client |
| PostgreSQL Database | External Cloud (Neon) | Neon Lakebase Postgres | Primary persistent relational store |
| Redis Cache & Session Store | External Cloud (Upstash) | Upstash Managed Redis | Email OTPs, cooldowns, refresh-token families, revocation flags, OAuth state |

### Startup Ordering & Health Check Dependency

In [compose.yaml](file:///d:/workspace/trytrial/compose.yaml#L17-L44), the `backend` service defines a Node.js `healthcheck` probing `http://localhost:3000/health` (`interval: 10s`, `timeout: 5s`, `retries: 5`, `start_period: 15s`). The `frontend` service declares `depends_on: backend: condition: service_healthy`, ensuring Nginx does not start until NestJS passes its health check and can accept `/api/` proxy traffic.

---

## 3. Docker Project Structure

The Docker configuration lives across the repository root, `backend/`, and `frontend/`:

| File | Purpose |
|---|---|
| [compose.yaml](file:///d:/workspace/trytrial/compose.yaml) | Orchestrates the `backend` and `frontend` containers on the external `trytrial-network` bridge network with healthchecks and env injection. |
| [backend/Dockerfile](file:///d:/workspace/trytrial/backend/Dockerfile) | Two-stage build producing a lean Node.js 24 image running compiled NestJS (`dist/src/main`). |
| [backend/.dockerignore](file:///d:/workspace/trytrial/backend/.dockerignore) | Prevents host `node_modules`, build artifacts, logs, `.git`, and `.env*` secrets from entering the backend Docker build context. |
| [frontend/Dockerfile](file:///d:/workspace/trytrial/frontend/Dockerfile) | Two-stage build compiling the React + Vite app in Node.js 24 Alpine and serving static files with `nginx:alpine`. |
| [frontend/.dockerignore](file:///d:/workspace/trytrial/frontend/.dockerignore) | Prevents host `node_modules`, `dist`, coverage, logs, `.git`, and `.env*` files from entering the frontend Docker build context. |
| [frontend/nginx.conf](file:///d:/workspace/trytrial/frontend/nginx.conf) | Configures Nginx to serve the React SPA with `try_files` fallback and proxy `/api/` requests to `http://backend:3000`. |

---

## 4. Backend Dockerization

Defined in [backend/Dockerfile](file:///d:/workspace/trytrial/backend/Dockerfile). It uses a **two-stage Docker build** so TypeScript compilation, Prisma CLI generation, and `devDependencies` stay out of the final runtime layer where practical.

### Stage 1: `build` (`node:24-bookworm-slim`)

1. **Base image & working directory:** Starts from `node:24-bookworm-slim` and sets `WORKDIR /app`.
2. **Dependency & Prisma config copy:** Copies `package*.json`, `prisma/`, and `prisma7.config.ts` before the rest of the source tree so Docker caches `npm ci` unless manifests or Prisma files change.
3. **Dependency installation & Prisma Client generation:** Runs `RUN npm ci`. Because [backend/package.json](file:///d:/workspace/trytrial/backend/package.json#L11) defines `"postinstall": "prisma generate --config=prisma7.config.ts"`, `npm ci` automatically generates the Prisma Client into `generated/prisma` (configured in [schema.prisma](file:///d:/workspace/trytrial/backend/prisma/schema.prisma#L6-L10)).
4. **Source copy & TypeScript build:** Copies the remaining backend files (`COPY . .`) and runs `RUN npm run build` (`nest build`). Because [tsconfig.build.json](file:///d:/workspace/trytrial/backend/tsconfig.build.json) sets `rootDir: "."`, both `src/` and `generated/prisma/` compile under `/app/dist`.

### Stage 2: `production` (`node:24-bookworm-slim`)

1. **Runtime environment:** Sets `WORKDIR /app` and `ENV NODE_ENV=production`.
2. **Artifact copy:** Copies `package*.json` and `node_modules` from the `build` stage.
3. **Production dependency pruning:** Runs `RUN npm prune --omit=dev --ignore-scripts` to strip development packages (Jest, ESLint, Prettier, TypeScript, Nest CLI) without re-running `postinstall`.
4. **Compiled app copy:** Copies `/app/dist` (containing `dist/src/main.js` and `dist/generated/prisma`) from `build`.
5. **Port & entrypoint:** Declares `EXPOSE 3000` and launches the server with:
   ```dockerfile
   CMD ["node", "dist/src/main"]
   ```

> [!NOTE]
> The backend image does **not** run database migrations automatically on container startup. Run `prisma migrate deploy` separately against the target Neon database before rolling out schema changes.

---

## 5. Frontend Dockerization

Defined in [frontend/Dockerfile](file:///d:/workspace/trytrial/frontend/Dockerfile).

### Stage 1: `build` (`node:24-alpine`)

1. **Base image & working directory:** Uses `node:24-alpine` at `/app`.
2. **Dependency installation:** Copies `package*.json` and installs pinned dependencies via `RUN npm ci`.
3. **Vite production build:** Copies frontend source files (`COPY . .`) and runs `RUN npm run build` (`tsc -b && vite build`), outputting bundled static assets to `/app/dist`. Because [frontend/.dockerignore](file:///d:/workspace/trytrial/frontend/.dockerignore) excludes `.env` and `.env.*`, `VITE_API_BASE_URL` defaults at build time to `/api/v1` in [api.ts](file:///d:/workspace/trytrial/frontend/src/services/api.ts#L8-L12).

### Stage 2: `production` (`nginx:alpine`)

1. **Lightweight web server:** Uses `nginx:alpine` with no Node.js runtime in the final container (~103 MB total image size).
2. **Static file serving:** Copies `/app/dist` into `/usr/share/nginx/html`.
3. **Reverse proxy config:** Copies [frontend/nginx.conf](file:///d:/workspace/trytrial/frontend/nginx.conf) to `/etc/nginx/conf.d/default.conf`.
4. **Port & entrypoint:** Declares `EXPOSE 80` and runs `CMD ["nginx", "-g", "daemon off;"]` so Nginx stays in the foreground as container PID 1.

---

## 6. Nginx Reverse Proxy

[frontend/nginx.conf](file:///d:/workspace/trytrial/frontend/nginx.conf) handles both static React hosting and API proxying on port `80`:

```nginx
server {
    listen 80;
    server_name _;

    root /usr/share/nginx/html;
    index index.html;

    # Backend API proxy
    location /api/ {
        proxy_pass http://backend:3000;
        proxy_http_version 1.1;

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # React Router support
    location / {
        try_files $uri $uri/ /index.html;
    }

    add_header Referrer-Policy "no-referrer" always;
}
```

### How It Works

- **Single-origin API communication:** The React app calls `/api/v1/...` on the same origin (`http://localhost:8080`). Because `location /api/` uses `proxy_pass http://backend:3000;` (without a trailing URI path), Nginx preserves the full `/api/v1/...` path when forwarding to NestJS. The browser never needs cross-origin calls to port `3000` for REST requests.
- **Header forwarding:** Passes `Host`, `X-Real-IP`, `X-Forwarded-For`, and `X-Forwarded-Proto` over HTTP/1.1.
- **SPA routing (`try_files`):** Requests for client-side routes such as `/login`, `/register`, `/passport`, or `/auth/google/callback` do not exist as physical files under `/usr/share/nginx/html`. `try_files $uri $uri/ /index.html;` falls back to `index.html` so React Router renders the requested route.
- **Referrer privacy header:** Applies `Referrer-Policy: no-referrer` to responses.

---

## 7. Environment Variables and Secrets

### Backend Environment Variables

Defined and documented in [backend/.env.example](file:///d:/workspace/trytrial/backend/.env.example):

| Category | Variables | Notes |
|---|---|---|
| Runtime & Server | `NODE_ENV`, `PORT`, `FRONTEND_ORIGIN` | Docker image sets `ENV NODE_ENV=production`; `PORT` defaults to `3000`. |
| Database (Neon) | `DATABASE_URL`, `DIRECT_URL` | `DATABASE_URL` uses the Neon pooled host (`-pooler`); `DIRECT_URL` is used by Prisma CLI migrations. |
| Cache & Sessions | `REDIS_URL` | Upstash TLS connection (`rediss://...`). |
| Auth & Crypto | `JWT_ACCESS_SECRET`, `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_SECRET`, `JWT_REFRESH_EXPIRES_IN`, `OTP_HMAC_SECRET` | `JwtAuthTokenService` requires 32+ character distinct access/refresh secrets; `CryptoOtpService` requires a 64-char hex `OTP_HMAC_SECRET`. |
| Cookies & CORS | `COOKIE_SECURE`, `COOKIE_DOMAIN` | `AuthController` defaults `secure` cookies to `true` when `NODE_ENV=production` unless `COOKIE_SECURE=false` is explicitly set. |
| Google OAuth | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` | `GOOGLE_CALLBACK_URL` must match an Authorized redirect URI in Google Cloud Console. |
| Object Storage | `STORAGE_REGION`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`, `STORAGE_PUBLIC_BUCKET`, `STORAGE_PRIVATE_BUCKET`, `STORAGE_PUBLIC_BASE_URL`, `UPLOAD_TOKEN_SECRET` | AWS S3 in both development and production (separate buckets per environment; private bucket hosts staging uploads & private documents). |
| Email (SMTP) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | Brevo SMTP relay via Nodemailer. |

### Frontend Environment Variables

- [frontend/.env.example](file:///d:/workspace/trytrial/frontend/.env.example) documents `VITE_API_BASE_URL`.
- Inside the Docker image, `frontend/.dockerignore` excludes `.env` and `.env.*` so the build defaults `VITE_API_BASE_URL` to `/api/v1` ([api.ts](file:///d:/workspace/trytrial/frontend/src/services/api.ts#L8-L12)), matching Nginx's `location /api/` block.
- Never store backend secrets (JWT keys, database URLs, `GOOGLE_CLIENT_SECRET`, SMTP passwords) in `VITE_*` variables because Vite inlines `VITE_*` values into client JavaScript bundles.

### `.env.development`, `.env.example`, and `BACKEND_ENV_FILE`

- `.env.example` files contain sanitized placeholder templates and are safe to commit.
- Both `.gitignore` and `.dockerignore` exclude `.env` and `.env.*` (with `!.env.example` exceptions), ensuring secrets are never committed to Git or baked into Docker image layers (`docker history` would otherwise expose them).
- In [compose.yaml](file:///d:/workspace/trytrial/compose.yaml#L9-L14), `backend` loads `${BACKEND_ENV_FILE:-./backend/.env.development}` at runtime—defaulting to `backend/.env.development` for local Docker testing while letting another environment file (such as `./backend/.env`) be selected via `BACKEND_ENV_FILE` without modifying `compose.yaml`.
- Compose overrides `NODE_ENV=production`, `COOKIE_SECURE="false"`, and `FRONTEND_ORIGIN=http://localhost:8080` in `environment:` so local container testing works over `http://localhost:8080` while preserving `backend/.env.development` for local Vite development on `:5173`.
- Manage credentials safely by keeping development and production `.env` files separate, rotating secrets in provider dashboards whenever exposure is suspected, and never pasting or printing `.env` values in logs or terminals.

### Development vs. Docker Production Configuration

| Setting | Local Dev (`npm run start:dev`) | Local Docker Compose (`NODE_ENV=production`) |
|---|---|---|
| NestJS env source | Loads `backend/.env.development` via [app.module.ts](file:///d:/workspace/trytrial/backend/src/app.module.ts#L13-L17) | Reads injected container `process.env` (`${BACKEND_ENV_FILE:-./backend/.env.development}` + Compose `environment:`) |
| Frontend origin | `http://localhost:5173` (Vite dev server) | `http://localhost:8080` (Nginx container) |
| API routing | Vite dev proxy (`localhost:5173/api` → `localhost:3000`) | Nginx proxy (`localhost:8080/api/` → `backend:3000`) |
| Cookies (`COOKIE_SECURE`) | `false` (`NODE_ENV=development`) | **Set `COOKIE_SECURE=false` for local HTTP `http://localhost:8080`**; use `true` only behind HTTPS |

> [!CAUTION]
> Never run `docker compose config` (without `--quiet`) into shared terminals, logs, or screenshots when `env_file` contains real credentials—it expands and prints every loaded secret in plain text. Use `docker compose config --quiet` to validate syntax without printing variable values.

---

## 8. Docker Network

Docker's default `bridge` network does **not** provide automatic DNS resolution by container or service name. TryTrial uses a user-defined external bridge network named **`trytrial-network`**.

- **External network reuse in Compose:** [compose.yaml](file:///d:/workspace/trytrial/compose.yaml) declares `trytrial-network` with `external: true` and `name: trytrial-network` so Docker Compose attaches both services directly to the existing `trytrial-network` instead of creating a prefixed `trytrial_trytrial-network`.
- **Service discovery by service/container name:** On `trytrial-network`, Docker's embedded DNS resolves both the Compose service name **`backend`** and container name **`trytrial-backend`** to the backend container's internal IP address.
- **Why `nginx.conf` uses `backend:3000`:** [frontend/nginx.conf](file:///d:/workspace/trytrial/frontend/nginx.conf#L11) configures `proxy_pass http://backend:3000;`. Using `localhost:3000` inside `nginx.conf` would fail because `localhost` inside the frontend container refers to the Nginx container itself.
- **Container ports vs. host ports:**
  - Inside `trytrial-network`, Nginx connects to backend container port **`3000`**.
  - On the host machine, `trytrial-frontend` maps host port **`8080`** to container port **`80`** (`8080:80`).
  - `trytrial-backend` publishes `3000:3000` for direct host `/health` checks or OAuth callback URLs targeting `:3000`.

---

## 9. Build and Run Instructions

Run the following commands from the repository root (`d:\workspace\trytrial`) in **PowerShell**.

### Recommended: Docker Compose Workflow

Docker Compose builds both images, attaches them to `trytrial-network`, waits for the backend `/health` check to pass, and starts Nginx on port `8080`.

#### 1. Ensure the external Docker network exists (one-time setup)

```powershell
docker network create trytrial-network
```

*(If `trytrial-network` already exists, you can skip this step.)*

#### 2. Validate the Compose configuration without exposing secrets

```powershell
docker compose config --quiet
```

#### 3. Build the Compose images

```powershell
docker compose build
```

#### 4. Transition from legacy standalone containers (first-time switch only)

If any earlier standalone containers exist (`trytrial-backend`, `trytrial-backend-v5`, `trytrial-frontend-v1`), remove them before starting Compose so container names and ports `3000` / `8080` do not conflict:

```powershell
docker rm -f trytrial-backend trytrial-backend-v5 trytrial-frontend-v1
```

#### 5. Start the Compose stack

Uses `./backend/.env.development` by default (with `NODE_ENV=production`, `COOKIE_SECURE=false`, and `FRONTEND_ORIGIN=http://localhost:8080` configured in [compose.yaml](file:///d:/workspace/trytrial/compose.yaml)):

```powershell
docker compose up -d
```

To target another env file (such as `./backend/.env`) without modifying `compose.yaml`:

```powershell
$env:BACKEND_ENV_FILE = "./backend/.env"
docker compose up -d
```

#### 6. Verify running containers, logs, and backend health

```powershell
# Check Compose container status and health
docker compose ps

# Verify both containers appear on trytrial-network
docker network inspect trytrial-network --format "{{range .Containers}}{{.Name}} {{end}}"

# Follow logs from both services (or a single service)
docker compose logs -f
docker compose logs -f backend
docker compose logs -f frontend

# Check backend health endpoint on host port 3000
Invoke-RestMethod http://localhost:3000/health
```

Expected `/health` response from [app.controller.ts](file:///d:/workspace/trytrial/backend/src/app.controller.ts#L13-L16) and [app.service.ts](file:///d:/workspace/trytrial/backend/src/app.service.ts#L10-L15):

```text
status service
------ -------
ok     trytrial-backend
```

---

## 10. Application Testing

1. **Verify container statuses and health checks:**
   ```powershell
   docker compose ps
   ```
   Confirm `trytrial-backend` shows `(healthy)` on `3000:3000` and `trytrial-frontend` is `Up` on `8080:80`.
2. **Verify the frontend in a browser:**
   Open `http://localhost:8080`. Confirm the React app loads and direct navigation to routes such as `http://localhost:8080/login` returns `200` rather than `404` (verifying `try_files` in Nginx).
3. **Verify backend health directly:**
   ```powershell
   Invoke-RestMethod http://localhost:3000/health
   ```
4. **Verify frontend-to-backend communication through Nginx:**
   Test `/api/v1` endpoints through Nginx on `http://localhost:8080` to confirm requests resolve `http://backend:3000` and reach NestJS + Neon PostgreSQL:
   ```powershell
   # Unauthenticated protected route check (expects 401 UNAUTHORIZED JSON from NestJS)
   try { Invoke-WebRequest http://localhost:8080/api/v1/auth/me } catch { $_.Exception.Response.StatusCode }

   # Invalid login check (expects 401 INVALID_CREDENTIALS JSON rather than 500)
   try {
     Invoke-WebRequest -Method POST -Uri http://localhost:8080/api/v1/auth/login `
       -ContentType "application/json" `
       -Headers @{ Origin = "http://localhost:8080" } `
       -Body '{"email":"nonexistent@example.com","password":"InvalidPass123!"}'
   } catch { $_.Exception.Response.StatusCode }
   ```
   Or inspect Nginx logs while browsing `http://localhost:8080`:
   ```powershell
   docker compose logs --tail 50 frontend
   ```
5. **Verify Google OAuth with the Docker frontend origin:**
   - [compose.yaml](file:///d:/workspace/trytrial/compose.yaml) sets `FRONTEND_ORIGIN=http://localhost:8080`.
   - Ensure `GOOGLE_CALLBACK_URL` in the selected backend env file matches an Authorized redirect URI configured in Google Cloud Console (either `http://localhost:8080/api/v1/auth/google/callback` routed through Nginx, or `http://localhost:3000/api/v1/auth/google/callback` since port `3000` is published).
   - Click **Continue with Google** on `http://localhost:8080/login` and verify it redirects to `accounts.google.com` and returns to `http://localhost:8080/auth/google/callback`.
6. **Verify Neon PostgreSQL and Upstash Redis connectivity:**
   Watch `docker compose logs backend` for successful startup without `DATABASE_URL` or Redis connection errors, then test registration or login via `http://localhost:8080` (which writes/reads Neon Postgres via `PrismaService` and stores OTP/session state in Upstash via `RedisClientService`).

---

## 11. Container Management

### Docker Compose Commands (Recommended)

| Action | PowerShell Command | What It Does |
|---|---|---|
| Validate config safely | `docker compose config --quiet` | Validates `compose.yaml` syntax and variable resolution without printing secret values. |
| Build / rebuild images | `docker compose build` | Rebuilds `trytrial-backend:latest` and `trytrial-frontend:latest` from `./backend` and `./frontend`. |
| Start stack in background | `docker compose up -d` | Creates/starts `trytrial-backend` (waits until healthy) and `trytrial-frontend` on `trytrial-network`. |
| Rebuild and start | `docker compose up -d --build` | Rebuilds changed images and recreates affected containers in one command. |
| Stop containers | `docker compose stop` | Stops running Compose containers without removing them or their configuration. |
| Start stopped containers | `docker compose start` | Starts existing stopped Compose containers without recreating them. |
| Restart containers | `docker compose restart` | Restarts running Compose services (note: `.env*` file changes require `docker compose up -d --force-recreate`). |
| View running containers | `docker compose ps` | Lists Compose containers, health check status, and published host ports. |
| View backend logs | `docker compose logs -f backend` | Streams NestJS stdout/stderr logs from `trytrial-backend`. |
| View frontend logs | `docker compose logs -f frontend` | Streams Nginx access and error logs from `trytrial-frontend`. |
| Stop and remove containers | `docker compose down` | Stops and removes Compose-managed containers and Compose-created resources; **does not** remove the external `trytrial-network` or delete any data in external Neon PostgreSQL or Upstash Redis. |
| Remove built images | `docker rmi trytrial-frontend:latest trytrial-backend:latest` | Deletes the Compose-built images from local Docker storage once no containers reference them. |

---

## 12. Troubleshooting

| Issue | Likely Cause | Resolution |
|---|---|---|
| **`ECONNREFUSED`** | Target service/container is not listening on the requested port or interface (`localhost` IPv6 `::1` vs IPv4 `127.0.0.1`), or backend crashed on startup. | Check `docker compose ps` and `docker compose logs backend`; confirm backend started cleanly (`Nest application successfully started`). |
| **Port already allocated (`3000` or `8080`)** | Local `npm run start:dev`, legacy `trytrial-backend-v5` / `trytrial-frontend-v1` containers, or another service is already bound to port `3000` or `8080`. | Check with `Get-NetTCPConnection -LocalPort 3000,8080` and `docker ps -a`; stop/remove conflicting processes or legacy containers before `docker compose up -d`. |
| **Container name conflict** | An older stopped container (`trytrial-backend` or `trytrial-frontend`) already exists. | Run `docker rm -f trytrial-backend trytrial-frontend` before starting Compose. |
| **Backend health check failing** | NestJS failed startup validation, crashed, or took longer than `start_period` (`15s`) + retries before binding port `3000`, preventing `frontend` from starting. | Inspect `docker compose logs backend` and `docker inspect --format "{{json .State.Health}}" trytrial-backend` (without printing env) to see why `/health` is failing. |
| **Backend container exits unexpectedly** | Startup validation error in `JwtAuthTokenService`, `CryptoOtpService`, `GoogleOAuthService`, `NodemailerEmailSender`, or `PrismaService`. | Run `docker compose logs backend` to inspect the exact startup error message. |
| **Missing environment variables** | Missing `BACKEND_ENV_FILE` target, misspelled key in `.env*`, or `docker compose restart` used after editing `.env*`. | Verify the target env file exists and recreate the container (`docker compose up -d --force-recreate`) after `.env*` edits. |
| **Database connection failures** | Invalid/expired Neon `DATABASE_URL`, missing `?sslmode=require`, suspended Neon compute, or target database missing Prisma migrations. | Verify `DATABASE_URL` (pooled `-pooler` Neon URL) and confirm migrations have been applied to the targeted branch. |
| **Redis connection failures** | Invalid or rotated Upstash token in `REDIS_URL`, missing `rediss://` TLS scheme, or outbound network block. | Verify `REDIS_URL` uses `rediss://...` with the current Upstash password, then recreate `backend` (`docker compose up -d --force-recreate`) and inspect `docker compose logs backend`. |
| **Prisma generation errors** | `prisma/` or `prisma7.config.ts` missing from Docker build context, or `postinstall` skipped before `npm run build`. | Confirm `COPY prisma ./prisma`, `COPY prisma7.config.ts ./`, and `RUN npm ci` run in order inside [backend/Dockerfile](file:///d:/workspace/trytrial/backend/Dockerfile#L9-L13). |
| **Frontend API proxy errors (`404` or wrong target)** | `VITE_API_BASE_URL` baked incorrectly, or Nginx `location /api/` mismatched. | Ensure `.dockerignore` excludes local `.env` so Docker builds default `VITE_API_BASE_URL` to `/api/v1`. |
| **Docker network errors (`host not found in upstream`)** | `trytrial-network` missing or containers on different networks. | Ensure external `trytrial-network` exists (`docker network create trytrial-network`) and verify via `docker network inspect trytrial-network`. |
| **Nginx `502 Bad Gateway`** | Nginx reached `trytrial-network`, but `backend:3000` (`trytrial-backend`) is stopped, still booting, or crashed. | Check `docker compose ps` and `docker compose logs backend` to confirm NestJS is healthy on port `3000`. |
| **Google OAuth redirect mismatch / lost cookies** | `GOOGLE_CALLBACK_URL` does not match Google Cloud Console, `FRONTEND_ORIGIN` points to `:5173` instead of `:8080`, or `COOKIE_SECURE` defaults to `true` over HTTP. | Keep `FRONTEND_ORIGIN=http://localhost:8080` and `COOKIE_SECURE=false` for local HTTP Docker testing, and match `GOOGLE_CALLBACK_URL` in Google Cloud Console. |

---

## 13. Security Considerations

- **Never include secrets in Docker images:** Keep `.env` and `.env.*` excluded via `.dockerignore` and inject secrets only at runtime (`--env-file` or a cloud secret manager).
- **Separate development and production dependencies:** The backend uses `npm prune --omit=dev --ignore-scripts` and the frontend serves only static files via `nginx:alpine`, minimizing image attack surface.
- **Enforce HTTPS in production:** Terminate TLS in front of Nginx (reverse proxy, load balancer, or managed ingress) and set `COOKIE_SECURE=true` so `refreshToken`, `XSRF-TOKEN`, and `trytrial_oauth_state` cookies travel exclusively over HTTPS.
- **Avoid exposing unnecessary container ports:** In production behind Nginx or an ingress controller, do not publish backend port `3000` publicly on the host unless required; keep backend traffic internal on `trytrial-network`.
- **Prevent credential/token leakage in logs:** Keep Pino redaction active ([pino-app.logger.ts](file:///d:/workspace/trytrial/backend/src/infrastructure/logging/pino-app.logger.ts)) and never print `.env` values, JWTs, OAuth codes, OTPs, or cookies in container stdout/stderr.
- **Future container hardening (not yet implemented):** Run Node.js and Nginx as explicit non-root `USER`s in Dockerfiles and configure read-only filesystems or resource limits where appropriate.

---

## 14. Current Deployment Architecture and Limitations

### Current State (Implemented)

- **PostgreSQL** is hosted on **Neon Cloud** (accessed via Prisma 7 + `@prisma/adapter-neon`).
- **Redis** is hosted on **Upstash Cloud** (accessed via `ioredis` over TLS).
- **Frontend** (`trytrial-frontend:latest`) and **Backend** (`trytrial-backend:latest`) are containerized with multi-stage Dockerfiles and orchestrated via [compose.yaml](file:///d:/workspace/trytrial/compose.yaml) with a backend `/health` check and `restart: unless-stopped`.
- **Nginx** serves the React SPA and reverse-proxies `/api/` traffic to `backend:3000` over the external `trytrial-network`.

### Limitations and Required Additions for Full Production Deployment

The following are **not yet implemented** in the current repository and would be needed for production:

- **No TLS/HTTPS termination in Nginx:** [frontend/nginx.conf](file:///d:/workspace/trytrial/frontend/nginx.conf) listens only on plain HTTP port `80`.
- **No Dockerfile-embedded `HEALTHCHECK`:** Healthcheck orchestration is configured in [compose.yaml](file:///d:/workspace/trytrial/compose.yaml) for the backend service rather than inside the `Dockerfile`s themselves.
- **No automated migration step on deploy:** `prisma migrate deploy` must be executed separately in CI/CD before starting updated backend containers against production (e.g., AWS RDS).
- **Static single-upstream `proxy_pass`:** `proxy_pass http://backend:3000;` targets a single Compose `backend` service instance; multi-instance production load balancing would require an ingress load balancer or upstream configuration.
- **Observability pipelines:** Prometheus/Grafana/Loki log shipping from [deployment-guide.md](file:///d:/workspace/trytrial/documentation/deployment/deployment-guide.md) is not wired into the current Docker setup.
