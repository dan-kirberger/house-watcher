// The blockout's shapes, worked out from home.yaml: walls with doors and windows cut in, the
// full-height wireframe above them, and block furniture. Pure, like geometry.ts.
import { type Box, WALL } from "./geometry";
import type { Floor, Furniture, Home, Opening, Room, Vec3 } from "./types";

export const DOOR_TOP = 2.05;
export const SILL = 0.85;
export const WINDOW_TOP = 2.05;
const ON_WALL = 0.3; // an opening this close to a wall belongs to it (same as home.py)

/** A piece of wall along one axis: "x" runs east-west at z = at, "z" runs north-south at x = at. */
export interface Span {
  axis: "x" | "z";
  at: number;
  from: number;
  to: number;
  // door = between two rooms, drawn open; front = a door to outside, drawn shut
  kind: "wall" | "window" | "door" | "front" | "opening" | "railing" | "slider";
  ends: [boolean, boolean]; // is this end a corner (true) or the edge of an opening?
}

export const RAIL = 0.9;

/** Does light (and a camera's view) pass over or through it? Sliders only lead outside, so they don't. */
export const isOpen = (s: Span) => s.kind === "door" || s.kind === "opening" || s.kind === "railing";

/** Walls of one floor: room edges with shared ones merged, split where there are openings. */
export function wallSpans(home: Home, floor: string): Span[] {
  const rooms = home.rooms.filter((r) => r.floor === floor && !r.outdoor);
  const lines = new Map<string, { axis: "x" | "z"; at: number; parts: [number, number][] }>();
  const add = (axis: "x" | "z", at: number, from: number, to: number) => {
    const key = `${axis}${at.toFixed(2)}`;
    if (!lines.has(key)) lines.set(key, { axis, at, parts: [] });
    lines.get(key)!.parts.push([from, to]);
  };
  for (const { rect } of rooms) {
    const [x0, z0, x1, z1] = rect;
    add("x", z0, x0, x1);
    add("x", z1, x0, x1);
    add("z", x0, z0, z1);
    add("z", x1, z0, z1);
  }
  const runs: Span[] = [];
  for (const { axis, at, parts } of lines.values()) {
    parts.sort((a, b) => a[0] - b[0]);
    let cur: Span | null = null;
    for (const [from, to] of parts) {
      if (cur && from <= cur.to + 0.01) cur.to = Math.max(cur.to, to);
      else runs.push((cur = { axis, at, from, to, kind: "wall", ends: [true, true] }));
    }
  }

  const cuts = new Map<Span, Opening[]>();
  for (const o of home.openings ?? []) {
    if (o.floor !== floor) continue;
    let best: Span | null = null;
    let bestD = ON_WALL + 1e-6;
    for (const r of runs) {
      const [along, off] = r.axis === "x" ? [o.at[0], o.at[1] - r.at] : [o.at[1], o.at[0] - r.at];
      if (along >= r.from && along <= r.to && Math.abs(off) < bestD) [best, bestD] = [r, Math.abs(off)];
    }
    if (best) cuts.set(best, [...(cuts.get(best) ?? []), o]);
  }

  return runs.flatMap((run) => {
    const mid = (o: Opening) => (run.axis === "x" ? o.at[0] : o.at[1]);
    const out: Span[] = [];
    let pos = run.from;
    for (const o of (cuts.get(run) ?? []).sort((a, b) => mid(a) - mid(b))) {
      const from = Math.max(pos, mid(o) - o.width / 2);
      const to = Math.min(run.to, mid(o) + o.width / 2);
      if (to <= from) continue;
      if (from > pos) out.push({ ...run, from: pos, to: from, ends: [pos === run.from, false] });
      out.push({ ...run, from, to, kind: o.type === "door" && !joinsRooms(rooms, run, mid(o)) ? "front" : o.type, ends: [false, false] });
      pos = to;
    }
    if (run.to > pos) out.push({ ...run, from: pos, ends: [pos === run.from, true] });
    return out;
  });
}

function joinsRooms(rooms: Room[], run: Span, along: number): boolean {
  const inside = (off: number) => {
    const [x, z] = run.axis === "x" ? [along, run.at + off] : [run.at + off, along];
    return rooms.some(({ rect: [x0, z0, x1, z1] }) => x > x0 && x < x1 && z > z0 && z < z1);
  };
  return inside(0.3) && inside(-0.3);
}

/** The solid parts of a span, as [bottom, top] above the floor, when walls are `height` tall. */
export function solidParts(kind: Span["kind"], height: number): [number, number][] {
  const parts: [number, number][] =
    kind === "opening" ? [] : kind === "railing" ? [[RAIL - 0.06, RAIL]] : kind === "door" || kind === "slider" ? [[DOOR_TOP, height]] : kind === "window" ? [[0, SILL], [WINDOW_TOP, height]] : [[0, height]];
  return parts.map(([a, b]): [number, number] => [a, Math.min(b, height)]).filter(([a, b]) => b - a > 0.01);
}

export function spanBoxes(s: Span, elevation: number, height: number): Box[] {
  const from = s.from - (s.ends[0] ? WALL / 2 : 0);
  const to = s.to + (s.ends[1] ? WALL / 2 : 0);
  return solidParts(s.kind, height).map((part) => slab(s, elevation, part, from, to, s.kind === "railing" ? 0.07 : WALL));
}

/** The pane of a glass door, if it has one. */
export function glassBox(s: Span, elevation: number, height: number): Box | null {
  return s.kind === "slider" ? slab(s, elevation, [0, Math.min(DOOR_TOP, height)], s.from, s.to, 0.04) : null;
}

function slab(s: Span, elevation: number, [a, b]: [number, number], from: number, to: number, thick: number): Box {
  const y = elevation + (a + b) / 2;
  const mid = (from + to) / 2;
  return s.axis === "x" ? { center: [mid, y, s.at], size: [to - from, b - a, thick] } : { center: [s.at, y, mid], size: [thick, b - a, to - from] };
}

/** Thin lines showing the room's full height, doors and windows. Pairs of points, flat. */
export function wireframe(spans: Span[], floor: Floor): number[] {
  const out: number[] = [];
  const top = floor.height;
  for (const s of spans) {
    const line = (a0: number, y0: number, a1: number, y1: number) => {
      for (const [a, y] of [[a0, y0], [a1, y1]]) out.push(s.axis === "x" ? a : s.at, floor.elevation + y, s.axis === "x" ? s.at : a);
    };
    if (s.kind === "railing") {
      const n = Math.max(1, Math.round((s.to - s.from) / 0.14));
      for (let i = 0; i <= n; i++) line(s.from + ((s.to - s.from) * i) / n, 0, s.from + ((s.to - s.from) * i) / n, RAIL);
      continue;
    }
    if (s.kind !== "opening") line(s.from, top, s.to, top);
    if (s.ends[0]) line(s.from, 0, s.from, top);
    if (s.ends[1]) line(s.to, 0, s.to, top);
    if (s.kind === "wall") continue;
    const [lo, hi] = s.kind === "window" ? [SILL, WINDOW_TOP] : s.kind === "opening" ? [0, top] : [0, DOOR_TOP];
    line(s.from, lo, s.from, hi);
    line(s.to, lo, s.to, hi);
    if (s.kind !== "opening") line(s.from, hi, s.to, hi);
    if (s.kind === "window" || s.kind === "slider") {
      line(s.from, lo, s.to, lo);
      line((s.from + s.to) / 2, lo, (s.from + s.to) / 2, hi);
    }
  }
  return out;
}

const HEIGHTS: Record<Furniture["kind"], number> = { sofa: 0.8, chair: 0.9, bed: 1.0, table: 0.75, counter: 0.9, tv: 1.25, stairs: 2.6, car: 1.5, block: 1.0 };
const OPPOSITE = { n: "s", s: "n", e: "w", w: "e" } as const;

/** A piece of furniture as a few blocks standing at `elevation`. */
export function furnitureBoxes(f: Furniture, elevation: number): Box[] {
  const h = f.height ?? HEIGHTS[f.kind];
  const [x0, z0, x1, z1] = f.rect;
  type Rect = Furniture["rect"];
  const box = ([a, b, c, d]: Rect, y0: number, y1: number): Box => ({
    center: [(a + c) / 2, elevation + (y0 + y1) / 2, (b + d) / 2] as Vec3,
    size: [c - a, y1 - y0, d - b] as Vec3,
  });
  /** The strip from `from` to `to` (fractions) going towards `side`. */
  const strip = (side: Furniture["facing"], from: number, to: number): Rect => {
    const [w, d] = [x1 - x0, z1 - z0];
    if (side === "e") return [x0 + w * from, z0, x0 + w * to, z1];
    if (side === "w") return [x1 - w * to, z0, x1 - w * from, z1];
    if (side === "s") return [x0, z0 + d * from, x1, z0 + d * to];
    return [x0, z1 - d * to, x1, z1 - d * from];
  };
  const front = f.facing;
  const back = OPPOSITE[front];
  switch (f.kind) {
    case "sofa":
    case "chair":
      return [box(strip(front, 0.25, 1), 0, h * 0.5), box(strip(back, 0.75, 1), 0, h)];
    case "bed":
      return [box(strip(front, 0.05, 1), 0, h * 0.5), box(strip(back, 0.95, 1), 0, h), box(strip(front, 0.08, 0.28), h * 0.5, h * 0.62)];
    case "table": {
      const t = 0.06;
      const legs: Rect[] = [[x0, z0, x0 + t, z0 + t], [x1 - t, z0, x1, z0 + t], [x0, z1 - t, x0 + t, z1], [x1 - t, z1 - t, x1, z1]];
      return [box(f.rect, h - 0.05, h), ...legs.map((l) => box(l, 0, h - 0.05))];
    }
    case "tv":
      return [box(f.rect, 0, h * 0.35), box(strip(front, 0.4, 0.55), h * 0.42, h)];
    case "car":
      return [box(f.rect, 0.2, h * 0.6), box(strip(front, 0.15, 0.7), h * 0.6, h)];
    case "stairs": {
      const n = 12;
      return Array.from({ length: n }, (_, i) => box(strip(front, i / n, (i + 1) / n), 0, (h * (i + 1)) / n));
    }
    default:
      return [box(f.rect, 0, h)];
  }
}
