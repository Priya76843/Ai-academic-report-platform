# ADR-009 — Deployment platform for staging and first production

- **Date:** 2026-11-26
- **Status:** Accepted (founder decision in session, costed)
- **Owner:** Claude (architecture); founder approves changes

## Context

Slice 1 is feature-complete enough to put in front of interns and first test users. Ironhawks already pays for
Vercel Pro and Railway Pro seats (both with included usage) and runs FitIQ staging on them; FitIQ production is
on AWS. The platform is a modular monolith (FastAPI + Celery) with PostgreSQL/pgvector, Redis and S3-style object
storage, and a Vite SPA that authenticates with an httpOnly same-origin cookie (ADR-008).

## Decision

1. **Frontend on Vercel**, project `acamedia-web`, root `frontend`, framework Vite, Node 22. `vercel.json`
   rewrites `/api/*` server-side to the Railway API so the browser only ever sees one origin and the session
   cookie stays first-party; all other paths fall back to `index.html`. API responses are marked `no-store` at the
   edge so no cookie-bearing response is ever cached.
2. **Backend on Railway**, project `acamedia` (separate from `fitiq-dev`; the usage credit is per workspace so this
   costs nothing extra and keeps data and variables isolated). Services: `api`, `worker` (same image, role chosen by
   `SERVICE_ROLE`), `postgres` (`pgvector/pgvector:pg16` image with a volume — Railway's stock Postgres has no
   pgvector), `Redis` (stock). Variables reference each other (`${{postgres.…}}`, `${{Redis.REDIS_URL}}`).
3. **Object storage on AWS S3**, bucket `acamedia-staging` in `ap-south-1`, private, SSE-S3, CORS for the Vercel
   origins and localhost, accessed by a dedicated IAM user whose policy covers that bucket only. Railway Buckets were
   considered and rejected for now: the browser-to-bucket presigned PUT is the tested upload path and Railway
   documents its buckets as private with no public endpoint, so presigned browser uploads are unverified there.
4. **Staging deploys from `develop`** after CI passes; production will be a second Railway environment and a Vercel
   production domain fed from `main`, added when there is something to sell.

## Alternatives

- FitIQ pattern (API and Celery in one container): saves ~$1/month; rejected because ingestion/generation jobs are
  the heavy path of this product and the worker must be restartable and observable on its own.
- Railway Buckets: cheaper egress, inside one platform; revisit once presigned PUT + CORS from a browser is verified.
- AWS end to end (ECS/EC2): more control, more ops; not justified before the first paying users.

## Consequences

- Cost: inside existing seats. Workspace usage was $5 of the $20 Railway credit before acamedia; staging adds an
  estimated $3–6/month (FitIQ staging's five services cost $2.54 for the period). S3 under $1/month.
- Migrations run from the api container at start (`alembic upgrade head`). Fine with one replica; move to a
  pre-deploy command before scaling the api.
- Dashboard-only settings are avoided where possible: the start command lives in the image, the Dockerfile is found
  through `RAILWAY_DOCKERFILE_PATH` and builds from the repo root, Vercel's root directory and Git link were set
  through its REST API. Anything that had to be set in a dashboard is listed in `docs/runbooks/deploy-staging.md`.
- The root AWS keys used for provisioning must be deactivated after setup (see runbook); the app never holds them.
