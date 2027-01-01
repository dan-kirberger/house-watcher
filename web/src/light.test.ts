import { describe, expect, it } from "vitest";
import { furnitureBoxes, solidParts, spanBoxes, wallSpans, wireframe } from "./layout";
import { homeFixtures, lightAt, lights, litWalls, reachOf, roomsLit } from "./light";
import type { Device, Home, Opening } from "./types";

// Two 4 x 4 rooms side by side, sharing the wall at x = 4.
const light: Device = { entity_id: "light.a", label: "A", type: "light", room: "a", position: [3, 2.4, 2], reach: 5 };
const house = (openings: Opening[] = [], devices: Device[] = [light]): Home => ({
  name: "Test",
  model: null,
  floors: [
    { id: "1", name: "Ground", elevation: 0, height: 2.5 },
    { id: "2", name: "Up", elevation: 3, height: 2.5 },
  ],
  rooms: [
    { id: "a", name: "A", floor: "1", rect: [0, 0, 4, 4] },
    { id: "b", name: "B", floor: "1", rect: [4, 0, 8, 4] },
    { id: "c", name: "C", floor: "2", rect: [0, 0, 4, 4] },
  ],
  openings,
  devices,
});
const door: Opening = { type: "door", floor: "1", at: [4.1, 2], width: 1 };

describe("walls", () => {
  it("merges shared walls and splits them at openings", () => {
    const plain = wallSpans(house(), "1");
    expect(plain).toHaveLength(5); // two long walls, two ends, one shared
    const middle = wallSpans(house([door]), "1").filter((s) => s.axis === "z" && s.at === 4);
    expect(middle.map((s) => [s.kind, s.from, s.to])).toEqual([
      ["wall", 0, 1.5],
      ["door", 1.5, 2.5],
      ["wall", 2.5, 4],
    ]);
  });

  it("knows a door to outside from one between rooms", () => {
    const spans = wallSpans(house([{ ...door, at: [0, 2] }]), "1");
    expect(spans.find((s) => s.kind === "front")).toMatchObject({ axis: "z", at: 0 });
  });

  it("draws only the solid part, up to the cut height", () => {
    expect(solidParts("door", 1)).toEqual([]);
    expect(solidParts("window", 1)).toEqual([[0, 0.85]]);
    expect(solidParts("window", 2.5)).toHaveLength(2);
    const [end] = wallSpans(house(), "2").filter((s) => s.axis === "x");
    expect(spanBoxes(end, 3, 1)[0].center[1]).toBeCloseTo(3.5);
    expect(wireframe([end], house().floors[1]).length % 6).toBe(0);
  });

  it("stands furniture on its floor, sofa back behind you", () => {
    const [seat, back] = furnitureBoxes({ kind: "sofa", room: "c", rect: [0, 0, 2, 1], facing: "s" }, 3);
    expect(back.center[2]).toBeLessThan(seat.center[2]);
    expect(seat.center[1] - seat.size[1] / 2).toBeCloseTo(3);
  });
});

describe("light", () => {
  it("stops at walls and spills through doors", () => {
    const [shut] = homeFixtures(house());
    expect(lights(shut, 1, 1)).toBe(true);
    expect(lights(shut, 5, 2)).toBe(false);
    const [open] = homeFixtures(house([door]));
    expect(lights(open, 5, 2)).toBe(true); // straight through the door
    expect(lights(open, 4.5, 3.8)).toBe(false); // round the corner
    expect(roomsLit(house([door]), [open])).toEqual(["A", "B"]);
    expect(roomsLit(house(), [shut])).toEqual(["A"]);
  });

  it("stays inside its reach and on its own floor", () => {
    const [f] = homeFixtures(house([], [{ ...light, reach: 1 }]));
    expect(lights(f, 2.5, 2)).toBe(true);
    expect(lights(f, 1, 2)).toBe(false);
    const [up] = homeFixtures(house([], [{ ...light, room: "c", position: [2, 5.3, 2] }]));
    expect(up.floor.id).toBe("2");
    expect(lightAt([up], () => 1, "1", 2, 2)).toBe(0);
    expect(lightAt([up], () => 1, "2", 2, 2)).toBe(1);
  });

  it("gives a wall switch one pool per bulb", () => {
    const d: Device = { ...light, position: [3.95, 1.2, 1], fixtures: [[1, 2.4, 1], [6, 2.4, 2]] };
    const fs = homeFixtures(house([], [d]));
    expect(fs.map((f) => f.pos[0])).toEqual([1, 6]);
    expect(roomsLit(house(), fs)).toEqual(["A", "B"]);
  });

  it("nudges a light on the wall into its room", () => {
    const [f] = homeFixtures(house([], [{ ...light, position: [4, 1.8, 2] }]));
    expect(f.pos[0]).toBeLessThan(3.95);
    expect(lights(f, 2, 2)).toBe(true);
    expect(lights(f, 5, 2)).toBe(false);
  });

  it("lights a porch outside every room", () => {
    const [f] = homeFixtures(house([], [{ ...light, position: [-0.5, 2.2, 2] }]));
    expect(lights(f, -2, 2)).toBe(true);
    expect(lights(f, 1, 2)).toBe(false);
  });

  it("paints the walls it stops at, on the lit side", () => {
    const [f] = homeFixtures(house());
    const shared = litWalls(f, 1).filter((w) => w.normal[0] === -1);
    expect(shared.length).toBeGreaterThan(0);
    expect(shared.every((w) => w.a[0] < 4 && w.y1 === 1)).toBe(true);
  });

  it("guesses reach from height and beam", () => {
    const d = { ...light, reach: null };
    expect(reachOf(d, 2.5)).toBeCloseTo(4);
    expect(reachOf({ ...d, beam: 60 }, 2.5)).toBeLessThan(2);
  });

  it("passes over railings but not through glass doors, and decks have no walls", () => {
    const rail = homeFixtures(house([{ ...door, type: "railing" }]));
    expect(lights(rail[0], 5, 2)).toBe(true);
    const h = house([{ type: "slider", floor: "1", at: [2, 0], width: 2 }]);
    h.rooms.push({ id: "deck", name: "Deck", floor: "1", rect: [0, -3, 4, 0], outdoor: true });
    expect(wallSpans(h, "1").some((s) => s.at === -3)).toBe(false);
    expect(wallSpans(h, "1").find((s) => s.kind === "slider")).toMatchObject({ from: 1, to: 3 });
    expect(roomsLit(h, homeFixtures(h))).toEqual(["A"]);
  });

  it("gives a camera only the slice it faces, stopped by walls", () => {
    const cam = (aim: [number, number, number]): Device => ({ entity_id: "camera.a", label: "C", type: "camera", room: "a", position: [3.8, 2, 2], aim, fov: 90 });
    const [west] = homeFixtures(house([door], [cam([0, 0, 2])])); // straight across the +/-180 degree seam
    expect(lights(west, 1, 1.5)).toBe(true);
    expect(lights(west, 1, 2.5)).toBe(true);
    expect(lights(west, 3.7, 0.5)).toBe(false); // beside it
    expect(lights(west, 5, 2)).toBe(false); // behind it
    const [east] = homeFixtures(house([door], [cam([8, 0, 2])]));
    expect(lights(east, 6, 2)).toBe(true);
    expect(lights(east, 1, 2)).toBe(false);
  });
});
