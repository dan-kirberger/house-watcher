import os
import time


def test_info_and_identity(client):
    r = client.get("/api/info", headers={"Tailscale-User-Login": "pat@example.com", "Tailscale-User-Name": "Pat"})
    body = r.json()
    assert body["version"] == "test" and body["commit"] == "abc1234"
    assert body["hub"] == {"kind": "mock", "ok": True, "detail": "Demo devices (no Home Assistant configured)"}
    assert body["you"]["name"] == "Pat"


def test_home_is_seeded_from_example(client, settings):
    body = client.get("/api/home").json()
    assert body["error"] == "" and body["home"]["name"] == "Example house"
    assert (settings.home_dir / "home.yaml").exists()


def test_broken_home_keeps_last_good_one(client, settings):
    (settings.home_dir / "home.yaml").write_text("floors: [", "utf-8")
    body = client.post("/api/home/reload").json()
    assert "isn't valid YAML" in body["error"]
    assert body["home"]["name"] == "Example house"


def test_toggle_light_updates_state_and_websocket(client):
    with client.websocket_connect("/api/ws") as ws:
        hello = ws.receive_json()
        assert hello["type"] == "hello"
        before = {s["entity_id"]: s for s in hello["states"]}["light.hall"]["state"]
        r = client.post("/api/call", json={"entity_id": "light.hall", "service": "toggle"})
        assert r.status_code == 200
        msg = ws.receive_json()
        assert msg["type"] == "state" and msg["state"]["entity_id"] == "light.hall"
        assert msg["state"]["state"] != before


def test_brightness(client):
    r = client.post("/api/call", json={"entity_id": "light.hall", "service": "turn_on", "data": {"brightness_pct": 50}})
    assert r.json()["state"]["attributes"]["brightness"] == 128


def test_wall_switch_that_controls_lights(client):
    body = client.get("/api/home").json()["home"]
    dev = next(d for d in body["devices"] if d["entity_id"] == "switch.office_ceiling")
    assert dev["type"] == "light" and len(dev["fixtures"]) == 6
    r = client.post("/api/call", json={"entity_id": "switch.office_ceiling", "service": "turn_on"})
    assert r.json()["state"]["state"] == "on" and "brightness" not in r.json()["state"]["attributes"]


def test_cameras_are_listed_before_they_are_connected(client):
    body = client.get("/api/home").json()["home"]
    cam = next(d for d in body["devices"] if d["entity_id"] == "camera.hall")
    assert cam["type"] == "camera" and cam["fov"] == 100
    with client.websocket_connect("/api/ws") as ws:
        assert "camera.hall" not in {s["entity_id"] for s in ws.receive_json()["states"]}
    assert client.post("/api/call", json={"entity_id": "camera.hall", "service": "turn_off"}).status_code == 409


def test_calls_are_limited(client):
    assert client.post("/api/call", json={"entity_id": "light.nope", "service": "toggle"}).status_code == 404
    r = client.post("/api/call", json={"entity_id": "sensor.office_temperature", "service": "toggle"})
    assert r.status_code == 409 and "can't do toggle" in r.json()["detail"]
    r = client.post("/api/call", json={"entity_id": "switch.coffee_maker", "service": "turn_on", "data": {"brightness_pct": 5}})
    assert r.status_code == 409


def test_unknown_api_is_404_and_ui_explains_missing_build(client):
    assert client.get("/api/nope").status_code == 404
    r = client.get("/")
    assert r.status_code == 503 and "npm run build" in r.text


def test_home_files_404(client):
    assert client.get("/home-files/nope.glb").status_code == 404


def _wait_for(client, check, tries=100):
    """Poll /api/home until check(body) holds (the file watcher polls every 0.05 s in tests)."""
    for _ in range(tries):
        body = client.get("/api/home").json()
        if check(body):
            return body
        time.sleep(0.05)
    raise AssertionError(f"home never changed: {body}")


def test_edited_home_yaml_is_reloaded_and_pushed(client, settings):
    path = settings.home_dir / "home.yaml"
    with client.websocket_connect("/api/ws") as ws:
        assert ws.receive_json()["type"] == "hello"
        path.write_text(path.read_text("utf-8").replace("Example house", "Edited house"), "utf-8")
        _wait_for(client, lambda b: b["home"]["name"] == "Edited house")
        assert ws.receive_json() == {"type": "home"}

        path.write_text("floors: [", "utf-8")  # a broken save keeps the last good house
        body = _wait_for(client, lambda b: b["error"])
        assert "isn't valid YAML" in body["error"] and body["home"]["name"] == "Edited house"
        assert ws.receive_json() == {"type": "home"}


def test_deleted_home_yaml_is_not_replaced_by_the_example(client, settings):
    path = settings.home_dir / "home.yaml"
    path.unlink()
    body = _wait_for(client, lambda b: b["error"])
    assert "Can't read home.yaml" in body["error"] and not path.exists()


def test_model_url_changes_with_the_model(client, settings):
    path = settings.home_dir / "home.yaml"
    (settings.home_dir / "house.glb").write_bytes(b"one")
    path.write_text("model: house.glb\n" + path.read_text("utf-8"), "utf-8")
    first = _wait_for(client, lambda b: b["home"]["model"] == "house.glb")["home"]["model_url"]
    assert first.startswith("/home-files/house.glb?v=")
    os.utime(settings.home_dir / "house.glb", (1_000_000, 1_000_000))
    second = _wait_for(client, lambda b: b["home"]["model_url"] != first)["home"]["model_url"]
    assert second == "/home-files/house.glb?v=1000000000000000"
