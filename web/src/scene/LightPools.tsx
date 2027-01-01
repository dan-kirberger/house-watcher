import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { BufferGeometry, Color, CustomBlending, DoubleSide, Float32BufferAttribute, OneFactor, OneMinusSrcColorFactor, ShaderMaterial, Vector3 } from "three";
import { type Fixture, litWalls } from "../light";

const LIT = "#ffbe6b";
const WOULD = "#5b8cff"; // what an off light would reach
const SEES = "#2dd4bf"; // what a camera sees

// Light is painted onto thin surfaces laid over the floor and walls and blended over what's under them.
// No three.js lights, so switching one never recompiles a shader.
const vertexShader = /* glsl */ `
  varying vec3 vPos;
  varying vec3 vNormal;
  void main() {
    vPos = position;
    vNormal = normal;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const fragmentShader = /* glsl */ `
  uniform vec3 uBulb, uLit, uWould;
  uniform float uReach, uCone, uLevel, uPreview, uFill;
  varying vec3 vPos;
  varying vec3 vNormal;
  void main() {
    // Only from the lit side: seen from behind, through a see-through wall, it would just be glare.
    if (dot(cameraPosition - vPos, vNormal) < 0.0) discard;
    vec3 to = uBulb - vPos;
    float d = length(to);
    vec3 dir = to / max(d, 0.001);
    float edge = clamp(1.0 - dot(to.xz, to.xz) / (uReach * uReach), 0.0, 1.0);
    float facing = 0.35 + 0.65 * max(dot(normalize(vNormal), dir), 0.0);
    float cone = uCone < -0.5 ? 1.0 : smoothstep(uCone, mix(uCone, 1.0, 0.45), dir.y);
    float e = edge * facing * cone * 1.5 / (1.0 + 0.22 * d * d);
    vec3 c = uLit * e * uLevel + uWould * (uFill + 0.24 * e) * uPreview;
    float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    gl_FragColor = vec4(max(c + noise / 255.0, 0.0), 1.0);
  }`;

interface Props {
  fixture: Fixture;
  wallHeight: number; // as drawn: cut down on the top visible floor
  level: number; // 0..1
  outline: boolean; // show how far it reaches, on or off
  strong: boolean; // selected
}

/** The floor and walls one bulb lights, or one camera sees. */
export function LightPool({ fixture, wallHeight, level, outline, strong }: Props) {
  const camera = fixture.device.type === "camera";
  const off = camera ? SEES : WOULD;
  const surface = useMemo(() => poolGeometry(fixture, wallHeight), [fixture, wallHeight]);
  const ring = useMemo(() => {
    const y = fixture.floor.elevation + 0.03;
    return new BufferGeometry().setAttribute("position", new Float32BufferAttribute(fixture.ring.flatMap((p) => [p.x, y, p.z]), 3));
  }, [fixture]);
  // A drop line to the floor, so a ceiling light above cut-down walls is plainly in its own room.
  const drop = useMemo(() => {
    const [x, y, z] = fixture.pos;
    return new BufferGeometry().setAttribute("position", new Float32BufferAttribute([x, y, z, x, fixture.floor.elevation + 0.02, z], 3));
  }, [fixture]);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: {
          uBulb: { value: new Vector3(...fixture.pos) },
          uReach: { value: fixture.reach },
          uCone: { value: fixture.beam ? Math.cos((fixture.beam * Math.PI) / 360) : -1 },
          uLit: { value: srgb(LIT) },
          uWould: { value: srgb(off) },
          uFill: { value: camera ? 0.22 : 0.05 }, // a camera sees its whole area about equally
          uLevel: { value: 0 },
          uPreview: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        // "Screen": overlapping pools brighten each other without ever clipping to flat yellow.
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcColorFactor,
      }),
    [fixture, off, camera],
  );
  useEffect(() => () => surface.dispose(), [surface]);
  useEffect(() => () => ring.dispose(), [ring]);
  useEffect(() => () => drop.dispose(), [drop]);
  useEffect(() => () => material.dispose(), [material]);

  // Fade like a real dimmer; a dim light still has to read as on.
  const target = level > 0 ? 0.25 + 0.75 * level : 0;
  const preview = outline && !level ? 1 : 0;
  useFrame((_, dt) => {
    const k = 1 - Math.exp(-dt * 10);
    const u = material.uniforms;
    u.uLevel.value += (target - u.uLevel.value) * k;
    u.uPreview.value += (preview - u.uPreview.value) * k;
  });

  return (
    <>
      <mesh geometry={surface} material={material} raycast={() => null} renderOrder={1} />
      {!camera && (
        <lineSegments geometry={drop} raycast={() => null} renderOrder={2}>
          <lineBasicMaterial color={level ? LIT : "#9fb2cc"} transparent opacity={0.45} depthWrite={false} />
        </lineSegments>
      )}
      {outline && (
        <lineLoop geometry={ring} raycast={() => null} renderOrder={2}>
          <lineBasicMaterial color={strong ? "#ffffff" : level ? LIT : off} transparent opacity={strong ? 0.9 : 0.55} depthWrite={false} />
        </lineLoop>
      )}
    </>
  );
}

/** Colours go to the screen as-is here (no tone mapping), so keep the sRGB numbers. */
function srgb(hex: string): Vector3 {
  const c = new Color(hex).convertLinearToSRGB();
  return new Vector3(c.r, c.g, c.b);
}

function poolGeometry(f: Fixture, wallHeight: number): BufferGeometry {
  const pos: number[] = [];
  const normal: number[] = [];
  const y = f.floor.elevation + 0.012;
  f.ring.forEach((p, i) => {
    const q = f.ring[(i + 1) % f.ring.length];
    pos.push(f.pos[0], y, f.pos[2], p.x, y, p.z, q.x, y, q.z);
    normal.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  });
  for (const { a, b, y0, y1, normal: n } of litWalls(f, wallHeight)) {
    pos.push(a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y0, a[1], b[0], y1, b[1], a[0], y1, a[1]);
    for (let i = 0; i < 6; i++) normal.push(...n);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  return g;
}
