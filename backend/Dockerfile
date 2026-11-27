# Build context is the REPOSITORY ROOT (so Railway can build it from a GitHub-connected service without a
# dashboard-only root-directory setting; Railway finds it via RAILWAY_DOCKERFILE_PATH=backend/Dockerfile).
#   local:   docker build -f backend/Dockerfile .
#   compose: build.context "." + build.dockerfile "backend/Dockerfile"
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 UV_SYSTEM_PYTHON=1
RUN apt-get update && apt-get install -y --no-install-recommends build-essential libpq5 && rm -rf /var/lib/apt/lists/*
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
WORKDIR /app
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY backend/ .
RUN uv sync --frozen --no-dev && chmod +x /app/docker-entrypoint.sh
ENV PATH="/app/.venv/bin:$PATH"
EXPOSE 8000
# SERVICE_ROLE=api (default) migrates then serves on $PORT; SERVICE_ROLE=worker runs Celery. See docker-entrypoint.sh
# and docs/runbooks/deploy-staging.md. docker-compose overrides `command:` for local development.
CMD ["/app/docker-entrypoint.sh"]
