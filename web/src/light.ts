// Where each light's light actually lands: out to its reach, stopped by walls, spilling through
// doors. Pure (no three.js); scene/LightPools.tsx draws it.
import { floorsByElevation, roomAt, WALL } from "./geometry";
import { isOpen, solidParts, type Span, wallSpans } from "./layout";
import type { Device, Floor, Home, Vec3 } from "./types";

export interface RingPoint {
  x: number;
  z: number;
  wall: number; // index into the fixture's walls it stopped at, -1 = ran out of reach
}

/** One bulb (or camera): where it is and the outline of the floor it lights (or sees). */
export interface Fixture {
  key: string;
  device: Device;
  floor: Floor;
  pos: Vec3;
  reach: number; // metres along the floor
  beam: number | null; // cone angle in degrees, null = all round
  walls: Span[]; // everything on this floor that stops light
  ring: RingPoint[]; // the lit area's outline, going round the bulb
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Guess how far a bulb lights the floor from its height (and cone), unless home.yaml says. */
export function reachOf(d: Device, height: number): number {
  if (d.reach) return d.reach;
  if (d.beam) return clamp(height * Math.tan((d.beam * Math.PI) / 360) * 1.25, 0.5, 6);
  return clamp(height * 1.6, 2, 4.5);
}

/** Every bulb in the house (a light's fixtures, or the light itself when it has none) and every camera. */
export function homeFixtures(home: Home): Fixture[] {
  const floors = floorsByElevation(home);
  const walls = new Map(floors.map((f) => [f.id, wallSpans(home, f.id).filter((s) => !isOpen(s))]));
  const out: Fixture[] = [];
  for (const device of home.devices) {
    const camera = device.type === "camera";
    if (device.type !== "light" && !camera) continue;
    const own = home.rooms.find((r) => r.id === device.room);
    const bulbs = !camera && device.fixtures?.length ? device.fixtures : [device.position];
    bulbs.forEach((p, i) => {
      const room = roomAt(home, p) ?? own;
      // A bulb outside every room (on an outside wall) belongs to its device's floor.
      const floor = floors.find((f) => f.id === room?.floor);
      if (!floor) return;
      const stops = walls.get(floor.id) ?? [];
      const pos = offWall(p, stops, room?.rect);
      const reach = camera ? (device.reach ?? 6) : reachOf(device, Math.max(pos[1] - floor.elevation, 0.3));
      const look = device.aim ?? [room ? (room.rect[0] + room.rect[2]) / 2 : pos[0], 0, room ? (room.rect[1] + room.rect[3]) / 2 : pos[2] + 1];
      const view = camera ? { towards: Math.atan2(look[2] - pos[2], look[0] - pos[0]), fov: ((device.fov ?? 90) * Math.PI) / 180 } : undefined;
      out.push({ key: `${device.entity_id}:${i}`, device, floor, pos, reach, beam: camera ? null : (device.beam ?? null), walls: stops, ring: castLight(pos[0], pos[2], reach, stops, view) });
    });
  }
  return out;
}

/** Wall lights are placed on (or in) the wall: nudge them out of it, into the room, so they shine. */
function offWall(p: Vec3, walls: Span[], room?: [number, number, number, number]): Vec3 {
  const gap = WALL / 2 + 0.05;
  const q: Vec3 = [...p];
  for (const w of walls) {
    const [across, along] = w.axis === "x" ? [2, 0] : [0, 2];
    const off = q[across] - w.at;
    if (q[along] < w.from - gap || q[along] > w.to + gap || Math.abs(off) >= gap) continue;
    const mid = room ? (w.axis === "x" ? (room[1] + room[3]) / 2 : (room[0] + room[2]) / 2) : w.at + off;
    q[across] = w.at + (Math.sign(mid - w.at) || 1) * gap;
  }
  return q;
}

/** The area visible from (x, z) within `reach`, as an outline: rays all round and at every wall end.
 * With a `view` (a camera), only the slice it faces, starting from the camera itself. */
export function castLight(x: number, z: number, reach: number, walls: Span[], view?: { towards: number; fov: number }): RingPoint[] {
  let angles: number[] = [];
  for (let i = 0; i < 120; i++) angles.push((i / 120) * 2 * Math.PI - Math.PI);
  for (const w of walls) {
    for (const end of [w.from, w.to]) {
      const [dx, dz] = w.axis === "x" ? [end - x, w.at - z] : [w.at - x, end - z];
      if (Math.hypot(dx, dz) > reach) continue;
      const a = Math.atan2(dz, dx);
      angles.push(a - 1e-4, a + 1e-4);
    }
  }
  const slice = view && view.fov < 2 * Math.PI - 0.01 ? view : null; // null = sees all round
  if (slice) {
    const half = slice.fov / 2;
    // As turns away from where it looks, so a slice across the +/-180 degree seam stays in order.
    angles = angles.map((a) => Math.atan2(Math.sin(a - slice.towards), Math.cos(a - slice.towards))).filter((a) => Math.abs(a) < half);
    angles = [-half, ...angles, half].sort((a, b) => a - b).map((a) => a + slice.towards);
  } else {
    angles.sort((a, b) => a - b);
  }
  const ring = angles.map((a) => {
    const [dx, dz] = [Math.cos(a), Math.sin(a)];
    let t = reach;
    let wall = -1;
    walls.forEach((w, i) => {
      const [across, along, o, s] = w.axis === "x" ? [dz, dx, z, x] : [dx, dz, x, z];
      if (Math.abs(across) < 1e-9) return;
      const hit = (w.at - o) / across;
      if (hit <= 1e-6 || hit >= t) return;
      const where = s + along * hit;
      if (where >= w.from - 1e-6 && where <= w.to + 1e-6) [t, wall] = [hit, i];
    });
    return { x: x + dx * t, z: z + dz * t, wall };
  });
  return slice ? [{ x, z, wall: -1 }, ...ring] : ring;
}

/** The lit walls: upright panels just off each wall the light stops at, for walls `height` tall. */
export function litWalls(f: Fixture, height: number): { a: [number, number]; b: [number, number]; y0: number; y1: number; normal: Vec3 }[] {
  const out: ReturnType<typeof litWalls> = [];
  const n = f.ring.length;
  for (let i = 0; i < n; i++) {
    const [p, q] = [f.ring[i], f.ring[(i + 1) % n]];
    if (p.wall < 0 || p.wall !== q.wall) continue;
    const w = f.walls[p.wall];
    const side = Math.sign((w.axis === "x" ? f.pos[2] : f.pos[0]) - w.at);
    const face = w.at + side * (WALL / 2 + 0.008);
    for (const [y0, y1] of solidParts(w.kind, height)) {
      out.push({
        a: w.axis === "x" ? [p.x, face] : [face, p.z],
        b: w.axis === "x" ? [q.x, face] : [face, q.z],
        y0: f.floor.elevation + y0,
        y1: f.floor.elevation + y1,
        normal: w.axis === "x" ? [0, 0, side] : [side, 0, 0],
      });
    }
  }
  return out;
}

/** Is (x, z) inside the area a fixture lights? */
export function lights(f: Fixture, x: number, z: number): boolean {
  let inside = false;
  f.ring.forEach((p, i) => {
    const q = f.ring[(i + 1) % f.ring.length];
    if (p.z > z !== q.z > z && x < ((q.x - p.x) * (z - p.z)) / (q.z - p.z) + p.x) inside = !inside;
  });
  return inside;
}

/** Roughly how lit a spot is, 0..1, with each light at its `level`. For furniture. */
export function lightAt(fixtures: Fixture[], level: (d: Device) => number, floor: string, x: number, z: number): number {
  let sum = 0;
  for (const f of fixtures) {
    const on = level(f.device);
    if (!on || f.floor.id !== floor || !lights(f, x, z)) continue;
    sum += on * (1 - (Math.hypot(x - f.pos[0], z - f.pos[2]) / f.reach) ** 2);
  }
  return Math.min(sum, 1);
}

/** Names of the rooms a light (or camera) reaches well into (not just a sliver through a door). */
export function roomsLit(home: Home, fixtures: Fixture[]): string[] {
  const names = home.rooms
    .filter(({ floor, rect: [x0, z0, x1, z1] }) => {
      let hits = 0;
      for (let i = 0; i < 100; i++) {
        const [x, z] = [x0 + ((x1 - x0) * ((i % 10) + 0.5)) / 10, z0 + ((z1 - z0) * (Math.floor(i / 10) + 0.5)) / 10];
        if (fixtures.some((f) => f.floor.id === floor && lights(f, x, z))) hits++;
      }
      return hits >= 20;
    })
    .map((r) => r.name);
  return [...new Set(names.filter(Boolean))];
}
