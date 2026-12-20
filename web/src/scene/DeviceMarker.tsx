import { Html } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { useState } from "react";
import type { Look } from "../geometry";
import type { Device } from "../types";

const OFF = "#5b6270";
const COLORS = { light: "#ffcf70", switch: "#5ee08a", sensor: "#5cc8e0", binary_sensor: "#ff8a5c" } as const;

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
      {device.type === "light" && (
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
