import { describe, expect, it } from "vitest";
import { deviceSnippet, homeBounds, lookOf, roomAt, visibleFloors } from "./geometry";
import type { Device, Home } from "./types";
import { readView, viewHash } from "./url";

const home: Home = {
  name: "Test",
  model: null,
  floors: [
    { id: "2", name: "Up", elevation: 3, height: 2.5 },
    { id: "1", name: "Ground", elevation: 0, height: 2.6 },
  ],
  rooms: [
    { id: "a", name: "A", floor: "1", rect: [0, 0, 4, 3] },
    { id: "b", name: "B", floor: "2", rect: [0, 0, 4, 3] },
  ],
  devices: [],
};
const lamp: Device = { entity_id: "light.x", label: "X", type: "light", room: "a", position: [1, 1, 1] };

describe("geometry", () => {
  it("cuts away floors above the selected one", () => {
    expect(visibleFloors(home, "1").map((f) => f.id)).toEqual(["1"]);
    expect(visibleFloors(home, "").map((f) => f.id)).toEqual(["1", "2"]);
  });

  it("frames the whole house", () => {
    expect(homeBounds(home)).toEqual({ center: [2, 2.75, 1.5], size: [4, 5.5, 3] });
  });

  it("finds the room for a clicked point, by floor height too", () => {
    expect(roomAt(home, [1, 0, 1])?.id).toBe("a");
    expect(roomAt(home, [1, 3.2, 1])?.id).toBe("b");
    expect(roomAt(home, [9, 0, 9])).toBeUndefined();
    expect(deviceSnippet([1.234, 0, 1], roomAt(home, [1, 0, 1]))).toContain("room: a, position: [1.23, 0, 1]");
  });

  it("describes device states", () => {
    expect(lookOf(lamp, undefined)).toMatchObject({ known: false, text: "No data" });
    expect(lookOf(lamp, { entity_id: "light.x", state: "on", attributes: { brightness: 128 }, last_changed: "" })).toMatchObject({ on: true, text: "On · 50%" });
    const wallSwitch: Device = { ...lamp, entity_id: "switch.x" };
    expect(lookOf(wallSwitch, { entity_id: "switch.x", state: "on", attributes: {}, last_changed: "" })).toMatchObject({ on: true, level: 1, text: "On" });
    const cam: Device = { ...lamp, entity_id: "camera.x", type: "camera" };
    expect(lookOf(cam, undefined).text).toBe("Not connected yet");
    const temp: Device = { ...lamp, entity_id: "sensor.t", type: "sensor" };
    expect(lookOf(temp, { entity_id: "sensor.t", state: "21.5", attributes: { unit_of_measurement: "°C" }, last_changed: "" }).text).toBe("21.5 °C");
  });
});

describe("url", () => {
  it("round-trips the view", () => {
    const v = { floor: "2", sel: "light.x", edit: true, reach: true, cams: true };
    expect(readView(viewHash(v))).toEqual(v);
    expect(viewHash({ floor: "", sel: "", edit: false, reach: false, cams: false })).toBe("#/");
  });
});
