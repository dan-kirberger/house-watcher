import { Html, OrbitControls, useGLTF } from "@react-three/drei";
import { Canvas, type ThreeEvent, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo } from "react";
import type { Object3D, PerspectiveCamera } from "three";
import { CUT_HEIGHT, homeBounds, lookOf, visibleFloors, wallBoxes } from "../geometry";
import type { Device, EntityState, Home, Vec3 } from "../types";
import { DeviceMarker } from "./DeviceMarker";

// Muted floor colours per room, so rooms read apart without labels.
const ROOM_COLORS = ["#3a4250", "#3d4a45", "#4a4340", "#41404d", "#45493b", "#3b4752", "#4b3f47", "#3f4a4a"];
const WARM = "#ffb347";

export interface SceneProps {
  home: Home;
  floor: string; // "" = all
  states: Record<string, EntityState>;
  selected: string;
  edit: boolean;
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
  const back = window.innerWidth < window.innerHeight ? 1.6 : 1;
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
      <Devices {...props} />
      {props.edit && props.pick && <PickMarker p={props.pick} />}
      <gridHelper args={[Math.ceil(span * 3), Math.ceil(span * 3), "#2b3038", "#1e2228"]} position={[center[0], -0.06, center[2]]} />
      <OrbitControls makeDefault target={center} maxPolarAngle={Math.PI / 2.05} minDistance={2} maxDistance={span * 4} enableDamping />
      <HudOffset />
    </Canvas>
  );
}

/** Clean block model straight from the room rectangles in home.yaml. */
function Blockout({ home, floor, states, edit, onSurface }: SceneProps) {
  const floors = visibleFloors(home, floor);
  const top = floors.at(-1)?.id;
  // How lit each room is: the brightest light in it that's on.
  const glow = useMemo(() => {
    const g: Record<string, number> = {};
    for (const d of home.devices) {
      if (d.type !== "light") continue;
      g[d.room] = Math.max(g[d.room] ?? 0, lookOf(d, states[d.entity_id]).level);
    }
    return g;
  }, [home, states]);
  const click = (e: ThreeEvent<MouseEvent>) => {
    if (!edit || !isClick(e)) return;
    e.stopPropagation();
    onSurface([e.point.x, e.point.y, e.point.z]);
  };
  return (
    <group onClick={click}>
      {floors.map((f) =>
        home.rooms
          .filter((r) => r.floor === f.id)
          .map((r) => {
            const [x0, z0, x1, z1] = r.rect;
            const ri = home.rooms.indexOf(r);
            const lit = glow[r.id] ?? 0;
            // Dollhouse cutaway: the top visible floor's walls are cut low so you can see in;
            // the floors under it keep full-height, see-through walls.
            const isTop = f.id === top;
            return (
              <group key={r.id}>
                <mesh position={[(x0 + x1) / 2, f.elevation - 0.04, (z0 + z1) / 2]}>
                  <boxGeometry args={[x1 - x0, 0.08, z1 - z0]} />
                  <meshStandardMaterial color={ROOM_COLORS[ri % ROOM_COLORS.length]} emissive={WARM} emissiveIntensity={lit * 0.22} roughness={0.9} />
                </mesh>
                {wallBoxes(r.rect, f.elevation, isTop ? Math.min(f.height, CUT_HEIGHT) : f.height).map((b, i) => (
                  <mesh key={i} position={b.center}>
                    <boxGeometry args={b.size} />
                    <meshStandardMaterial color="#c9ced6" roughness={0.85} transparent={!isTop} opacity={isTop ? 1 : 0.3} depthWrite={isTop} />
                  </mesh>
                ))}
                {isTop && (
                  <Html position={[(x0 + x1) / 2, f.elevation + 0.05, (z0 + z1) / 2]} center className="room-label" zIndexRange={[10, 0]}>
                    {r.name}
                  </Html>
                )}
              </group>
            );
          }),
      )}
    </group>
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
