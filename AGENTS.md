# AGENTS.md: working on house-watcher

house-watcher is a self-hosted web app: a clean, low-poly 3D "dollhouse" of the owner's house
that shows smart-home devices where they physically are, live, and switches them when tapped.
It runs as a Docker container on the Unraid server and is used over Tailscale (and the LAN) from
desktops and phones. Home Assistant is the source of device state. Later phases add camera
markers with live streams, and rough "where's the dog" tracking using the GPU PC.

**Read first, update last.** [PLAN.md](PLAN.md) is the handoff doc: vision, *Start here*, open
questions, decisions and history. Read *Start here* before changing anything. Before ending a
session that changed the project, update it: state, next steps, unfinished work, and how you
know (**verified on Unraid**, **checked locally**, or **assumed**). Anything said only in chat is lost.
The to-do list is GitHub issues, starting from
[#9 Roadmap](https://github.com/dan-kirberger/house-watcher/issues/9); tick their checklists as
work lands. `README.md` is the user-facing overview (setup, config). [docs/patterns.md](docs/patterns.md)
lists conventions shared with the owner's other repos (gifslop, workhorse, 3d-printing studio).

## Layout

```
server/housewatcher/   FastAPI app (Python 3.12, uv). No database: state lives in HW_DATA_DIR.
  main.py              HTTP + WebSocket API (/api/*), serves web/dist; create_app() factory
  config.py            HW_* env settings, read in load() (never at import)
  home.py              the home registry: home.yaml → Home (floors, rooms, devices), validation
  hub.py               device states + service calls: MockHub (demo) and HassHub (HA WebSocket API)
  example/home.yaml    made-up example house, copied to <data>/home/ on first start
server/tests/          pytest (test_hass.py runs HassHub against a fake HA WebSocket server)
web/src/               React 19 + Vite + TypeScript + React Three Fiber (three.js) + drei
  App.tsx              HUD: header, floor picker, side panel / phone bottom sheet, device card, placement
  scene/HouseScene.tsx Canvas, blockout house from room rectangles (or the owner's .glb), cutaway
  scene/DeviceMarker.tsx  one device: shape by type, glow by state, label
  scene/LightPools.tsx what each bulb lights (shader on thin surfaces over floor and walls), reach outline
  geometry.ts          pure helpers (visible floors, room at point, state → look) + tests
  layout.ts            walls with openings, full-height wireframe, block furniture (pure) + tests
  light.ts             each bulb's lit area: reach, blocked by walls, through doors (pure) + tests
  url.ts               view state in the URL hash
  api.ts               REST calls + useLive() WebSocket hook
tools/ui-check.mjs     headless Chrome driver for looking at the UI (software WebGL)
unraid/                Unraid template (Tailscale Serve) + icon; CI publishes ghcr.io image
```

## Commands

```sh
# server
cd server && uv sync && uv run ruff check housewatcher tests && uv run ruff format --check housewatcher tests && uv run pytest -q
./dev.sh                     # API + built UI on :8000; demo devices unless ../.env has HW_HASS_URL/TOKEN
# web
cd web && npm ci && npm run typecheck && npm test && npm run build   # build → web/dist, served by :8000
npm run dev                  # Vite on :5173, /api and /home-files proxied to :8000, for UI-only work
# image
docker build -t house-watcher:dev . && docker run --rm -p 8780:8000 house-watcher:dev
```

CI (`.github/workflows/ci.yml`) runs exactly these plus a Docker build, and publishes
`ghcr.io/dan-kirberger/house-watcher` from `main`. Keep it green.

Skills with step-by-step recipes live in `.claude/skills/` (any agent can read them):
`run-house-watcher` (start/restart the dev server, look at the UI headlessly).

## How the owner wants it built

- **Judged blind.** The owner tests by using it, without reading instructions. Labels and hints
  must explain themselves; show state (glow, colour, chips) rather than documenting it.
- **Clean over photorealistic.** Low-poly blockout or a simple .glb; clarity of layout and
  device placement beats realism. No video projected onto geometry.
- **Local-first and resilient.** Viewing and switching devices must keep working when the GPU
  PC is off, and say clearly (hub chip) when Home Assistant is unreachable. Optional services
  degrade gracefully, never take the app down.
- **State in the URL.** View state (floor, selected device, edit mode) lives in the hash query
  (`url.ts`), so a refresh or shared link lands in the same place. Use `history.replaceState`.
- **Close enough, then tweak.** Placement mode gives coordinates to paste; pet locations are
  room-level guesses with a timestamp. Make correction easy rather than chasing precision.
- **Phones matter.** Check the phone layout (bottom sheet) for any HUD change.

## Design rules

- **The home registry is private.** The real `home.yaml` and house model live in the data dir
  (Unraid appdata), never in this public repo. `server/housewatcher/example/home.yaml` stays a
  made-up house. Don't put the owner's entity ids, room names or floor plan in code, tests,
  commits, issues or PRs.
- **The server is the only thing that talks to Home Assistant.** The HA token never reaches the
  browser. Browsers can only call the allow-listed services in `hub.SERVICES` on entities that
  are in `home.yaml`; widen that list deliberately.
- **Both hubs share one interface** (`Hub` in hub.py) and HA's state shape. New device types:
  add to `DeviceType` (home.py and types.ts), `MockHub.watch`, `lookOf` and `DeviceMarker`.
- **A wall switch is a light.** `type: light` with `position` = the switch and `fixtures` = its bulbs,
  whatever domain the entity has. `canDim` decides whether it gets a brightness slider.
- **Coordinates:** metres, Y up (three.js), x east, z south; room `rect` is `[x0, z0, x1, z1]`.
  A .glb must use the same frame; meshes named `Floor_<id>` hide when that floor is cut away.
- **Errors are sentences for people.** `HomeError` and `HubError` messages are shown as-is.
- **GPU work goes to workhorse** (separate repo): add a task there with its `X-Token` / `X-Wait`
  / 503-`Busy` contract rather than running a second GPU service.

## Gotchas

- Windows dev box: use `uv run python` (no bare `python`), Git Bash for `dev.sh`.
- Headless Chrome needs SwiftShader for WebGL (ui-check.mjs passes the flags), and won't go
  narrower than about 500 px: check phone layouts at `--size 520x900m`.
- Material/light changes: don't add or remove three.js lights per device; a change in light
  count recompiles every shader (a visible stutter on toggle). Glow is emissive + halo, and light on
  floors and walls is `LightPools`' own shader, where a toggle only changes a uniform.
- drei `<Html>` labels are DOM; `.stage` has its own stacking context so they stay under the HUD.
- `useGLTF(url, false)`: Draco is off so nothing is fetched from Google's CDN; export the .glb
  without Draco compression.

## Don't

- Don't commit `data/`, `.env`, or anything describing the real house.
- Don't add a login system; identity comes from Tailscale Serve headers (`who()` in main.py).
- Don't expose arbitrary Home Assistant service calls to the browser.
