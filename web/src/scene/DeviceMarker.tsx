import { Html } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { useMemo, useState } from "react";
import { BufferGeometry, Float32BufferAttribute } from "three";
import type { Look } from "../geometry";
import type { Device } from "../types";

const OFF = "#5b6270";
const COLORS = { light: "#ffcf70", switch: "#5ee08a", sensor: "#5cc8e0", binary_sensor: "#ff8a5c", camera: "#2dd4bf" } as const;

interface Props {
  device: Device;
  look: Look;
  selected: boolean;
  dim: boolean; // edit mode: devices step back so surfaces are easy to click
  onClick: (e: ThreeEvent<MouseEvent>) => void;
}

/** One device in the house: shape by type, colour and glow by state, label on hover/select. */
export function DeviceMarker({ device, look, selected, dim, onClick }: Props) {
  const [hover, setHover] = useState(false);
  const color = look.on ? COLORS[device.type] : device.type === "sensor" && look.known ? COLORS.sensor : OFF;
  const glow = look.on ? 0.6 + look.level * 1.8 : 0;
  const material = <meshStandardMaterial color={color} emissive={color} emissiveIntensity={glow} toneMapped={!look.on} transparent={dim} opacity={dim ? 0.45 : 1} />;
  const fixtures = device.type === "light" ? (device.fixtures ?? []) : [];
  const [px, py, pz] = device.position;
  // From the wall switch to each of its bulbs, shown while it's selected or pointed at.
  const wires = useMemo(
    () => new BufferGeometry().setAttribute("position", new Float32BufferAttribute((device.fixtures ?? []).flatMap(([x, y, z]) => [0, 0, 0, x - px, y - py, z - pz]), 3)),
    [device, px, py, pz],
  );
  return (
    <group
      position={device.position}
      onClick={onClick}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHover(true);
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        setHover(false);
        document.body.style.cursor = "";
      }}
    >
      {fixtures.length > 0 && (
        <>
          <mesh>
            <boxGeometry args={[0.16, 0.24, 0.16]} />
            {material}
          </mesh>
          {fixtures.map(([x, y, z], i) => (
            <mesh key={i} position={[x - px, y - py, z - pz]}>
              <sphereGeometry args={[0.1, 20, 14]} />
              {material}
            </mesh>
          ))}
          {(hover || selected) && (
            <lineSegments geometry={wires} raycast={() => null}>
              <lineBasicMaterial color={look.on ? COLORS.light : "#9fb2cc"} transparent opacity={0.7} depthWrite={false} />
            </lineSegments>
          )}
        </>
      )}
      {device.type === "light" && !fixtures.length && (
        <>
          <mesh>
            <sphereGeometry args={[0.13, 24, 16]} />
            {material}
          </mesh>
          {look.on && (
            <mesh>
              <sphereGeometry args={[0.2 + look.level * 0.25, 24, 16]} />
              <meshBasicMaterial color={COLORS.light} transparent opacity={0.12 + look.level * 0.12} depthWrite={false} />
            </mesh>
          )}
        </>
      )}
      {device.type === "switch" && (
        <mesh>
          <boxGeometry args={[0.2, 0.2, 0.2]} />
          {material}
        </mesh>
      )}
      {device.type === "sensor" && (
        <mesh>
          <octahedronGeometry args={[0.12]} />
          {material}
        </mesh>
      )}
      {device.type === "binary_sensor" && (
        <mesh>
          <cylinderGeometry args={[0.09, 0.09, 0.2, 16]} />
          {material}
        </mesh>
      )}
      {device.type === "camera" && (
        // A body with a lens pointing where it looks.
        <group rotation={[0, device.aim ? Math.atan2(device.aim[0] - px, device.aim[2] - pz) : 0, 0]}>
          <mesh>
            <sphereGeometry args={[0.13, 20, 14]} />
            <meshStandardMaterial color="#e6edf5" roughness={0.5} transparent={dim} opacity={dim ? 0.45 : 1} />
          </mesh>
          <mesh position={[0, 0, 0.13]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.09, 0.06, 0.1, 20]} />
            <meshStandardMaterial color={COLORS.camera} emissive={COLORS.camera} emissiveIntensity={look.on ? 1.5 : 0.35} />
          </mesh>
        </group>
      )}
      {selected && (
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.24, 0.29, 32]} />
          <meshBasicMaterial color="#ffffff" depthTest={false} transparent opacity={0.9} />
        </mesh>
      )}
      {(hover || selected || device.type === "sensor") && (
        <Html position={[0, 0.3, 0]} center className={`device-tag${hover || selected ? " full" : ""}`} zIndexRange={[20, 10]}>
          {hover || selected ? (
            <>
              <b>{device.label}</b> {look.text}
            </>
          ) : (
            look.text
          )}
        </Html>
      )}
    </group>
  );
}
