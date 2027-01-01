import { Edges, Html, OrbitControls, useGLTF } from "@react-three/drei";
import { Canvas, type ThreeEvent, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo } from "react";
import { BufferGeometry, Float32BufferAttribute, type Object3D, type PerspectiveCamera } from "three";
import { CUT_HEIGHT, homeBounds, lookOf, visibleFloors } from "../geometry";
import { furnitureBoxes, glassBox, type Span, spanBoxes, wallSpans, wireframe } from "../layout";
import { type Fixture, lightAt } from "../light";
import type { Device, EntityState, Floor, Home, Vec3 } from "../types";
import { DeviceMarker } from "./DeviceMarker";
import { LightPool } from "./LightPools";

// Muted floor colours per room, so rooms read apart without labels.
const ROOM_COLORS = ["#3a4250", "#3d4a45", "#4a4340", "#41404d", "#45493b", "#3b4752", "#4b3f47", "#3f4a4a"];
const WARM = "#ffb347";

export interface SceneProps {
  home: Home;
  fixtures: Fixture[];
  floor: string; // "" = all
  states: Record<string, EntityState>;
  selected: string;
  edit: boolean;
  reach: boolean; // outline how far every light reaches
  cams: boolean; // show what every camera sees
  pick: Vec3 | null;
  onDevice: (d: Device) => void;
  onSurface: (p: Vec3) => void;
  onEmpty: () => void;
}

/** A click that wasn't the end of an orbit drag. */
const isClick = (e: ThreeEvent<MouseEvent>) => e.delta < 5;

export function HouseScene(props: SceneProps) {
  const { home } = props;
  const { center, size } = useMemo(() => homeBounds(home), [home]);
  const span = Math.max(size[0], size[2], 6);
  // Start further back on a portrait screen (phone), where the house has to fit the narrow side.
  const back = window.innerWidth < window.innerHeight ? 1.3 : 0.78;
  const camera: Vec3 = [center[0] + span * back, center[1] + span * 1.25 * back, center[2] + span * 1.45 * back];
  return (
    <Canvas
      camera={{ position: camera, fov: 40, near: 0.1, far: 500 }}
      dpr={[1, 2]}
      onPointerMissed={(e) => e.button === 0 && props.onEmpty()}
    >
      <color attach="background" args={["#14161a"]} />
      <hemisphereLight args={["#dfe8ff", "#2a2622", 1.1]} />
      <directionalLight position={[center[0] + 8, 20, center[2] + 12]} intensity={1.6} />
      {home.model ? (
        <Suspense fallback={<Html center className="scene-note">Loading {home.model}…</Html>}>
          <GlbModel {...props} />
        </Suspense>
      ) : (
        <Blockout {...props} />
      )}
      <LightPools {...props} />
      <Devices {...props} />
      {props.edit && props.pick && <PickMarker p={props.pick} />}
      <gridHelper args={[Math.ceil(span * 3), Math.ceil(span * 3), "#2b3038", "#1e2228"]} position={[center[0], -0.06, center[2]]} />
      <OrbitControls makeDefault target={center} maxPolarAngle={Math.PI / 2.05} minDistance={2} maxDistance={span * 4} enableDamping />
      <HudOffset />
    </Canvas>
  );
}

/** How bright each light is now, 0..1. */
const levels = (states: SceneProps["states"]) => (d: Device) => lookOf(d, states[d.entity_id]).level;

/** Dollhouse cutaway: the top visible floor's walls are cut low so you can see in (wireframe shows
 * their full height); the floors under it keep full-height, see-through walls. */
const wallHeight = (f: Floor, isTop: boolean) => (isTop ? Math.min(f.height, CUT_HEIGHT) : f.height);

/** Clean block model straight from the rooms, openings and furniture in home.yaml. */
function Blockout({ home, fixtures, floor, states, edit, onSurface }: SceneProps) {
  const floors = visibleFloors(home, floor);
  const top = floors.at(-1)?.id;
  const spans = useMemo(() => new Map(home.floors.map((f) => [f.id, wallSpans(home, f.id)])), [home]);
  const click = (e: ThreeEvent<MouseEvent>) => {
    if (!edit || !isClick(e)) return;
    e.stopPropagation();
    onSurface([e.point.x, e.point.y, e.point.z]);
  };
  return (
    <group onClick={click}>
      {floors.map((f) => (
        <group key={f.id}>
          <Walls floor={f} spans={spans.get(f.id) ?? []} isTop={f.id === top} />
          {home.rooms
            .filter((r) => r.floor === f.id)
            .map((r) => {
              const [x0, z0, x1, z1] = r.rect;
              return (
                <group key={r.id}>
                  <mesh position={[(x0 + x1) / 2, f.elevation - 0.04, (z0 + z1) / 2]}>
                    <boxGeometry args={[x1 - x0, 0.08, z1 - z0]} />
                    <meshStandardMaterial color={r.outdoor ? "#2b2f2c" : ROOM_COLORS[home.rooms.indexOf(r) % ROOM_COLORS.length]} roughness={0.9} />
                  </mesh>
                  {f.id === top && r.name && (
                    <Html position={[(x0 + x1) / 2, f.elevation + 0.05, (z0 + z1) / 2]} center className="room-label" zIndexRange={[10, 0]}>
                      {r.name}
                    </Html>
                  )}
                  {(home.furniture ?? [])
                    .filter((p) => p.room === r.id)
                    .map((p, i) => {
                      const lit = lightAt(fixtures, levels(states), f.id, (p.rect[0] + p.rect[2]) / 2, (p.rect[1] + p.rect[3]) / 2);
                      return furnitureBoxes(p, f.elevation).map((b, j) => (
                        <mesh key={`${i}.${j}`} position={b.center}>
                          <boxGeometry args={b.size} />
                          <meshStandardMaterial color="#5d6879" emissive={WARM} emissiveIntensity={lit * 0.2} roughness={0.9} />
                          <Edges color="#a9b6c9" raycast={() => null} />
                        </mesh>
                      ));
                    })}
                </group>
              );
            })}
        </group>
      ))}
    </group>
  );
}

function Walls({ floor, spans, isTop }: { floor: Floor; spans: Span[]; isTop: boolean }) {
  const frame = useMemo(() => new BufferGeometry().setAttribute("position", new Float32BufferAttribute(wireframe(spans, floor), 3)), [spans, floor]);
  useEffect(() => () => frame.dispose(), [frame]);
  return (
    <>
      {spans.flatMap((s, i) =>
        spanBoxes(s, floor.elevation, wallHeight(floor, isTop)).map((b, j) => (
          <mesh key={`${i}.${j}`} position={b.center}>
            <boxGeometry args={b.size} />
            <meshStandardMaterial color={s.kind === "front" ? "#8a6f5a" : "#c9ced6"} roughness={0.85} transparent={!isTop} opacity={isTop ? 1 : 0.3} depthWrite={isTop} />
          </mesh>
        )),
      )}
      {spans.map((s, i) => {
        const g = glassBox(s, floor.elevation, wallHeight(floor, isTop));
        return (
          g && (
            <mesh key={`glass${i}`} position={g.center}>
              <boxGeometry args={g.size} />
              <meshStandardMaterial color="#8fd0ff" transparent opacity={0.35} depthWrite={false} roughness={0.2} />
            </mesh>
          )
        );
      })}
      <lineSegments geometry={frame} raycast={() => null}>
        <lineBasicMaterial color="#9fb2cc" transparent opacity={isTop ? 0.4 : 0.25} depthWrite={false} />
      </lineSegments>
    </>
  );
}

/** What each light lights and each camera sees, on the floor and walls around it. */
function LightPools({ home, fixtures, floor, states, selected, reach, cams }: SceneProps) {
  const floors = visibleFloors(home, floor);
  const level = levels(states);
  return (
    <>
      {fixtures
        .filter((f) => floors.some((v) => v.id === f.floor.id))
        .map((f) => {
          const sel = f.device.entity_id === selected;
          // The owner's own model has its own walls, so only its floors are painted.
          const height = home.model ? 0 : wallHeight(f.floor, f.floor.id === floors.at(-1)?.id);
          // Looking at camera views, lit rooms step back so the views stand out.
          const shown = f.device.type === "camera" ? 0 : level(f.device) && cams ? 0.01 : level(f.device);
          return <LightPool key={f.key} fixture={f} wallHeight={height} level={shown} outline={sel || (f.device.type === "camera" ? cams : reach)} strong={sel} />;
        })}
    </>
  );
}

/** The owner's own .glb. Meshes named Floor_<id> (and their children) hide when that floor is cut away. */
function GlbModel({ home, floor, edit, onSurface }: SceneProps) {
  const { scene } = useGLTF(home.model_url ?? `/home-files/${home.model}`, false);
  const shown = useMemo(() => new Set(visibleFloors(home, floor).map((f) => f.id)), [home, floor]);
  useEffect(() => {
    scene.traverse((o: Object3D) => {
      const m = /^Floor_(.+)$/.exec(o.name);
      if (m) o.visible = shown.has(m[1]);
    });
  }, [scene, shown]);
  return (
    <primitive
      object={scene}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        if (!edit || !isClick(e)) return;
        e.stopPropagation();
        onSurface([e.point.x, e.point.y, e.point.z]);
      }}
    />
  );
}

function Devices({ home, floor, states, selected, edit, onDevice }: SceneProps) {
  const shown = new Set(visibleFloors(home, floor).map((f) => f.id));
  const roomFloor = new Map(home.rooms.map((r) => [r.id, r.floor]));
  return (
    <>
      {home.devices
        .filter((d) => shown.has(roomFloor.get(d.room) ?? ""))
        .map((d) => (
          <DeviceMarker
            key={d.entity_id}
            device={d}
            look={lookOf(d, states[d.entity_id])}
            selected={d.entity_id === selected}
            onClick={(e) => {
              if (!isClick(e)) return;
              e.stopPropagation();
              onDevice(d);
            }}
            dim={edit}
          />
        ))}
    </>
  );
}

function PickMarker({ p }: { p: Vec3 }) {
  return (
    <group position={p}>
      <mesh>
        <sphereGeometry args={[0.08, 16, 12]} />
        <meshBasicMaterial color="#ff4d6d" />
      </mesh>
      <mesh position={[0, -p[1] / 2, 0]}>
        <cylinderGeometry args={[0.01, 0.01, Math.max(p[1], 0.001), 6]} />
        <meshBasicMaterial color="#ff4d6d" transparent opacity={0.5} />
      </mesh>
    </group>
  );
}

/** Centre the house in the part of the screen the HUD leaves free: left of the side panel on
 * desktop, above the bottom sheet on phones (same 700 px breakpoint as styles.css). */
function HudOffset() {
  const { camera, size } = useThree();
  useEffect(() => {
    const cam = camera as PerspectiveCamera;
    const phone = size.width <= 700;
    cam.setViewOffset(size.width, size.height, phone ? 0 : 167, phone ? size.height * 0.2 : 0, size.width, size.height);
    cam.updateProjectionMatrix();
    return () => cam.clearViewOffset();
  }, [camera, size]);
  return null;
}
