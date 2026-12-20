# Shared patterns across the home-server repos

The owner's self-hosted apps have grown a common shape: [gifslop](https://github.com/dan-kirberger/gifslop),
[workhorse](https://github.com/dan-kirberger/workhorse), the `studio` app in
[3d-printing](https://github.com/dan-kirberger/3d-printing), and this repo. This page lists the
conventions they share and which repo is the reference for each, so a new app (or a new agent
session) can copy what works instead of reinventing it. When a pattern changes in one repo,
update it here and note which repos still use the old form.

## Repo and agent docs

| Pattern | Reference | Notes |
| --- | --- | --- |
| `AGENTS.md` for agents, `CLAUDE.md` containing only `@AGENTS.md` | gifslop, workhorse | Sections: what it is, Layout, Commands, How the owner wants it built, Design rules, Gotchas, Don't |
| `README.md` is user-facing (use, deploy, config); dev details live in AGENTS.md | all | |
| Handoff doc: *Start here* (state, next steps, what works), Open questions, History, Decisions, Lessons. **Read first, update last** | 3d-printing `docs/projects/` | Say how you know: **verified on Unraid** / **checked locally** / **assumed**. Here: `PLAN.md` |
| Step-by-step skills for agents | gifslop `.claude/skills/`, 3d-printing `.agents/skills/` | The two folder names differ; this repo follows gifslop (`.claude/skills/`) |
| Public repos: private data (photos, the house, tokens) lives on Unraid shares/appdata, never in git | 3d-printing, gifslop | Example data in the repo is made up |

## Stack

| Pattern | Reference | Notes |
| --- | --- | --- |
| Python 3.12 + FastAPI + uvicorn, managed with `uv` (`uv sync --locked` in CI) | all | |
| ruff: line length 130, rules `E F W I B UP`; pytest with FastAPI `TestClient` | gifslop, workhorse | |
| Settings from `<APP>_*` env vars, read in a `load()` function, never at import | studio `config.py` | gifslop reads at import and has to set env in conftest first: avoid |
| App factory `create_app(settings)` so tests build their own app | studio, workhorse | |
| Web UI with real state: React + Vite + TypeScript, vitest; built into the image | gifslop, house-watcher | Vite dev server proxies `/api` to the Python server |
| Small UI: plain ES modules + three.js from a CDN import map, no build step | studio, workhorse status page | |
| Pure logic in its own module with unit tests (`layers.ts`, `geometry.ts`) | gifslop, house-watcher | |

## Running on Unraid

| Pattern | Reference | Notes |
| --- | --- | --- |
| One Docker image: multi-stage (node builds the UI, python slim runs it) | gifslop | house-watcher uses `uv sync --locked` in the image like studio |
| CI publishes `ghcr.io/dan-kirberger/<app>` on `main`: `:latest`, a UTC date-time tag, `:sha-<commit>` | gifslop, studio, workhorse | The date-time version and commit are build args, shown in the app |
| Unraid template in the repo (`unraid/<app>.xml`), installed with `wget` into `templates-user/` | gifslop, studio | |
| Unraid 7 *Use Tailscale* + Serve: hostname per app, userspace networking, state in `/data/.tailscale_state` | gifslop, studio | Gives `https://<app>.<tailnet>.ts.net`; needs MagicDNS + HTTPS certs |
| LAN port per app | | gifslop 8765, workhorse 8770, house-watcher 8780, studio 8790 |
| App state in `/data` → `/mnt/user/appdata/<app>` | all | |
| Files written to a user share: mode 666/777 and owner 99:100, or SMB users can't delete them | studio | |
| `compose.yaml` as an alternative to the template | all | |

## Behaviour

| Pattern | Reference | Notes |
| --- | --- | --- |
| Identity without logins: `Tailscale-User-Login/-Name` headers from Serve, else IP | studio (simple), gifslop `who.py` (whois socket, nicknames) | |
| Optional remote services degrade gracefully and say so (status endpoint + chip in the UI) | gifslop GPU, house-watcher HA | |
| GPU jobs go to workhorse: `X-Token`, `X-Wait`, `503` + `Retry-After` + readable `detail`, capabilities in `/health` | workhorse | New GPU capability = new workhorse task, not a new service |
| Errors and refusals are sentences shown to people as-is | workhorse, house-watcher | |
| Judged blind: labels and visible state explain themselves | gifslop | |
| State in the URL hash so refresh and shared links land in the same place | gifslop, house-watcher | |
| Close enough, then make correction easy | gifslop | |

## Checking UIs

| Pattern | Reference | Notes |
| --- | --- | --- |
| `tools/ui-check.mjs`: dependency-free headless Chrome over CDP (navigate, click, drag, eval, screenshot) | gifslop | house-watcher's copy adds `--click-at`, `--storage` and software WebGL |
| Read the screenshot, don't just trust it saved | gifslop | |
| Phone layouts at 520 px wide (headless Chrome's minimum is about 500) | studio | |

## CI and housekeeping

| Pattern | Reference | Notes |
| --- | --- | --- |
| CI runs exactly the commands in AGENTS.md; `concurrency` cancels superseded runs | all | |
| Dependabot monthly for actions + uv (+ npm) | workhorse | |
| `.gitattributes`: `* text=auto eol=lf`, `.ps1` CRLF | workhorse | Windows dev box |
| Windows dev: `uv run python`, never bare `python`; Git Bash for `.sh` | all | |

## Candidates to share for real

Copied by hand today, worth extracting once a third copy appears:
- `tools/ui-check.mjs` (gifslop, house-watcher)
- Tailscale identity (`who()`), build identity (`version.py`)
- The GHCR image workflow, as a reusable workflow
- The Unraid template skeleton with Tailscale Serve

Options: the `dan-land` lab/server repo, a small dedicated repo with the scripts and a reusable
workflow, or a shared agent skill that holds this page and the templates. Not decided yet:
tracked in [house-watcher#8](https://github.com/dan-kirberger/house-watcher/issues/8).
