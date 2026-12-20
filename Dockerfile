# house-watcher for the Unraid server. Build from the repo root: docker build -t house-watcher .

# ---- web UI
FROM node:22-bookworm-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# ---- app
FROM python:3.12-slim-bookworm
COPY --from=ghcr.io/astral-sh/uv:0.10.2 /uv /bin/uv
ENV UV_PROJECT_ENVIRONMENT=/opt/venv \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never
WORKDIR /app/server
COPY server/pyproject.toml server/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY server/ ./
RUN uv sync --locked --no-dev --no-editable
COPY --from=web /web/dist /app/web

ENV PATH=/opt/venv/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    HW_DATA_DIR=/data \
    HW_WEB_DIST=/app/web
# Build identity (CI passes these; shown in the app). Last, so they don't invalidate the layers above.
ARG HW_VERSION=dev
ARG HW_COMMIT=
ENV HW_VERSION=${HW_VERSION} \
    HW_COMMIT=${HW_COMMIT}

VOLUME /data
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/info', timeout=4)"
CMD ["uvicorn", "housewatcher.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]
