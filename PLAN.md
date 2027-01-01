# house-watcher: plan and handoff

A lightweight, self-hosted web app that renders an interactive 3D "dollhouse" of the house: a
spatial dashboard to see and control smart-home devices live, built to grow into camera feeds
and rough pet-location tracking. Hosted on the Unraid server, used over Tailscale.

**Principles**
- **Clean over photorealistic.** A stylised low-poly model (.glb, or the built-in blockout from
  room rectangles) beats heavy scans or video projected onto geometry.
- **Local-first and resilient.** Device viewing and control work even when the GPU PC is off.
- **Modular and phased.** The 3D UI, the device-state layer and GPU computer vision are
  separate pieces that fail independently.

## Start here

**As of 2027-01-01:** Phase 1 has a working skeleton. It is **deployed on Unraid** and reachable over
Tailscale (demo devices), but has never talked to the real Home Assistant: HA itself still needs
setting up ([dan-land#11](https://github.com/dan-kirberger/dan-land/issues/11)).

**What works today**
- Blockout house from `home.yaml` rooms, orbit/zoom, floor cutaway (All / per floor), room labels: **checked locally**
- Device markers by type with on/off glow, sensor values, tap to toggle, device card with brightness: **checked locally** (demo devices)
- Placement mode: click a surface → `[x, y, z]`, the room it's in, and a home.yaml line to copy: **checked locally**
- Doors, windows, block furniture and full-height wireframe from `home.yaml`; light pools that stop at walls
  and spill through doors; *Show light reach*; wall switches with several `fixtures`: **checked locally**
  (example house, desktop + phone size in headless Chrome) + tests. Not on Unraid, not seen on a real GPU/phone
- Camera markers with view areas that stop at walls, listed before they're connected; glass sliders, railings,
  outdoor areas, half-level floors: **checked locally** (example house + the real draft) + tests
- The real house is drafted from a walkthrough video, on the `studio` share (`house-watcher/home/home.yaml`, with
  `NOTES.md` listing the guesses): **checked locally**, sizes **assumed** (no measurements yet), not on Unraid
- Live updates over `/api/ws`, demo hub (`MockHub`): **checked locally** + tests
- Saving `home.yaml` (or the .glb) updates open pages within ~2 s, no reload; a broken save keeps the
  last good house and shows the error banner ([#5](https://github.com/dan-kirberger/house-watcher/issues/5)):
  **checked locally** in headless Chrome + tests, merged (#15); not yet seen on Unraid. The .glb
  cache-busting is tested on the server only
- `HassHub` (Home Assistant WebSocket API: auth, get_states, state_changed, call_service, reconnect): **tested against a fake HA** only
- Phone layout (bottom sheet): **checked locally** in headless Chrome at 520 px
- Docker image builds and runs: **checked locally**. CI green and `ghcr.io/dan-kirberger/house-watcher:latest`
  published and anonymously pullable: **verified** 2026-12-20. Unraid template installed and the app
  open over Tailscale; home.yaml edited over SMB after fixing its permissions: **verified on Unraid** 2026-12-20

**The to-do list lives in GitHub issues.** [#9 Roadmap](https://github.com/dan-kirberger/house-watcher/issues/9)
lists them all in order; each issue has its own checklist and notes. Tick boxes there as work
lands, and keep this section's state summary true.

**Next steps, in order**
1. [dan-land#11](https://github.com/dan-kirberger/dan-land/issues/11) Set up Home Assistant (HA OS VM on
   Unraid, barely configured) and bring in the SmartThings devices; then finish
   [#1](https://github.com/dan-kirberger/house-watcher/issues/1) (URL + token, toggle a real light)
2. [#2](https://github.com/dan-kirberger/house-watcher/issues/2) The real house: owner measures a few rooms and answers the
   questions in `NOTES.md` on the share; fix the draft; update the Unraid container to this version **first**
   (older versions reject `type: camera`); then copy the draft to appdata, keeping the old file.
   How to redo it: [docs/walkthrough.md](docs/walkthrough.md)
3. Phase 1 features: [#3](https://github.com/dan-kirberger/house-watcher/issues/3) save placements,
   [#4](https://github.com/dan-kirberger/house-watcher/issues/4) more device types

## Architecture

```
[Browser / phone, LAN or Tailscale]
        │  HTTPS (Tailscale Serve) / HTTP :8780 · REST + WebSocket (/api/ws) · later WebRTC
┌───────▼─────────────── Unraid (Docker) ───────────────────────────────┐
│ house-watcher container                                               │
│   web/dist (React Three Fiber)  +  FastAPI (server/housewatcher)       │
│   /data/home/home.yaml (+ house.glb)   ← the private home registry    │
│        │ WebSocket API (token stays server-side)                      │
│   Home Assistant ───── devices          go2rtc / Frigate (Phase 2–3)  │
└───────────────────────────────────────────────┬───────────────────────┘
                                                │ LAN HTTP, sampled frames (Phase 3)
                          ┌─────────────────────▼──────────────────────┐
                          │ GPU PC: workhorse (separate repo)          │
                          │ new `detect` task, X-Token / 503 Busy      │
                          └────────────────────────────────────────────┘
```

- **Device state:** one server-side connection to Home Assistant's WebSocket API (`hub.py`),
  fanned out to browsers over `/api/ws`. Without `HW_HASS_URL` the app runs demo devices.
- **Control:** `POST /api/call {entity_id, service, data}`; only `toggle`/`turn_on`/`turn_off`
  on lights and switches that are in home.yaml (see `hub.SERVICES`).
- **The house:** `home.yaml` lists floors (elevation, height), rooms (`rect` on the floor plan)
  and devices (`entity_id`, type, room, `[x, y, z]`). Metres, Y up. With `model: house.glb`,
  that model is drawn instead of the blockout; meshes named `Floor_<id>` hide with cutaways.

## Phases

Checklists live in the issues; this is the shape.

1. **Interactive 3D shell and smart devices (MVP).** House from room rectangles or a `.glb`,
   cutaways, devices shown and switched in place, placement mode. Skeleton done (checked locally);
   remaining: [#3](https://github.com/dan-kirberger/house-watcher/issues/3),
   [#4](https://github.com/dan-kirberger/house-watcher/issues/4).
2. **Cameras** ([#6](https://github.com/dan-kirberger/house-watcher/issues/6)). Markers and view
   areas are done (v0.3). Left: connect them (make/model decides how); tap for a WebRTC live view (go2rtc) in a panel, never projected onto geometry.
3. **Where's the dog** ([#7](https://github.com/dan-kirberger/house-watcher/issues/7)). Room-level
   "last seen" pin from camera detections mapped to anchor points; no projection math.

## Open questions
- **Frigate** isn't set up yet. The owner plans to get it running and configured, probably as part
  of the `dan-land` lab/server repo. It detects `dog` out of the box and reports camera + zone to
  MQTT/HA, which could make Phase 3 mostly config. Fallback: a `detect` task in workhorse. Phases 2
  and 3 wait on it.
- Keep the SmartThings cloud integration, or move Zigbee/Z-Wave devices to a local USB radio on the
  HA VM for local-first control? Decide once the cloud setup works. See [dan-land#11](https://github.com/dan-kirberger/dan-land/issues/11).
- Is the blockout with openings and furniture good enough once it's the real house, or is a `.glb` worth it? See [#2](https://github.com/dan-kirberger/house-watcher/issues/2).
- Should editing the house from the app be limited to certain Tailscale logins? See [#3](https://github.com/dan-kirberger/house-watcher/issues/3).

## History
### v0.1: scaffold, 2026-12-20, checked locally
- **Why:** start the project with the same shape as the owner's other home-server apps.
- **Changed:** FastAPI server (home registry, demo + Home Assistant hubs, WebSocket fan-out), React
  Three Fiber UI (blockout, cutaway, devices, placement mode), Dockerfile, Unraid template, CI with
  GHCR publishing, AGENTS.md/PLAN.md, run skill, `tools/ui-check.mjs` from gifslop.
- **Result:** tests green (19 server, 6 web); UI checked in headless Chrome at desktop and phone
  sizes; image builds and serves. Not deployed. To-do list moved into GitHub issues #1–#9.

### v0.2: reload home.yaml on save, 2026-12-20, checked locally
- **Why:** make the edit-in-a-text-editor loop (VS Code over SMB on appdata) pleasant until #3 lands.
- **Changed:** the server polls the mtime/size of home.yaml and the model every `HW_HOME_POLL` s
  (1 s), reloads once a change has held for one poll, and pushes `{"type": "home"}` over `/api/ws`;
  pages refetch `/api/home` (also after a reconnect) and show a toast if the house changed. The model
  is served as `model_url` with `?v=<mtime>`. Reloads no longer re-seed the example if home.yaml is
  missing (only startup does), so a delete-and-rewrite save can't swap in the example house.
- **Result:** 22 server tests, web typecheck/tests/build green; checked in headless Chrome (edit,
  broken edit, manual *Reload home*).

### Deployed, 2026-12-20, verified on Unraid
- Template installed, app open over Tailscale with demo devices. The container runs as root, so its
  `home/` files needed `chown nobody:users` + `chmod ug+rw` before an SMB user could save them.
- Home Assistant turned out to be a Home Assistant OS VM on the Unraid box, mostly unconfigured; its
  devices are spread across a SmartThings hub and other apps. Setting it up became dan-land#11 (HA is shared infrastructure, so it is tracked there).

### v0.3: light reach, openings, furniture and camera views, 2027-01-01, checked locally
- **Why:** the owner is about to add wall switches to Home Assistant and wants to see which lights each
  one controls and what area they cover, in a house that is easier to recognise.
- **Changed:** `openings`, `furniture` and per-light `fixtures` / `reach` / `beam` in home.yaml (all optional, old
  files still load); shared walls are merged and split at openings; each bulb gets a lit area on floor and
  walls; *Show light reach* (`reach=1` in the URL); on/off switches used as lights get no brightness slider.
- **Also:** `camera` devices (`aim`, `fov`), `slider` and `railing` openings, `outdoor` rooms, unlabelled rooms, a
  closer starting view. A bulb outside every room now belongs to its device's floor.
- **Result:** 26 server and 18 web tests green; looked at in headless Chrome. The wireframe may settle
  [#20](https://github.com/dan-kirberger/house-watcher/issues/20), and the drop lines help with part of
  [#21](https://github.com/dan-kirberger/house-watcher/issues/21) (bigger tap targets are still to do); the owner decides.

## Decisions
- **Lit areas are worked out in 2D** (rays from each bulb against the floor's walls), drawn as thin surfaces
  with one small shader. Real lights with shadows would cost a shadow map per bulb and recompile shaders.
  Simplified: doors between rooms are always open, doors to outside shut, and furniture casts no shadow.
- **The walkthrough video is a reference, not a texture source.** Video gives layout; sizes come from
  measurements. Keeps the house low-poly and the footage private.
- **React Three Fiber + Vite + TypeScript** (gifslop's stack) over studio's no-build three.js
  modules: this UI has more state (live devices, HUD, placement, later camera panels), and
  typecheck + vitest in CI pay for the build step.
- **Python/FastAPI backend** (same as gifslop, studio, workhorse) as a thin proxy: it holds the HA
  token, limits what browsers can call, and fans one HA connection out to many browsers.
- **Blockout from room rectangles** as the default model: it works on day one with no 3D tools,
  stays clean, and a .glb can replace it later without changing the registry.
- **YAML registry in appdata**, not in git: this repo is public and the file describes the real house.
- **Emissive glow, not real lights**, for lit devices: constant light count, no shader recompiles.
- **Phase 3 GPU work goes in workhorse** rather than a new GPU service: it already handles
  scheduling, VRAM, pausing for games and the busy contract.
- **Poll the file's mtime, not a file watcher**, for home.yaml edits: inotify misses changes on
  Unraid user shares and over SMB. A 1 s stat of two files costs nothing.
- **Port 8780** on the LAN (gifslop 8765, workhorse 8770, studio 8790). Tailscale hostname `house`.

## Lessons
- Files the container creates in appdata are root-owned; an SMB user can't save them until they're
  `nobody:users` with group write. (Could be done by the app on first start; not yet.)
- Use the HA VM's LAN IP in `HW_HASS_URL`; `homeassistant.local` (mDNS) doesn't resolve inside a container.
- Headless Chrome needs `--enable-unsafe-swiftshader --use-angle=swiftshader` for WebGL screenshots.
- drei `<Html>` overlays escape into the page's stacking context; give the canvas wrapper `z-index: 0`.
