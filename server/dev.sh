#!/usr/bin/env bash
# Dev server (Windows Git Bash / Linux / macOS): API + the built UI on :8000. Usage: ./dev.sh
# State (including your home.yaml) goes to ../data unless HW_DATA_DIR says otherwise.
# Without HW_HASS_URL it runs demo devices; to talk to the real Home Assistant, put
# HW_HASS_URL and HW_HASS_TOKEN in ../.env (git-ignored).
cd "$(dirname "$0")"
if [ -f ../.env ]; then
  set -a
  # shellcheck disable=SC1091
  . ../.env
  set +a
fi
export HW_DATA_DIR="${HW_DATA_DIR:-../data}"
exec uv run uvicorn housewatcher.main:create_app --factory --host 0.0.0.0 --port "${PORT:-8000}" "$@"
