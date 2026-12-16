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
        Frontend["trytrial-frontend-v1\nNginx Alpine (:80 -> host :8080)\nServes React SPA + Proxies /api/"]
        Backend["trytrial-backend-v5\nNestJS 11 on Node 24 (:3000 -> optional host :3000)"]
        Frontend -->|"http://trytrial-backend-v5:3000/api/*"| Backend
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
| Frontend Web Server | Docker (`trytrial-network`) | `trytrial-frontend-v1` (`trytrial-frontend:v1`) | Serves built React SPA and reverse-proxies `/api/` requests |
| Backend API Server | Docker (`trytrial-network`) | `trytrial-backend-v5` (`trytrial-backend:v5`) | Runs NestJS REST API, authentication, Prisma client, and Redis client |
| PostgreSQL Database | External Cloud (Neon) | Neon Lakebase Postgres | Primary persistent relational store |
| Redis Cache & Session Store | External Cloud (Upstash) | Upstash Managed Redis | Email OTPs, cooldowns, refresh-token families, revocation flags, OAuth state |

---

## 3. Docker Project Structure

The Docker configuration lives across `backend/` and `frontend/`:

| File | Purpose |
|---|---|
| [backend/Dockerfile](file:///d:/workspace/trytrial/backend/Dockerfile) | Two-stage build producing a lean Node.js 24 image running compiled NestJS (`dist/src/main`). |
| [backend/.dockerignore](file:///d:/workspace/trytrial/backend/.dockerignore) | Prevents host `node_modules`, build artifacts, logs, `.git`, and `.env*` secrets from entering the backend Docker build context. |
| [frontend/Dockerfile](file:///d:/workspace/trytrial/frontend/Dockerfile) | Two-stage build compiling the React + Vite app in Node.js 24 Alpine and serving static files with `nginx:alpine`. |
| [frontend/.dockerignore](file:///d:/workspace/trytrial/frontend/.dockerignore) | Prevents host `node_modules`, `dist`, coverage, logs, `.git`, and `.env*` files from entering the frontend Docker build context. |
| [frontend/nginx.conf](file:///d:/workspace/trytrial/frontend/nginx.conf) | Configures Nginx to serve the React SPA with `try_files` fallback and proxy `/api/` requests to `http://trytrial-backend-v5:3000`. |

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
        proxy_pass http://trytrial-backend-v5:3000;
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

- **Single-origin API communication:** The React app calls `/api/v1/...` on the same origin (`http://localhost:8080`). Because `location /api/` uses `proxy_pass http://trytrial-backend-v5:3000;` (without a trailing URI path), Nginx preserves the full `/api/v1/...` path when forwarding to NestJS. The browser never needs cross-origin calls to port `3000` for REST requests.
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
| Object Storage | `STORAGE_ENDPOINT`, `STORAGE_REGION`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`, `STORAGE_PUBLIC_BUCKET`, `STORAGE_PRIVATE_BUCKET` | MinIO locally or AWS S3 in staging/production (Week 2+ storage integration). |
| Email (SMTP) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | Brevo SMTP relay via Nodemailer. |

### Frontend Environment Variables

- [frontend/.env.example](file:///d:/workspace/trytrial/frontend/.env.example) documents `VITE_API_BASE_URL`.
- Inside the Docker image, `frontend/.dockerignore` excludes `.env` and `.env.*` so the build defaults `VITE_API_BASE_URL` to `/api/v1` ([api.ts](file:///d:/workspace/trytrial/frontend/src/services/api.ts#L8-L12)), matching Nginx's `location /api/` block.
- Never store backend secrets (JWT keys, database URLs, `GOOGLE_CLIENT_SECRET`, SMTP passwords) in `VITE_*` variables because Vite inlines `VITE_*` values into client JavaScript bundles.

### `.env`, `.env.example`, and `--env-file`

- `.env.example` files contain sanitized placeholder templates and are safe to commit.
- Both `.gitignore` and `.dockerignore` exclude `.env` and `.env.*` (with `!.env.example` exceptions), ensuring secrets are never committed to Git or baked into Docker image layers (`docker history` would otherwise expose them).
- At container launch, Docker's `--env-file ./backend/.env` flag reads key-value pairs from the host file and injects them directly into container `process.env` at runtime.

### Development vs. Docker Production Configuration

| Setting | Local Dev (`npm run start:dev`) | Local Docker (`NODE_ENV=production`) |
|---|---|---|
| NestJS env source | Loads `backend/.env.development` via [app.module.ts](file:///d:/workspace/trytrial/backend/src/app.module.ts#L13-L17) | Reads injected container `process.env` (from `--env-file`) |
| Frontend origin | `http://localhost:5173` (Vite dev server) | `http://localhost:8080` (Nginx container) |
| API routing | Vite dev proxy (`localhost:5173/api` → `localhost:3000`) | Nginx proxy (`localhost:8080/api/` → `trytrial-backend-v5:3000`) |
| Cookies (`COOKIE_SECURE`) | `false` (`NODE_ENV=development`) | **Set `COOKIE_SECURE=false` for local HTTP `http://localhost:8080`**; use `true` only behind HTTPS |

---

## 8. Docker Network

Docker's default `bridge` network does **not** provide automatic DNS resolution by container name. TryTrial uses a user-defined bridge network named **`trytrial-network`**.

- **Service discovery by container name:** On `trytrial-network`, Docker's embedded DNS server resolves `trytrial-backend-v5` to the backend container's internal IP address.
- **Why `nginx.conf` uses `trytrial-backend-v5:3000`:** [frontend/nginx.conf](file:///d:/workspace/trytrial/frontend/nginx.conf#L11) configures `proxy_pass http://trytrial-backend-v5:3000;`. Therefore, the backend container **must** be named `trytrial-backend-v5` and attached to the same `trytrial-network` as `trytrial-frontend-v1`. Using `localhost:3000` inside `nginx.conf` would fail because `localhost` inside the frontend container refers to the Nginx container itself.
- **Container ports vs. host ports:**
  - Inside `trytrial-network`, Nginx connects to backend container port **`3000`**.
  - On the host machine, `trytrial-frontend-v1` maps host port **`8080`** to container port **`80`** (`-p 8080:80`).
  - `trytrial-backend-v5` can publish `-p 3000:3000` for direct host `/health` checks or OAuth callback URLs targeting `:3000`, or omit `-p 3000:3000` if all traffic enters through Nginx on `:8080`.

---

## 9. Build and Run Instructions

Run the following commands from the repository root (`d:\workspace\trytrial`) in **PowerShell**.

### 1. Create the Docker network (one-time setup)

Creates the custom bridge network so `trytrial-frontend-v1` can resolve `trytrial-backend-v5` by name:

```powershell
docker network create trytrial-network
```

### 2. Build the backend image

Builds `trytrial-backend:v5` using `backend/Dockerfile` and the `backend/` build context:

```powershell
docker build -t trytrial-backend:v5 ./backend
```

### 3. Build the frontend image

Builds `trytrial-frontend:v1` using `frontend/Dockerfile` and the `frontend/` build context:

```powershell
docker build -t trytrial-frontend:v1 ./frontend
```

### 4. Start the backend container

Starts `trytrial-backend-v5` attached to `trytrial-network`, injects runtime variables from `backend/.env` without baking them into the image, and publishes port `3000`:

```powershell
docker run -d `
  --name trytrial-backend-v5 `
  --network trytrial-network `
  --env-file ./backend/.env `
  -p 3000:3000 `
  trytrial-backend:v5
```

> [!IMPORTANT]
> Make sure `backend/.env` sets `FRONTEND_ORIGIN=http://localhost:8080` and, if testing over plain HTTP (`http://localhost:8080`), sets `COOKIE_SECURE=false` so browser auth cookies are accepted without HTTPS.

### 5. Start the frontend container

Starts `trytrial-frontend-v1` on the same `trytrial-network` and exposes Nginx port `80` on host port `8080`:

```powershell
docker run -d `
  --name trytrial-frontend-v1 `
  --network trytrial-network `
  -p 8080:80 `
  trytrial-frontend:v1
```

### 6. Connect an already-created container to the network (if started without `--network`)

If either container was created on the default `bridge` network, attach it to `trytrial-network`:

```powershell
docker network connect trytrial-network trytrial-backend-v5
docker network connect trytrial-network trytrial-frontend-v1
```

### 7. Verify running containers, logs, and backend health

```powershell
# List running containers and published ports
docker ps

# Verify both containers appear on trytrial-network
docker network inspect trytrial-network --format "{{range .Containers}}{{.Name}} {{end}}"

# Inspect backend and frontend logs
docker logs -f trytrial-backend-v5
docker logs -f trytrial-frontend-v1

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

1. **Verify the frontend in a browser:**
   Open `http://localhost:8080`. Confirm the React app loads and direct navigation to routes such as `http://localhost:8080/login` does not return a `404` (verifying `try_files` in Nginx).
2. **Verify backend health directly:**
   ```powershell
   Invoke-RestMethod http://localhost:3000/health
   ```
3. **Verify frontend-to-backend communication through Nginx:**
   Test an unauthenticated `/api/v1` route on port `8080` (expecting a NestJS JSON envelope or HTTP redirect rather than an Nginx `502`/`404`):
   ```powershell
   # Should hit NestJS AuthController through Nginx and return 401/400 JSON or 302 for Google OAuth
   try { Invoke-WebRequest http://localhost:8080/api/v1/auth/me } catch { $_.Exception.Response.StatusCode }
   ```
   Or check Nginx access logs while browsing `http://localhost:8080`:
   ```powershell
   docker logs --tail 50 trytrial-frontend-v1
   ```
4. **Verify Google OAuth with the Docker frontend origin:**
   - Ensure `backend/.env` has `FRONTEND_ORIGIN=http://localhost:8080`.
   - Ensure `GOOGLE_CALLBACK_URL` in `backend/.env` matches an Authorized redirect URI configured in Google Cloud Console (either `http://localhost:8080/api/v1/auth/google/callback` routed through Nginx, or `http://localhost:3000/api/v1/auth/google/callback` if port `3000` is published).
   - Click **Continue with Google** on `http://localhost:8080/login` and verify it redirects to `accounts.google.com` and returns to `http://localhost:8080/auth/google/callback`.
5. **Verify Neon PostgreSQL and Upstash Redis connectivity:**
   Watch `docker logs trytrial-backend-v5` for successful startup without `DATABASE_URL` or Redis connection errors, then test registration or login via `http://localhost:8080` (which writes/reads Neon Postgres via `PrismaService` and stores OTP/session state in Upstash via `RedisClientService`).

---

## 11. Container Management

| Action | PowerShell Command | What It Does |
|---|---|---|
| Stop containers | `docker stop trytrial-frontend-v1 trytrial-backend-v5` | Sends `SIGTERM` and stops both containers without deleting them or their configuration. |
| Start existing containers | `docker start trytrial-backend-v5 trytrial-frontend-v1` | Starts previously created/stopped containers with their existing flags and `--env-file` environment. |
| Restart containers | `docker restart trytrial-backend-v5 trytrial-frontend-v1` | Stops and starts the containers (note: `--env-file` changes on disk require removing and re-running `docker run`, not `docker restart`). |
| Remove containers | `docker rm -f trytrial-frontend-v1 trytrial-backend-v5` | Deletes the container instances (required before reusing the same `--name` or changing `--env-file` / `-p` flags). |
| Remove images | `docker rmi trytrial-frontend:v1 trytrial-backend:v5` | Deletes the built images from local Docker storage once no containers reference them. |
| Rebuild backend after code changes | `docker build -t trytrial-backend:v5 ./backend` | Rebuilds `trytrial-backend:v5`, then remove and re-run `trytrial-backend-v5` to apply the new image. |
| Rebuild frontend after code changes | `docker build -t trytrial-frontend:v1 ./frontend` | Rebuilds `trytrial-frontend:v1`, then remove and re-run `trytrial-frontend-v1`. |

---

## 12. Troubleshooting

| Issue | Likely Cause | Resolution |
|---|---|---|
| **`ECONNREFUSED`** | Target service/container is not listening on the requested port or interface (`localhost` IPv6 `::1` vs IPv4 `127.0.0.1`), or backend crashed on startup. | Check `docker ps` and `docker logs trytrial-backend-v5`; confirm backend started cleanly (`Nest application successfully started`). |
| **Port already allocated (`3000` or `8080`)** | Local `npm run start:dev`, another container, or another service is already bound to port `3000` or `8080`. | Check with `Get-NetTCPConnection -LocalPort 3000,8080` and `docker ps -a`; stop the conflicting local process or container before `docker run`. |
| **Backend container exits unexpectedly** | Startup validation error in `JwtAuthTokenService`, `CryptoOtpService`, `GoogleOAuthService`, `NodemailerEmailSender`, or `PrismaService`. | Run `docker logs trytrial-backend-v5` to inspect the exact startup error message. |
| **Missing environment variables** | Container started without `--env-file ./backend/.env`, misspelled key in `.env`, or `docker restart` used after editing `.env`. | Ensure `--env-file ./backend/.env` is passed to `docker run`; recreate the container (`docker rm -f` + `docker run`) after `.env` edits. |
| **Database connection failures** | Invalid/expired Neon `DATABASE_URL`, missing `?sslmode=require`, suspended Neon compute, or container network egress issue. | Verify `DATABASE_URL` in `backend/.env` (pooled `-pooler` Neon URL) and confirm host network connectivity to Neon. |
| **Prisma generation errors** | `prisma/` or `prisma7.config.ts` missing from Docker build context, or `postinstall` skipped before `npm run build`. | Confirm `COPY prisma ./prisma`, `COPY prisma7.config.ts ./`, and `RUN npm ci` run in order inside [backend/Dockerfile](file:///d:/workspace/trytrial/backend/Dockerfile#L9-L13). |
| **Frontend API proxy errors (`404` or wrong target)** | `VITE_API_BASE_URL` baked incorrectly, or Nginx `location /api/` mismatched. | Ensure `.dockerignore` excludes local `.env` so Docker builds default `VITE_API_BASE_URL` to `/api/v1`. |
| **Docker network errors (`host not found in upstream`)** | Containers are on different networks, or backend container is not named `trytrial-backend-v5`. | Ensure `trytrial-network` exists and both containers are attached (`docker network inspect trytrial-network`). |
| **Nginx `502 Bad Gateway`** | Nginx reached `trytrial-network`, but `trytrial-backend-v5:3000` is stopped, still booting, or crashed. | Check `docker ps` and `docker logs trytrial-backend-v5` to confirm NestJS is listening on port `3000`. |
| **Google OAuth redirect mismatch / lost cookies** | `GOOGLE_CALLBACK_URL` does not match Google Cloud Console, `FRONTEND_ORIGIN` points to `:5173` instead of `:8080`, or `COOKIE_SECURE` defaults to `true` over HTTP. | Set `FRONTEND_ORIGIN=http://localhost:8080`, set `COOKIE_SECURE=false` for local HTTP Docker testing, and match `GOOGLE_CALLBACK_URL` in Google Cloud Console. |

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
- **Frontend** (`trytrial-frontend:v1`) and **Backend** (`trytrial-backend:v5`) are containerized with multi-stage Dockerfiles.
- **Nginx** serves the React SPA and reverse-proxies `/api/` traffic to `trytrial-backend-v5:3000` over `trytrial-network`.

### Limitations and Required Additions for Full Production Deployment

The following are **not yet implemented** in the current repository and would be needed for production:

- **No `docker-compose.yml`:** Containers and `trytrial-network` are currently built and started with individual `docker` CLI commands.
- **No TLS/HTTPS termination in Nginx:** [frontend/nginx.conf](file:///d:/workspace/trytrial/frontend/nginx.conf) listens only on plain HTTP port `80`.
- **No Docker `HEALTHCHECK` directives or restart policies:** Neither Dockerfile defines `HEALTHCHECK`, and container commands above do not include `--restart unless-stopped` or an orchestrator (ECS, Cloud Run, Kubernetes).
- **No automated migration step on deploy:** `prisma migrate deploy` must be executed separately in CI/CD before starting updated backend containers.
- **Static container hostname in `nginx.conf`:** `proxy_pass http://trytrial-backend-v5:3000;` assumes a single backend container named `trytrial-backend-v5`; multi-instance load balancing would require an `upstream` block or platform service discovery.
- **Object storage & observability pipelines:** Week 2+ S3/MinIO object storage and Prometheus/Grafana/Loki log shipping from [deployment-guide.md](file:///d:/workspace/trytrial/documentation/deployment/deployment-guide.md) are not wired into the current Docker setup.
