"""The device-state layer: live states of the devices in home.yaml, and service calls to change them.

Two hubs share one interface:
- `MockHub` (no HW_HASS_URL): in-memory fake devices, so the UI works with no Home Assistant.
- `HassHub`: Home Assistant's WebSocket API. It keeps one connection open, reconnects with
  backoff, and only tracks the entities listed in home.yaml.

States use Home Assistant's own shape ({entity_id, state, attributes, last_changed}) so the UI
doesn't care which hub it is talking to. Subscribers (browser WebSockets) get
{"type": "state", "state": {...}} and {"type": "hub", "hub": status()} messages.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
from datetime import UTC, datetime
from typing import Any

from .home import Home

log = logging.getLogger("housewatcher.hub")

# What a browser may ask for, per entity domain. Everyone on the tailnet can use the app, so it
# never forwards arbitrary Home Assistant services.
SERVICES: dict[str, set[str]] = {
    "light": {"toggle", "turn_on", "turn_off"},
    "switch": {"toggle", "turn_on", "turn_off"},
}
SERVICE_DATA: dict[str, set[str]] = {"light": {"brightness_pct", "color_temp_kelvin"}, "switch": set()}


class HubError(Exception):
    """A call that can't be done; the message is shown to people as-is."""


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def check_call(entity_id: str, service: str, data: dict[str, Any]) -> str:
    """Validate a service call from a browser; returns the entity's domain."""
    domain = entity_id.split(".", 1)[0]
    if service not in SERVICES.get(domain, set()):
        raise HubError(f"{entity_id} can't do {service}.")
    extra = set(data) - SERVICE_DATA.get(domain, set())
    if extra:
        raise HubError(f"{service} on {entity_id} doesn't take {', '.join(sorted(extra))}.")
    return domain


class Hub:
    kind = "base"

    def __init__(self) -> None:
        self.states: dict[str, dict[str, Any]] = {}
        self.watched: set[str] = set()
        self.ok = False
        self.detail = ""
        self._subs: set[asyncio.Queue] = set()

    # ---- lifecycle ------------------------------------------------------------
    def watch(self, home: Home) -> None:
        """Track the devices in this home (called at start and on every home reload)."""
        self.watched = {d.entity_id for d in home.devices}
        self.states = {k: v for k, v in self.states.items() if k in self.watched}

    async def start(self) -> None: ...

    async def stop(self) -> None: ...

    async def call(self, entity_id: str, service: str, data: dict[str, Any]) -> None:
        raise NotImplementedError

    # ---- fan-out --------------------------------------------------------------
    def status(self) -> dict[str, Any]:
        return {"kind": self.kind, "ok": self.ok, "detail": self.detail}

    def subscribe(self) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=500)
        self._subs.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue) -> None:
        self._subs.discard(q)

    def broadcast(self, msg: dict[str, Any]) -> None:
        """Send a message to every open browser (e.g. {"type": "home"} when home.yaml changed)."""
        self._publish(msg)

    def _publish(self, msg: dict[str, Any]) -> None:
        for q in list(self._subs):
            try:
                q.put_nowait(msg)
            except asyncio.QueueFull:  # a stalled browser; it resyncs on reconnect
                self._subs.discard(q)

    def _set_state(self, state: dict[str, Any]) -> None:
        if state["entity_id"] not in self.watched:
            return
        self.states[state["entity_id"]] = state
        self._publish({"type": "state", "state": state})

    def _set_status(self, ok: bool, detail: str) -> None:
        if (ok, detail) != (self.ok, self.detail):
            self.ok, self.detail = ok, detail
            self._publish({"type": "hub", "hub": self.status()})


class MockHub(Hub):
    """Pretend devices: lights and switches toggle, sensors hold a plausible value."""

    kind = "mock"

    def __init__(self) -> None:
        super().__init__()
        self.ok = True
        self.detail = "Demo devices (no Home Assistant configured)"

    def watch(self, home: Home) -> None:
        super().watch(home)
        for i, d in enumerate(home.devices):
            if d.entity_id in self.states or d.type == "camera":  # no pretend video: cameras say "not connected"
                continue
            attrs: dict[str, Any] = {"friendly_name": d.label}
            if d.type == "light":
                on = i % 2 == 0
                state = "on" if on else "off"
                if d.domain == "light":  # a plain on/off wall switch (switch.*) has no brightness
                    attrs |= {"brightness": 200 if on else None, "color_temp_kelvin": 2700 if on else None}
            elif d.type == "switch":
                state = "off"
            elif d.type == "binary_sensor":
                state = "off"
            elif "humid" in d.entity_id:
                state, attrs["unit_of_measurement"] = "45", "%"
            elif "temp" in d.entity_id:
                state, attrs["unit_of_measurement"] = "21.5", "°C"
            else:
                state = "0"
            self.states[d.entity_id] = {"entity_id": d.entity_id, "state": state, "attributes": attrs, "last_changed": _now()}

    async def call(self, entity_id: str, service: str, data: dict[str, Any]) -> None:
        domain = check_call(entity_id, service, data)
        cur = self.states.get(entity_id)
        if cur is None:
            raise HubError(f"{entity_id} isn't in home.yaml.")
        on = cur["state"] == "on"
        on = {"toggle": not on, "turn_on": True, "turn_off": False}[service]
        attrs = dict(cur["attributes"])
        if domain == "light":
            if "brightness_pct" in data:
                attrs["brightness"] = round(max(0, min(100, float(data["brightness_pct"]))) * 255 / 100)
                on = attrs["brightness"] > 0
            if "color_temp_kelvin" in data:
                attrs["color_temp_kelvin"] = int(data["color_temp_kelvin"])
            if on and not attrs.get("brightness"):
                attrs["brightness"] = 255
            if not on:
                attrs["brightness"] = None
        self._set_state({"entity_id": entity_id, "state": "on" if on else "off", "attributes": attrs, "last_changed": _now()})


class HassHub(Hub):
    """Home Assistant over its WebSocket API (https://developers.home-assistant.io/docs/api/websocket)."""

    kind = "hass"

    def __init__(self, url: str, token: str, *, reconnect_max_s: float = 60) -> None:
        super().__init__()
        self.url = url.rstrip("/")
        self.token = token
        self.reconnect_max_s = reconnect_max_s
        self.detail = "Connecting to Home Assistant…"
        self._ws: Any = None
        self._task: asyncio.Task | None = None
        self._next_id = 1
        self._pending: dict[int, asyncio.Future] = {}

    @property
    def ws_url(self) -> str:
        base = self.url.replace("https://", "wss://", 1).replace("http://", "ws://", 1)
        return f"{base}/api/websocket"

    async def start(self) -> None:
        self._task = asyncio.create_task(self._run(), name="hass")

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task

    def watch(self, home: Home) -> None:
        super().watch(home)
        if self._ws is not None:  # pick up newly added entities without waiting for a reconnect
            asyncio.get_running_loop().create_task(self._refresh())

    async def call(self, entity_id: str, service: str, data: dict[str, Any]) -> None:
        domain = check_call(entity_id, service, data)
        if entity_id not in self.watched:
            raise HubError(f"{entity_id} isn't in home.yaml.")
        if self._ws is None:
            raise HubError(f"Home Assistant isn't connected ({self.detail}).")
        res = await self._request(
            {
                "type": "call_service",
                "domain": domain,
                "service": service,
                "service_data": data,
                "target": {"entity_id": entity_id},
            }
        )
        if not res.get("success"):
            raise HubError(f"Home Assistant said no: {(res.get('error') or {}).get('message', 'unknown error')}")

    # ---- connection -----------------------------------------------------------
    async def _request(self, msg: dict[str, Any], timeout: float = 10) -> dict[str, Any]:
        mid = self._next_id
        self._next_id += 1
        fut = asyncio.get_running_loop().create_future()
        self._pending[mid] = fut
        try:
            await self._ws.send(json.dumps({"id": mid, **msg}))
            return await asyncio.wait_for(fut, timeout)
        except TimeoutError:
            raise HubError("Home Assistant didn't answer in time.")
        finally:
            self._pending.pop(mid, None)

    async def _refresh(self) -> None:
        with contextlib.suppress(Exception):
            res = await self._request({"type": "get_states"})
            for st in res.get("result") or []:
                self._set_state(st)

    async def _run(self) -> None:
        from websockets.asyncio.client import connect

        delay = 1.0
        while True:
            reader: asyncio.Task | None = None
            try:
                async with connect(self.ws_url, open_timeout=10, max_size=None) as ws:
                    if json.loads(await ws.recv()).get("type") != "auth_required":
                        raise ConnectionError("unexpected greeting")
                    await ws.send(json.dumps({"type": "auth", "access_token": self.token}))
                    reply = json.loads(await ws.recv())
                    if reply.get("type") != "auth_ok":
                        self._set_status(False, "Home Assistant rejected the access token (HW_HASS_TOKEN).")
                        await asyncio.sleep(self.reconnect_max_s)
                        continue
                    self._ws, self._next_id = ws, 1
                    reader = asyncio.create_task(self._read(ws))
                    await self._request({"type": "subscribe_events", "event_type": "state_changed"})
                    await self._refresh()
                    self._set_status(True, f"Connected to Home Assistant {reply.get('ha_version', '')}".strip())
                    delay = 1.0
                    await reader
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # network down, HA restarting, bad URL...
                log.info("hass connection: %s", exc)
                self._set_status(False, f"Can't reach Home Assistant at {self.url} ({exc.__class__.__name__}); retrying")
            finally:
                if reader:
                    reader.cancel()
                self._ws = None
                for fut in self._pending.values():
                    fut.cancel()
                self._pending.clear()
            await asyncio.sleep(delay)
            delay = min(delay * 2, self.reconnect_max_s)

    async def _read(self, ws: Any) -> None:
        async for raw in ws:
            msg = json.loads(raw)
            if msg.get("type") == "event":
                new = ((msg.get("event") or {}).get("data") or {}).get("new_state")
                if new:
                    self._set_state(new)
            elif msg.get("type") == "result" and (fut := self._pending.get(msg.get("id"))) and not fut.done():
                fut.set_result(msg)
        raise ConnectionError("Home Assistant closed the connection")
