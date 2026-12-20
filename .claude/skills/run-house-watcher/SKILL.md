---
name: run-house-watcher
description: Start, restart or rebuild the house-watcher dev server (:8000) and UI, and look at the 3D UI in a headless browser (desktop or phone size). Use before testing changes in the real app, after any web/src change that affects what people see, or when the app seems down or stale.
---

# Run and look at house-watcher locally

`server/dev.sh` serves the API and the built UI (`web/dist`) on **:8000**. State, including the
seeded `data/home/home.yaml`, goes to `data/` (git-ignored). Without `HW_HASS_URL` in `.env` it
runs demo devices, which is what you want for UI work. Python changes need a restart; UI changes
only need a rebuild and a page reload.

## Rebuild the UI

```sh
cd web && npm run typecheck && npx vite build
```

## (Re)start the server

Background shells of an agent session get killed after a while, so for anything long-lived start
it **detached**.

Windows (PowerShell):

```powershell
Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue |
  ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
New-Item -ItemType Directory -Force data | Out-Null
Start-Process -FilePath "C:\Program Files\Git\bin\bash.exe" -WindowStyle Hidden `
  -ArgumentList '-c "cd /c/path/to/house-watcher/server && ./dev.sh > ../data/server.log 2>&1"'
```

(Quote the whole `-c` string; use Git's bash, not `C:\Windows\System32\bash.exe`, which is WSL.)

Linux/macOS: `mkdir -p data && cd server && nohup ./dev.sh > ../data/server.log 2>&1 &`

## Check it

```sh
curl -s localhost:8000/api/info        # version, hub {kind, ok, detail}, who you are
curl -s localhost:8000/api/home        # the parsed home.yaml, or {"error": "..."}
curl -s -XPOST localhost:8000/api/call -H 'content-type: application/json' \
  -d '{"entity_id":"light.hall","service":"toggle"}'
```

## Look at the UI

`tools/ui-check.mjs` drives a throwaway headless Chrome with software WebGL. Then **read the
screenshot**; don't just trust that it saved.

```sh
node tools/ui-check.mjs --url "http://localhost:8000/#/?floor=1" --sleep 1500 --shot /tmp/house.png
# select a device, press its button, read the card
node tools/ui-check.mjs --url "http://localhost:8000/#/?sel=light.hall" --sleep 800 \
  --click "Turn off" --eval "document.querySelector('.card .state').innerText"
# placement mode: click the middle of the 3D view
node tools/ui-check.mjs --url "http://localhost:8000/#/?floor=1&edit=1" --sleep 1500 \
  --click-at canvas 0.4,0.5 --eval "document.querySelector('.panel .card').innerText" --shot /tmp/edit.png
# phone layout (headless Chrome won't go below ~500 px wide)
node tools/ui-check.mjs --size 520x900m --url "http://localhost:8000/" --sleep 1500 --shot /tmp/phone.png
```

The demo devices come from the example home.yaml (`light.hall`, `light.kitchen_pendants`,
`switch.coffee_maker`, ...). If `data/home/home.yaml` has been edited, use its entity ids.

## Clean up

Stop a server you started. Don't delete `data/home/` if it isn't the untouched example: it may
be the owner's real house description.
