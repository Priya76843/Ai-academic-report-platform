#!/bin/sh
# One image, two roles. SERVICE_ROLE selects what this container runs (Railway lesson from FitIQ: keep start
# commands in the image, not in dashboard-only settings). Local docker-compose overrides `command:` and never
# reaches this script.
#   api    : apply migrations, then serve the API on $PORT (Railway injects PORT; default 8000)
#   worker : Celery worker on the three queues
set -eu

ROLE="${SERVICE_ROLE:-api}"

case "$ROLE" in
  api)
    echo "entrypoint: running alembic upgrade head"
    alembic upgrade head
    echo "entrypoint: starting api on port ${PORT:-8000}"
    exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}" --proxy-headers --forwarded-allow-ips='*'
    ;;
  worker)
    echo "entrypoint: starting celery worker"
    exec celery -A app.workers.celery_app:celery_app worker \
      -Q ingestion,generation,export -l INFO --concurrency "${CELERY_CONCURRENCY:-2}"
    ;;
  *)
    echo "entrypoint: unknown SERVICE_ROLE '$ROLE' (expected api|worker)" >&2
    exit 64
    ;;
esac
