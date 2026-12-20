import { useEffect, useState } from "react";
import type { EntityState, Home, HubStatus, Info } from "./types";

async function json<T>(r: Response): Promise<T> {
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.detail ?? `${r.status} ${r.statusText}`);
  return body as T;
}

export const getInfo = () => fetch("/api/info").then((r) => json<Info>(r));
export const getHome = () => fetch("/api/home").then((r) => json<{ home: Home | null; error: string }>(r));
export const reloadHome = () => fetch("/api/home/reload", { method: "POST" }).then((r) => json<{ home: Home | null; error: string }>(r));

export function callService(entity_id: string, service: string, data: Record<string, unknown> = {}) {
  return fetch("/api/call", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entity_id, service, data }),
  }).then((r) => json<{ ok: boolean; state: EntityState | null }>(r));
}

export interface Live {
  states: Record<string, EntityState>;
  hub: HubStatus | null;
  connected: boolean;
  /** Bumps when home.yaml was reloaded on the server, or after a reconnect: refetch /api/home. */
  homeRev: number;
}

/** Live device states over /api/ws, reconnecting (with backoff) whenever the link drops. */
export function useLive(): Live {
  const [live, setLive] = useState<Live>({ states: {}, hub: null, connected: false, homeRev: 0 });
  useEffect(() => {
    let ws: WebSocket | null = null;
    let stopped = false;
    let delay = 500;
    let timer: number | undefined;
    let connectedBefore = false;
    const connect = () => {
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(`${proto}//${location.host}/api/ws`);
      ws.onopen = () => (delay = 500);
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.type === "hello") {
          const states = Object.fromEntries((msg.states as EntityState[]).map((s) => [s.entity_id, s]));
          // After a reconnect (e.g. the server was updated) the house may have changed meanwhile.
          setLive((l) => ({ states, hub: msg.hub, connected: true, homeRev: l.homeRev + (connectedBefore ? 1 : 0) }));
          connectedBefore = true;
        } else if (msg.type === "state") {
          setLive((l) => ({ ...l, states: { ...l.states, [msg.state.entity_id]: msg.state } }));
        } else if (msg.type === "hub") {
          setLive((l) => ({ ...l, hub: msg.hub }));
        } else if (msg.type === "home") {
          setLive((l) => ({ ...l, homeRev: l.homeRev + 1 }));
        }
      };
      ws.onclose = () => {
        setLive((l) => ({ ...l, connected: false }));
        if (!stopped) timer = window.setTimeout(connect, (delay = Math.min(delay * 2, 10000)));
      };
    };
    connect();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      ws?.close();
    };
  }, []);
  return live;
}
