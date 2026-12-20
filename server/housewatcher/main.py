"""HTTP + WebSocket API, and the built UI (web/dist).

Run: `uvicorn housewatcher.main:create_app --factory` (see server/dev.sh and the Dockerfile).
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from urllib.parse import quote

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .config import Settings, load
from .home import Home, HomeError, ensure_home, load_home, safe_file
from .hub import HassHub, Hub, HubError, MockHub

log = logging.getLogger("housewatcher")


def who(request: Request | WebSocket) -> dict[str, str]:
    """Who's calling, without logins: Tailscale Serve adds Tailscale-User-* headers; LAN callers are known by IP."""
    login = request.headers.get("tailscale-user-login") or ""
    ip = request.client.host if request.client else ""
    return {"login": login, "name": request.headers.get("tailscale-user-name") or login or ip, "ip": ip}


class CallBody(BaseModel):
    entity_id: str
    service: str
    data: dict[str, Any] = {}


Stamp = tuple[tuple[int, int] | None, ...]


def _stat(path: Path) -> tuple[int, int] | None:
    try:
        st = path.stat()
        return (st.st_mtime_ns, st.st_size)
    except OSError:
        return None


class AppState:
    def __init__(self, settings: Settings, hub: Hub) -> None:
        self.settings = settings
        self.hub = hub
        self.home: Home | None = None
        self.home_error = ""
        self.stamp: Stamp = ()  # what home.yaml (and the model) looked like at the last load

    @property
    def yaml_path(self) -> Path:
        return self.settings.home_dir / "home.yaml"

    def model_path(self) -> Path | None:
        return self.settings.home_dir / self.home.model if self.home and self.home.model else None

    def files_stamp(self) -> Stamp:
        model = self.model_path()
        return (_stat(self.yaml_path), _stat(model) if model else None)

    def reload_home(self) -> None:
        """Read home.yaml again. The example is only copied in at startup, never here: an editor that
        deletes and rewrites the file mid-save mustn't get the example house in between."""
        try:
            self.home = load_home(self.yaml_path)
            self.home_error = ""
            self.hub.watch(self.home)
        except HomeError as exc:  # keep the last good home, show the problem
            self.home_error = str(exc)
        self.stamp = self.files_stamp()
        self.hub.broadcast({"type": "home"})

    def home_body(self) -> dict:
        home = self.home.model_dump() if self.home else None
        if home and (model := self.model_path()):
            # A changed .glb gets a new URL, so browsers don't draw the cached one.
            home["model_url"] = f"/home-files/{quote(self.home.model)}?v={(_stat(model) or (0, 0))[0]}"
        return {"home": home, "error": self.home_error}

    async def watch_files(self) -> None:
        """Reload when home.yaml or the model changes. Polls the mtime: file watchers miss edits on
        Unraid user shares and over SMB. Waits until a change has settled for one poll, so a
        half-written save isn't read."""
        seen = self.stamp
        while True:
            await asyncio.sleep(self.settings.home_poll)
            now = self.files_stamp()
            if now != self.stamp and now == seen:
                log.info("home files changed, reloading")
                self.reload_home()
            seen = now


def create_app(settings: Settings | None = None, hub: Hub | None = None) -> FastAPI:
    s = settings or load()
    hub = hub or (HassHub(s.hass_url, s.hass_token) if s.hass_url else MockHub())
    st = AppState(s, hub)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        logging.basicConfig(level=logging.INFO, format="%(levelname)s:     %(name)s: %(message)s")
        s.data_dir.mkdir(parents=True, exist_ok=True)
        ensure_home(s.home_dir)
        st.reload_home()
        await hub.start()
        watcher = asyncio.create_task(st.watch_files()) if s.home_poll > 0 else None
        log.info("house-watcher %s: %s, home at %s", s.version, hub.status()["detail"], s.home_dir)
        yield
        if watcher:
            watcher.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await watcher
        await hub.stop()

    app = FastAPI(title="house-watcher", lifespan=lifespan)
    app.state.hw = st

    # ---- API ------------------------------------------------------------------
    @app.get("/api/info")
    def info(request: Request) -> dict:
        return {"version": s.version, "commit": s.commit[:7], "hub": hub.status(), "you": who(request)}

    @app.get("/api/home")
    def home() -> dict:
        return st.home_body()

    @app.post("/api/home/reload")
    def home_reload() -> dict:
        st.reload_home()
        return st.home_body()

    @app.get("/home-files/{path:path}")
    def home_file(path: str) -> FileResponse:
        try:
            return FileResponse(safe_file(s.home_dir, path), headers={"Cache-Control": "no-cache"})
        except HomeError as exc:
            raise HTTPException(404, str(exc))

    @app.get("/api/states")
    def states() -> dict:
        return {"hub": hub.status(), "states": list(hub.states.values())}

    @app.post("/api/call")
    async def call(body: CallBody, request: Request) -> dict:
        if not st.home or not st.home.device(body.entity_id):
            raise HTTPException(404, f"{body.entity_id} isn't in home.yaml.")
        try:
            await hub.call(body.entity_id, body.service, body.data)
        except HubError as exc:
            raise HTTPException(409, str(exc))
        log.info("%s: %s %s %s", who(request)["name"], body.service, body.entity_id, body.data or "")
        return {"ok": True, "state": hub.states.get(body.entity_id)}

    @app.websocket("/api/ws")
    async def ws(socket: WebSocket) -> None:
        """Live states: a {"type": "hello"} snapshot, then "state" and "hub" messages as they happen,
        and {"type": "home"} when home.yaml was reloaded (refetch /api/home)."""
        await socket.accept()
        q = hub.subscribe()
        recv: asyncio.Task | None = None
        try:
            await socket.send_json({"type": "hello", "hub": hub.status(), "states": list(hub.states.values())})
            recv = asyncio.create_task(socket.receive_text())  # only to notice the browser leaving
            while True:
                get = asyncio.create_task(q.get())
                done, _ = await asyncio.wait({get, recv}, return_when=asyncio.FIRST_COMPLETED)
                if recv in done:
                    get.cancel()
                    recv.result()  # raises WebSocketDisconnect when the browser left
                    recv = asyncio.create_task(socket.receive_text())
                    continue
                await socket.send_json(get.result())
        except WebSocketDisconnect:
            pass
        finally:
            hub.unsubscribe(q)
            if recv:
                recv.cancel()

    @app.api_route("/api/{rest:path}", methods=["GET", "POST", "PUT", "DELETE"], include_in_schema=False)
    def api_404(rest: str) -> None:
        raise HTTPException(404, f"No such API: /api/{rest}")

    # ---- UI (web/dist) ---------------------------------------------------------
    index = s.web_dist / "index.html"
    if (s.web_dist / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=s.web_dist / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def ui(path: str):
        file = (s.web_dist / path).resolve()
        if path and file.is_file() and file.is_relative_to(s.web_dist):
            return FileResponse(file)
        if index.is_file():
            return FileResponse(index, headers={"Cache-Control": "no-cache"})
        return HTMLResponse("<p>The UI isn't built. Run <code>cd web &amp;&amp; npm ci &amp;&amp; npm run build</code>.</p>", 503)

    return app
