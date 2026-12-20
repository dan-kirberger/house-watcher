"""HassHub against a tiny fake of Home Assistant's WebSocket API."""

import asyncio
import json

import pytest
from websockets.asyncio.server import serve

from housewatcher.home import EXAMPLE, load_home
from housewatcher.hub import HassHub, HubError

TOKEN = "good-token"


class FakeHA:
    def __init__(self) -> None:
        self.states = {"light.hall": "off", "light.unlisted": "on"}
        self.calls: list[dict] = []
        self.conns: set = set()

    def state(self, entity_id: str) -> dict:
        return {"entity_id": entity_id, "state": self.states[entity_id], "attributes": {}, "last_changed": "now"}

    async def handler(self, ws) -> None:
        await ws.send(json.dumps({"type": "auth_required", "ha_version": "2026.12.0"}))
        auth = json.loads(await ws.recv())
        if auth.get("access_token") != TOKEN:
            await ws.send(json.dumps({"type": "auth_invalid", "message": "bad"}))
            return
        await ws.send(json.dumps({"type": "auth_ok", "ha_version": "2026.12.0"}))
        sub_id = None
        async for raw in ws:
            msg = json.loads(raw)
            if msg["type"] == "subscribe_events":
                sub_id = msg["id"]
                await ws.send(json.dumps({"id": msg["id"], "type": "result", "success": True, "result": None}))
            elif msg["type"] == "get_states":
                result = [self.state(e) for e in self.states]
                await ws.send(json.dumps({"id": msg["id"], "type": "result", "success": True, "result": result}))
            elif msg["type"] == "call_service":
                self.calls.append(msg)
                eid = msg["target"]["entity_id"]
                self.states[eid] = "on" if self.states[eid] == "off" else "off"
                await ws.send(json.dumps({"id": msg["id"], "type": "result", "success": True, "result": {}}))
                event = {"event_type": "state_changed", "data": {"entity_id": eid, "new_state": self.state(eid)}}
                await ws.send(json.dumps({"id": sub_id, "type": "event", "event": event}))


async def wait_for(cond, timeout: float = 5) -> None:
    async def loop():
        while not cond():
            await asyncio.sleep(0.02)

    await asyncio.wait_for(loop(), timeout)


def test_hass_hub_syncs_and_calls():
    async def main():
        ha = FakeHA()
        async with serve(ha.handler, "127.0.0.1", 0) as server:
            port = server.sockets[0].getsockname()[1]
            hub = HassHub(f"http://127.0.0.1:{port}", TOKEN)
            hub.watch(load_home(EXAMPLE))
            await hub.start()
            try:
                await wait_for(lambda: hub.ok)
                assert "2026.12.0" in hub.detail
                assert hub.states["light.hall"]["state"] == "off"
                assert "light.unlisted" not in hub.states  # only home.yaml devices are tracked
                await hub.call("light.hall", "toggle", {})
                await wait_for(lambda: hub.states["light.hall"]["state"] == "on")
                assert ha.calls[0]["domain"] == "light" and ha.calls[0]["service"] == "toggle"
                with pytest.raises(HubError):
                    await hub.call("light.hall", "set_color_of_universe", {})
            finally:
                await hub.stop()

    asyncio.run(main())


def test_hass_hub_reports_bad_token():
    async def main():
        ha = FakeHA()
        async with serve(ha.handler, "127.0.0.1", 0) as server:
            port = server.sockets[0].getsockname()[1]
            hub = HassHub(f"http://127.0.0.1:{port}", "wrong")
            await hub.start()
            try:
                await wait_for(lambda: "rejected" in hub.detail)
                assert not hub.ok
                with pytest.raises(HubError, match="isn't in home.yaml"):
                    await hub.call("light.hall", "toggle", {})
            finally:
                await hub.stop()

    asyncio.run(main())


def test_hass_hub_unreachable():
    async def main():
        hub = HassHub("http://127.0.0.1:9", TOKEN, reconnect_max_s=0.1)
        await hub.start()
        try:
            await wait_for(lambda: "Can't reach" in hub.detail)
        finally:
            await hub.stop()

    asyncio.run(main())
