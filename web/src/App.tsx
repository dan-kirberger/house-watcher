import { useCallback, useEffect, useMemo, useState } from "react";
import { callService, getHome, getInfo, reloadHome, useLive } from "./api";
import { canDim, canToggle, deviceSnippet, floorsByElevation, lookOf, roomAt, round2 } from "./geometry";
import { type Fixture, homeFixtures, roomsLit } from "./light";
import { HouseScene } from "./scene/HouseScene";
import type { Device, Home, Info, Vec3 } from "./types";
import { readView, type View, viewHash } from "./url";

export function App() {
  const [home, setHome] = useState<Home | null>(null);
  const [homeError, setHomeError] = useState("");
  const [info, setInfo] = useState<Info | null>(null);
  const [view, setViewState] = useState<View>(() => readView());
  const [pick, setPick] = useState<Vec3 | null>(null);
  const [toast, setToast] = useState("");
  const live = useLive();

  // Fetch the house at start, and again whenever the server says home.yaml was reloaded (or after a
  // reconnect). `home` here is the house shown when that happened; say so only if it really changed.
  useEffect(() => {
    getHome().then(
      (r) => {
        if (home && r.home && !r.error && JSON.stringify(home) !== JSON.stringify(r.home)) flash("home.yaml changed. The house is up to date.");
        setHome(r.home);
        setHomeError(r.error);
      },
      (e) => setHomeError(String(e.message ?? e)),
    );
  }, [live.homeRev]);

  useEffect(() => {
    getInfo().then(setInfo, () => {});
    const onHash = () => setViewState(readView());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const setView = useCallback((patch: Partial<View>) => {
    setViewState((v) => {
      const next = { ...v, ...patch };
      history.replaceState(null, "", viewHash(next));
      return next;
    });
  }, []);

  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? "" : t)), 4000);
  };

  const call = (d: Device, service: string, data: Record<string, unknown> = {}) =>
    callService(d.entity_id, service, data).catch((e) => flash(String(e.message ?? e)));

  const onDevice = (d: Device) => {
    if (!view.edit && canToggle(d)) call(d, "toggle");
    setView({ sel: d.entity_id });
  };

  const hub = live.hub ?? info?.hub;
  const fixtures = useMemo(() => (home ? homeFixtures(home) : []), [home]);
  const selected = home?.devices.find((d) => d.entity_id === view.sel);

  return (
    <div className={`app${view.edit ? " editing" : ""}`}>
      <div className="stage">
        {home ? (
          <HouseScene
            home={home}
            fixtures={fixtures}
            floor={view.floor}
            states={live.states}
            selected={view.sel}
            edit={view.edit}
            reach={view.reach}
            cams={view.cams}
            pick={pick}
            onDevice={onDevice}
            onSurface={setPick}
            onEmpty={() => setView({ sel: "" })}
          />
        ) : (
          <div className="empty">{homeError ? "" : "Loading the house…"}</div>
        )}
      </div>

      <header className="top">
        <img src="/icon.svg" alt="" width={28} height={28} />
        <strong>{home?.name ?? "house-watcher"}</strong>
        <span className="spacer" />
        <HubChip connected={live.connected} hub={hub} />
      </header>

      {home && <FloorPicker home={home} floor={view.floor} onPick={(floor) => setView({ floor })} />}

      <aside className="panel">
        {homeError && (
          <div className="banner error">
            <b>home.yaml needs a fix.</b> {homeError}
            <button onClick={() => reloadHome().then((r) => (setHome(r.home), setHomeError(r.error)))}>Check again</button>
          </div>
        )}
        <div className="modes">
          <button className={`mode${view.edit ? " on" : ""}`} onClick={() => (setView({ edit: !view.edit }), setPick(null))}>
            {view.edit ? "Done placing" : "Place devices"}
          </button>
          <button className={`reach${view.reach ? " on" : ""}`} aria-pressed={view.reach} onClick={() => setView({ reach: !view.reach })} title="Outline the area every light covers, on or off">
            {view.reach ? "Hide light reach" : "Show light reach"}
          </button>
          {home?.devices.some((d) => d.type === "camera") && (
            <button className={`cams${view.cams ? " on" : ""}`} aria-pressed={view.cams} onClick={() => setView({ cams: !view.cams })} title="Show what every camera can see">
              {view.cams ? "Hide camera views" : "Show camera views"}
            </button>
          )}
        </div>
        {view.edit ? (
          <PlacementCard home={home} pick={pick} onCopied={() => flash("Copied. Paste it under devices: in home.yaml and save; the app picks it up by itself.")} onReload={() => reloadHome().then((r) => (setHome(r.home), setHomeError(r.error), flash(r.error || "Home reloaded.")))} />
        ) : selected ? (
          <DeviceCard device={selected} home={home!} fixtures={fixtures} live={live} onCall={call} onClose={() => setView({ sel: "" })} />
        ) : (
          <p className="hint">Tap a light or plug to switch it. Drag to orbit, scroll or pinch to zoom.</p>
        )}
        {home && <DeviceList home={home} live={live} floor={view.floor} selected={view.sel} onSelect={(d) => setView({ sel: d.entity_id })} />}
        <footer className="version">
          {info ? `build ${info.version}${info.commit ? ` · ${info.commit}` : ""}` : ""}
        </footer>
      </aside>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function HubChip({ connected, hub }: { connected: boolean; hub: Info["hub"] | null | undefined }) {
  if (!connected) return <span className="chip warn" title="Lost the link to the house-watcher server; retrying">Reconnecting…</span>;
  if (!hub) return null;
  const label = hub.kind === "mock" ? "Demo devices" : hub.ok ? "Home Assistant" : "Home Assistant offline";
  return (
    <span className={`chip ${hub.ok ? (hub.kind === "mock" ? "demo" : "ok") : "warn"}`} title={hub.detail}>
      {label}
    </span>
  );
}

function FloorPicker({ home, floor, onPick }: { home: Home; floor: string; onPick: (id: string) => void }) {
  const floors = floorsByElevation(home).reverse();
  if (floors.length < 2) return null;
  return (
    <nav className="floors" aria-label="Floors">
      <button className={floor === "" ? "on" : ""} onClick={() => onPick("")} title="Every floor, top one cut away">
        All
      </button>
      {floors.map((f) => (
        <button key={f.id} className={floor === f.id ? "on" : ""} onClick={() => onPick(f.id)} title={`Show ${f.name} and below`}>
          {f.name}
        </button>
      ))}
    </nav>
  );
}

function DeviceCard({ device, home, fixtures, live, onCall, onClose }: { device: Device; home: Home; fixtures: Fixture[]; live: ReturnType<typeof useLive>; onCall: (d: Device, s: string, data?: Record<string, unknown>) => void; onClose: () => void }) {
  const look = lookOf(device, live.states[device.entity_id]);
  const room = home.rooms.find((r) => r.id === device.room);
  const reaches = useMemo(() => roomsLit(home, fixtures.filter((f) => f.device === device)), [home, fixtures, device]);
  const bulbs = device.fixtures?.length ?? 0;
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <b>{device.label}</b>
          <div className="sub">
            {room?.name || room?.id} · <code>{device.entity_id}</code>
          </div>
        </div>
        <button className="ghost" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>
      <div className={`state${look.on ? " on" : ""}`}>{look.text}</div>
      {device.type === "light" && reaches.length > 0 && (
        <p className="sub">
          {bulbs > 1 ? `${bulbs} lights · ` : ""}Reaches {reaches.join(", ")}
        </p>
      )}
      {device.type === "camera" && (
        <p className="sub">
          {reaches.length > 0 ? `Sees ${reaches.join(", ")}. ` : ""}Live video isn't in the app yet.
        </p>
      )}
      {canToggle(device) && (
        <button className="primary" disabled={!look.known} onClick={() => onCall(device, "toggle")}>
          Turn {look.on ? "off" : "on"}
        </button>
      )}
      {device.type === "light" && look.known && canDim(device, live.states[device.entity_id]) && (
        <label className="slider">
          Brightness
          <input
            type="range"
            min={1}
            max={100}
            defaultValue={Math.round(look.level * 100) || 100}
            key={`${device.entity_id}:${look.on}`}
            onPointerUp={(e) => onCall(device, "turn_on", { brightness_pct: Number((e.target as HTMLInputElement).value) })}
            onKeyUp={(e) => onCall(device, "turn_on", { brightness_pct: Number((e.target as HTMLInputElement).value) })}
          />
        </label>
      )}
    </section>
  );
}

function PlacementCard({ home, pick, onCopied, onReload }: { home: Home | null; pick: Vec3 | null; onCopied: () => void; onReload: () => void }) {
  const room = home && pick ? roomAt(home, pick) : undefined;
  const snippet = pick ? deviceSnippet(pick, room) : "";
  return (
    <section className="card">
      <b>Placing devices</b>
      <p className="sub">Click any floor or wall where a device is. You get its position as a line for home.yaml.</p>
      {pick ? (
        <>
          <div className="coords">
            [{pick.map((n) => round2(n)).join(", ")}] {room ? `· ${room.name || room.id}` : "· outside every room"}
          </div>
          <pre className="snippet">{snippet}</pre>
          <button className="primary" onClick={() => navigator.clipboard?.writeText(snippet).then(onCopied, () => {})}>
            Copy line
          </button>
        </>
      ) : (
        <div className="coords muted">Nothing picked yet</div>
      )}
      <button onClick={onReload}>Reload home</button>
    </section>
  );
}

function DeviceList({ home, live, floor, selected, onSelect }: { home: Home; live: ReturnType<typeof useLive>; floor: string; selected: string; onSelect: (d: Device) => void }) {
  const rooms = useMemo(() => {
    const onFloor = floor ? home.rooms.filter((r) => r.floor === floor) : home.rooms;
    return onFloor.map((r) => ({ room: r, devices: home.devices.filter((d) => d.room === r.id) })).filter((g) => g.devices.length);
  }, [home, floor]);
  return (
    <div className="list">
      {rooms.map(({ room, devices }) => (
        <div key={room.id} className="group">
          <div className="group-name">{room.name || room.id}</div>
          {devices.map((d) => {
            const look = lookOf(d, live.states[d.entity_id]);
            return (
              <button key={d.entity_id} className={`row${d.entity_id === selected ? " sel" : ""}`} onClick={() => onSelect(d)}>
                <span className={`dot ${d.type}${look.on ? " on" : ""}`} />
                <span className="name">{d.label}</span>
                <span className={`val${look.known ? "" : " muted"}`}>{look.text}</span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
