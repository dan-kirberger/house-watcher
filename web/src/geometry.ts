// Pure helpers for the scene and HUD (no React, no three.js), so they can be unit tested.
import type { Device, EntityState, Floor, Home, Room, Vec3 } from "./types";

export const WALL = 0.12; // wall thickness, metres
export const CUT_HEIGHT = 1.0; // walls on the top visible floor are cut to this, dollhouse style

export interface Box {
  center: Vec3;
  size: Vec3;
}

/** The four walls around a room, as boxes standing on the floor at `elevation`. */
export function wallBoxes(rect: Room["rect"], elevation: number, height: number): Box[] {
  const [x0, z0, x1, z1] = rect;
  const y = elevation + height / 2;
  const w = x1 - x0;
  const d = z1 - z0;
  return [
    { center: [x0 + w / 2, y, z0], size: [w + WALL, height, WALL] },
    { center: [x0 + w / 2, y, z1], size: [w + WALL, height, WALL] },
    { center: [x0, y, z0 + d / 2], size: [WALL, height, d + WALL] },
    { center: [x1, y, z0 + d / 2], size: [WALL, height, d + WALL] },
  ];
}

export function floorsByElevation(home: Home): Floor[] {
  return [...home.floors].sort((a, b) => a.elevation - b.elevation);
}

/** Floors to draw when looking at `selected` ("" = all): it and everything below it. */
export function visibleFloors(home: Home, selected: string): Floor[] {
  const floors = floorsByElevation(home);
  const i = floors.findIndex((f) => f.id === selected);
  return i < 0 ? floors : floors.slice(0, i + 1);
}

/** Centre and size of the whole house, for framing the camera. */
export function homeBounds(home: Home): { center: Vec3; size: Vec3 } {
  if (!home.rooms.length) return { center: [0, 0, 0], size: [10, 3, 10] };
  const xs = home.rooms.flatMap((r) => [r.rect[0], r.rect[2]]);
  const zs = home.rooms.flatMap((r) => [r.rect[1], r.rect[3]]);
  const top = Math.max(...home.floors.map((f) => f.elevation + f.height));
  const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  return {
    center: [(minX + maxX) / 2, top / 2, (minZ + maxZ) / 2],
    size: [maxX - minX, top, maxZ - minZ],
  };
}

/** The room a point is in (inside its rectangle, between its floor and ceiling), if any. */
export function roomAt(home: Home, p: Vec3): Room | undefined {
  const floors = new Map(home.floors.map((f) => [f.id, f]));
  return home.rooms.find((r) => {
    const f = floors.get(r.floor);
    if (!f) return false;
    const [x0, z0, x1, z1] = r.rect;
    return p[0] >= x0 && p[0] <= x1 && p[2] >= z0 && p[2] <= z1 && p[1] >= f.elevation - 0.05 && p[1] <= f.elevation + f.height + 0.05;
  });
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** A home.yaml device line for a clicked point, ready to paste. */
export function deviceSnippet(p: Vec3, room: Room | undefined): string {
  const pos = p.map((n) => round2(n).toString()).join(", ");
  return `- { entity_id: light.CHANGE_ME, label: CHANGE ME, type: light, room: ${room?.id ?? "CHANGE_ME"}, position: [${pos}] }`;
}

export interface Look {
  on: boolean; // lit / switched on / triggered
  level: number; // 0..1 (light brightness; 1 for other "on" things)
  text: string; // short readable state, e.g. "On · 80%", "21.5 °C", "Unavailable"
  known: boolean; // false when there's no state yet or HA says unavailable
}

/** How a device should look given its live state. */
export function lookOf(device: Device, st: EntityState | undefined): Look {
  if (!st || st.state === "unavailable" || st.state === "unknown") {
    return { on: false, level: 0, text: st ? "Unavailable" : "No data", known: false };
  }
  const on = st.state === "on";
  if (device.type === "light") {
    const b = typeof st.attributes.brightness === "number" ? (st.attributes.brightness as number) / 255 : on ? 1 : 0;
    return { on, level: on ? b : 0, text: on ? `On · ${Math.round(b * 100)}%` : "Off", known: true };
  }
  if (device.type === "switch") return { on, level: on ? 1 : 0, text: on ? "On" : "Off", known: true };
  if (device.type === "binary_sensor") return { on, level: on ? 1 : 0, text: on ? "Open / active" : "Closed / clear", known: true };
  const unit = typeof st.attributes.unit_of_measurement === "string" ? ` ${st.attributes.unit_of_measurement}` : "";
  return { on: false, level: 0, text: `${st.state}${unit}`, known: true };
}

export const canToggle = (d: Device) => d.type === "light" || d.type === "switch";
