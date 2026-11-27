# Deploying staging (Vercel + Railway + S3)

Decision record: `docs/decisions/ADR-009-deployment-platform.md`. Staging tracks `develop`.

## Where things are

| Piece | Location |
|---|---|
| Frontend | Vercel project `acamedia-web` (team `viveksj2920s-projects`), root `frontend`, Vite, Node 22, GitHub `develop` as production branch → `https://acamedia-web-black.vercel.app` (the plain name was taken). Deployment protection is **off** so interns and testers can open it without a Vercel login. |
| API | Railway project `acamedia`, service `api`, GitHub `develop`, built from the repo root with `RAILWAY_DOCKERFILE_PATH=backend/Dockerfile` → `https://api-production-11a56f37.up.railway.app` |
| Worker | Railway service `worker`, same image, `SERVICE_ROLE=worker` |
| Database | Railway service `postgres` (`pgvector/pgvector:pg16`, volume at `/var/lib/postgresql/data`) |
| Redis | Railway service `Redis` (stock template) |
| Files | S3 bucket `acamedia-staging`, `ap-south-1`, private; IAM user `acamedia-staging-app` (bucket-only policy) |

The Railway environment is named `production` (Railway's default) but holds **staging**. Rename only together with
the domain, or leave it and remember.

## How a deploy happens

- Merge to `develop` → CI (`.github/workflows/ci.yml`) → Railway builds `backend/Dockerfile` for `api` and `worker`,
  Vercel builds `frontend`. Railway should be set to wait for CI checks (service settings → "Wait for CI"); confirm
  this in the dashboard after the first deploy.
- The image's entrypoint (`backend/docker-entrypoint.sh`) runs `alembic upgrade head` then uvicorn for the api, or
  Celery for the worker. Local `docker-compose.yml` overrides the command and never runs the entrypoint.
- Manual deploy without Git: from the repo root `railway up -s api` (and `-s worker`) and `vercel --prod`. Both CLIs
  are linked at the repo root (`.railway/`, `.vercel/`, git-ignored); the Vercel project's root directory is
  `frontend`, so running `vercel` from inside `frontend/` fails with "Root Directory does not exist".
- Build locally exactly as Railway does: `docker build -f backend/Dockerfile .` from the repo root (`.dockerignore`
  at the root keeps `frontend/`, `docs/`, tests and env files out of the context).

## Variables (names only; values live in Railway/Vercel)

Railway `api` and `worker`: `APP_ENV=staging`, `LOG_LEVEL`, `SECRET_KEY`, `COOKIE_SECURE=true`, `DATABASE_URL`
(reference to `postgres`), `REDIS_URL`/`CELERY_BROKER_URL`/`CELERY_RESULT_BACKEND` (references to `Redis` with
`/0`, `/1`, `/2`), `S3_REGION`, `S3_BUCKET`, `S3_ENDPOINT_URL` and `S3_PUBLIC_ENDPOINT_URL`
(`https://s3.ap-south-1.amazonaws.com`), `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `LLM_PROVIDER=fake`,
`EMBEDDING_PROVIDER=fake`, `SERVICE_ROLE` (`api` | `worker`), optional `CELERY_CONCURRENCY` (default 2).
Vercel: `VITE_API_MODE=real` (production and preview).

Rotate `SECRET_KEY` only with a planned logout of everyone (sessions are server-side, but the key may sign future
tokens). Rotate S3 keys by creating a second access key on the IAM user, updating Railway, then deleting the old one.

## Smoke test after every infra change

1. `curl -s https://api-production-11a56f37.up.railway.app/api/v1/health`
2. Open the Vercel URL, register, log in; in DevTools confirm the `session_id` cookie is `HttpOnly; Secure; SameSite=Lax`
   and that `/api/v1/auth/me` returns 200 from the **Vercel** origin (the rewrite is doing its job).
3. Create a project, open Setup, upload a logo: the browser PUTs straight to S3 (CORS), `complete` returns READY.
4. `GET /api/v1/projects/{id}/jobs` after an action that enqueues a job → the worker picks it up (status SUCCEEDED).

## Adding a Vercel preview origin to S3 CORS

Bucket CORS allows `https://acamedia-web-black.vercel.app`, `https://acamedia-*.vercel.app` (covers CLI previews
`acamedia-<hash>-<team>.vercel.app` and Git previews `acamedia-web-git-<branch>-<team>.vercel.app`; S3 permits one
wildcard per origin) and `http://localhost:5173`. Verified 2026-11-27: preflight 200 for those, 403 for a foreign origin. A custom domain must be added with `aws s3api put-bucket-cors`.

## Security notes

- Never commit `.vercel/`, `.railway/` or any credentials file (root `.gitignore` covers them).
- Provisioning on 2026-11-26 used the account's **root** access keys from the FitIQ credentials file. They are not
  stored in this repo or any platform. **Deactivate them in the AWS console** (IAM → Security credentials) now that
  the bucket and the IAM user exist; everything the app needs runs on `acamedia-staging-app`.
- The S3 access key JSON was saved to `~/.aws/acamedia-staging-app-key.json` on the founder's machine; delete it
  once confirmed in Railway.

## Known gaps

- No custom domain; cookies and CORS are bound to the default platform hostnames.
- No Railway healthcheck is configured (the CLI cannot set it and the public API rejects the CLI session token).
  Optional dashboard step on `api`: Settings → Deploy → Healthcheck path `/api/v1/health`.
- Railway "Wait for CI" (api and worker → Settings → Deploy) is a dashboard step. Until it is set, a push to
  `develop` builds on Railway in parallel with CI, so a red commit can reach staging for the few minutes until the
  fix lands.
