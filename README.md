<img src="assets/icon.svg" width="64" height="64" alt="">

# house-watcher

A 3D dollhouse of your home. See your Home Assistant lights, plugs and sensors where they
actually are, glowing when they're on, and tap one to switch it. Peel floors away to look
inside, from a desktop or a phone. Live camera views and "where's the dog?" are planned
(see [PLAN.md](PLAN.md)).

It runs as one Docker container on an Unraid server and is used over Tailscale or the LAN.
Without Home Assistant configured it runs with demo devices, so you can try it right away.

## Using it

- **Look around:** drag to orbit, scroll or pinch to zoom, right-drag or two-finger drag to pan.
- **Floors:** *All* shows every floor with the top one cut away; pick a floor to see it and the
  floors under it.
- **Devices:** tap a light or plug to switch it. The side panel (bottom sheet on a phone) lists
  every device by room; pick one for its card, with brightness for lights.
- **Place devices:** click any floor or wall to get its `[x, y, z]`, the room it's in and a line
  to paste into `home.yaml`.
- The chip at the top right says where device states come from: *Demo devices*,
  *Home Assistant*, or *Home Assistant offline* (hover for why).

## Your house: home.yaml

On first start the app writes an example house to `<data>/home/home.yaml`
(`/mnt/user/appdata/house-watcher/home/home.yaml` on Unraid). Edit it to describe yours and save:
open pages pick up the change within a couple of seconds (a broken edit shows what's wrong and
keeps the last good house). The example explains every field. In short:

```yaml
name: Our house
floors:
  - { id: "1", name: Ground floor, elevation: 0, height: 2.6 }
rooms:      # rect: [x0, z0, x1, z1] in metres on the floor plan
  - { id: living, name: Living room, floor: "1", rect: [0, 0, 5.5, 4.5] }
devices:    # position: [x, y, z], y = height; get it from Place devices
  - { entity_id: light.living_room_lamp, label: Lamp, type: light, room: living, position: [1.0, 1.4, 1.0] }
```

Device types today: `light`, `switch`, `sensor`, `binary_sensor`. With `model: house.glb` (a file
next to home.yaml) the app draws your own model instead of the blocks; name meshes
`Floor_<id>` so cutaways can hide them, and export without Draco compression.

## Run it on Unraid

1. **Template:** in the Unraid terminal:
   ```sh
   wget -O /boot/config/plugins/dockerMan/templates-user/my-house-watcher.xml \
     https://raw.githubusercontent.com/dan-kirberger/house-watcher/main/unraid/house-watcher.xml
   ```
   then *Docker → Add Container → Template: house-watcher*.
2. **Home Assistant:** fill in *Home Assistant URL* (its LAN address, e.g.
   `http://192.168.1.10:8123`) and *Home Assistant token* (HA: your profile → Security →
   Long-lived access tokens). Leave them empty for demo devices. *Apply*.
3. **First start only:** the container log says *To authenticate, visit …*. Open it to add the
   `house` device to your tailnet, then turn on *Disable key expiry* for it in the Tailscale admin.
4. Open **https://house.&lt;tailnet&gt;.ts.net** (the container's WebUI menu entry), or
   `http://<unraid>:8780` on the LAN.

The template turns on Unraid 7's **Use Tailscale** with **Serve**, like gifslop and studio. This
needs MagicDNS and HTTPS certificates enabled for the tailnet.

**Updating:** pushes to `main` publish `ghcr.io/dan-kirberger/house-watcher:latest` (plus a
date-time tag shown in the app); Unraid's Docker tab then offers *apply update*.

### Configuration

| Variable | Default | |
| --- | --- | --- |
| `HW_HASS_URL` | empty | Home Assistant base URL; empty = demo devices |
| `HW_HASS_TOKEN` | empty | long-lived access token (stays on the server) |
| `HW_DATA_DIR` | `/data` (image), `data/` (dev) | app state and `home/` (home.yaml, model) |
| `HW_HOME_POLL` | `1` | seconds between checks of home.yaml and the model for edits; `0` = off |
| `TZ` | `America/Chicago` | log timestamps |

## Development

```sh
cd server && uv sync && ./dev.sh          # API + built UI on http://localhost:8000
cd web && npm ci && npm run build         # build the UI it serves
cd web && npm run dev                     # or Vite on :5173 with hot reload, API proxied to :8000
```

Put `HW_HASS_URL` / `HW_HASS_TOKEN` in a `.env` at the repo root (see `.env.example`) to use
the real Home Assistant locally. Conventions, layout and checks: [AGENTS.md](AGENTS.md).

### Secret scanning (gitleaks)

This repo uses a tracked Git pre-commit hook (`.githooks/pre-commit`) to block accidental secret commits on Windows, macOS, and Linux, plus a CI check (`.github/workflows/gitleaks.yml`).

- Install `gitleaks`: `winget install Gitleaks.Gitleaks` (Windows), `brew install gitleaks` (macOS), or from [gitleaks releases](https://github.com/gitleaks/gitleaks/releases) (Linux).
- Enable hooks once per clone: `git config core.hooksPath .githooks`.
- Emergency bypass: `SKIP_GITLEAKS=1 git commit ...`.
