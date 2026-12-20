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
