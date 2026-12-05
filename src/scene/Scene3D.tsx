import { Line } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { CesiumIonAuthPlugin, GLTFExtensionsPlugin, TilesFadePlugin } from "3d-tiles-renderer/plugins";
import {
  EastNorthUpFrame,
  GlobeControls,
  TilesAttributionOverlay,
  TilesPlugin,
  TilesRenderer,
  TilesRendererContext,
} from "3d-tiles-renderer/r3f";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Group, Matrix4, Raycaster, Vector2, Vector3 } from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";

import { DEG, Frame, columnAltitudes } from "../lib/geo";
import { droneColor, type LatLon } from "../lib/types";
import { actions, useProject, type Selection } from "../store/project";

const ION_TOKEN = import.meta.env.VITE_CESIUM_ION_TOKEN as string | undefined;
const ASSET_ID = (import.meta.env.VITE_CESIUM_ASSET_ID as string | undefined) || "2275207";

// plugin args are compared shallowly: keep them stable for the lifetime of the page
const dracoLoader = new DRACOLoader().setDecoderPath("https://www.gstatic.com/draco/versioned/decoders/1.5.7/");
const ionArgs: [ConstructorParameters<typeof CesiumIonAuthPlugin>[0]] = [
  { apiToken: ION_TOKEN ?? "", assetId: ASSET_ID, autoRefreshToken: true },
];
const gltfArgs: [ConstructorParameters<typeof GLTFExtensionsPlugin>[0]] = [{ dracoLoader }];

const PLACE_OFFSET_M = 5; // new points float this far above the clicked surface

export function Scene3D() {
  if (!ION_TOKEN) {
    return (
      <div className="viewport-empty">
        <p>3D view needs a Cesium ion token.</p>
        <p>
          Set <code>VITE_CESIUM_ION_TOKEN</code> in <code>.env.local</code> (or in Vercel) and reload.
        </p>
      </div>
    );
  }
  return (
    <Canvas className="viewport-fill" camera={{ position: [0, 0, 1e7], near: 1, far: 1e8 }} gl={{ logarithmicDepthBuffer: true }}>
      <ambientLight intensity={1.2} />
      <directionalLight position={[1, 1, 1]} intensity={1.5} />
      <TilesRenderer errorTarget={12}>
        <TilesPlugin plugin={CesiumIonAuthPlugin} args={ionArgs} />
        <TilesPlugin plugin={GLTFExtensionsPlugin} args={gltfArgs} />
        <TilesPlugin plugin={TilesFadePlugin} />
        <GlobeControls enableDamping />
        <TilesAttributionOverlay />
        <Site />
      </TilesRenderer>
    </Canvas>
  );
}

/** Mission content anchored in an east-north-up frame at the takeoff point, on the measured ground. */
function Site() {
  const tiles = useContext(TilesRendererContext);
  const { camera, gl } = useThree();
  const project = useProject((s) => s.project);
  const selection = useProject((s) => s.selection);
  const markers = useRef<Group>(null);
  const [groundH, setGroundH] = useState<number | null>(null);
  const anchor: LatLon | null = project ? (project.takeoff ?? project.origin) : null;
  const framedFor = useRef<string | null>(null);
  const frame = useMemo(() => (anchor ? new Frame(anchor.lat, anchor.lon) : null), [anchor?.lat, anchor?.lon]);

  // ground height under the anchor: ray straight down onto the tiles, refined as finer tiles load
  const tick = useRef(0);
  useEffect(() => setGroundH(null), [anchor?.lat, anchor?.lon]);
  useFrame(() => {
    if (!tiles || !anchor || ++tick.current % 20 !== 0) return;
    const e = tiles.ellipsoid;
    const top = e.getCartographicToPosition(anchor.lat * DEG, anchor.lon * DEG, 9000, new Vector3());
    const surface = e.getCartographicToPosition(anchor.lat * DEG, anchor.lon * DEG, 0, new Vector3());
    if (camera.position.distanceTo(surface) > 20000) return;
    const ray = new Raycaster(top, surface.clone().sub(top).normalize());
    (ray as Raycaster & { firstHitOnly?: boolean }).firstHitOnly = true;
    const hit = ray.intersectObject(tiles.group, true)[0];
    if (!hit) return;
    const local = hit.point.clone().applyMatrix4(new Matrix4().copy(tiles.group.matrixWorld).invert());
    const h = e.getPositionToCartographic(local, {}).height;
    setGroundH((prev) => (prev === null || Math.abs(prev - h) > 0.3 ? h : prev));
  });

  // camera: start high above the site, then frame it once the ground is known
  useEffect(() => {
    if (!tiles || !anchor) return;
    aimCamera(tiles.ellipsoid, camera, anchor, 0, 9000, 0.02);
  }, [tiles, project?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!tiles || !anchor || groundH === null || framedFor.current === project?.id) return;
    framedFor.current = project?.id ?? null;
    aimCamera(tiles.ellipsoid, camera, anchor, groundH, groundH + 320, 0.0032);
  }, [groundH]); // eslint-disable-line react-hooks/exhaustive-deps

  // click = select a marker, or place with the active tool on the tiles surface
  useEffect(() => {
    if (!tiles) return;
    const canvas = gl.domElement;
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5 || e.button !== 0) return;
      down = null;
      const rect = canvas.getBoundingClientRect();
      const ndc = new Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      const ray = new Raycaster();
      ray.setFromCamera(ndc, camera);
      const { tool } = useProject.getState();

      if (tool === "select") {
        const m = markers.current ? ray.intersectObject(markers.current, true) : [];
        const tagged = m.map((h) => h.object.userData.sel as Selection | undefined).find(Boolean);
        actions.select(tagged ?? null);
        return;
      }
      (ray as Raycaster & { firstHitOnly?: boolean }).firstHitOnly = true;
      const hit = ray.intersectObject(tiles.group, true)[0];
      if (!hit) return;
      const g = groundRef.current;
      if (g === null) {
        actions.info("Waiting for the 3D ground to load…");
        return;
      }
      const local = hit.point.clone().applyMatrix4(new Matrix4().copy(tiles.group.matrixWorld).invert());
      const c = tiles.ellipsoid.getPositionToCartographic(local, {});
      const surfaceAlt = c.height - g;
      actions.place(c.lat / DEG, c.lon / DEG, Math.max(0, surfaceAlt) + PLACE_OFFSET_M);
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    return () => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
    };
  }, [tiles, camera, gl]);
  const groundRef = useRef<number | null>(null);
  groundRef.current = groundH;

  if (!project || !anchor || !frame || groundH === null) return null;
  const enu = (lat: number, lon: number, alt: number): [number, number, number] => {
    const [x, y] = frame.toXY(lat, lon);
    return [x, y, alt];
  };
  const isSel = (kind: string, id?: string) =>
    !!selection && selection.kind === kind && (kind === "takeoff" || ("id" in selection && selection.id === id));

  return (
    <EastNorthUpFrame lat={anchor.lat * DEG} lon={anchor.lon * DEG} height={groundH}>
      <group ref={markers}>
        <mesh position={[0, 0, 0.3]} rotation={[Math.PI / 2, 0, 0]} userData={{ sel: { kind: "takeoff" } }}>
          <cylinderGeometry args={[2.5, 2.5, 0.6, 24]} />
          <meshBasicMaterial color={isSel("takeoff") ? "#ffd400" : "#111111"} />
        </mesh>
        {project.waypoints.map((w) => (
          <Pin key={w.id} at={enu(w.lat, w.lon, w.alt)} heading={w.heading} color="#1f6feb"
            selected={isSel("waypoint", w.id)} sel={{ kind: "waypoint", id: w.id }} />
        ))}
        {project.columns.map((c) => {
          const alts = columnAltitudes(c.base_alt, c.floors, c.spacing);
          const sel: Selection = { kind: "column", id: c.id };
          const selected = isSel("column", c.id);
          const [x, y] = frame.toXY(c.lat, c.lon);
          return (
            <group key={c.id}>
              <Line points={[[x, y, 0], [x, y, alts.at(-1)!]]} color={selected ? "#ffd400" : "#8b5cf6"} lineWidth={2} />
              {alts.map((a, k) => (
                <Pin key={k} at={[x, y, a]} heading={c.heading} color="#8b5cf6" selected={selected} sel={sel} small noStem />
              ))}
            </group>
          );
        })}
      </group>
      {project.route?.drones.map((d) => (
        <Line key={d.index} points={d.points.map((p) => enu(p.lat, p.lon, p.alt))} color={droneColor(d.index)} lineWidth={3.5} />
      ))}
    </EastNorthUpFrame>
  );
}

function Pin({ at, heading, color, selected, sel, small, noStem }: {
  at: [number, number, number];
  heading: number;
  color: string;
  selected: boolean;
  sel: Selection;
  small?: boolean;
  noStem?: boolean;
}) {
  const r = small ? 0.9 : 1.3;
  const c = selected ? "#ffd400" : color;
  const [x, y, z] = at;
  return (
    <group position={[x, y, z]}>
      <mesh userData={{ sel }}>
        <sphereGeometry args={[r, 16, 12]} />
        <meshBasicMaterial color={c} />
      </mesh>
      {/* heading arrow: cone points +Y (north) before rotating clockwise by the heading */}
      <group rotation={[0, 0, -heading * DEG]}>
        <mesh position={[0, r + 1.4, 0]} userData={{ sel }}>
          <coneGeometry args={[r * 0.6, 2.4, 12]} />
          <meshBasicMaterial color={c} />
        </mesh>
      </group>
      {!noStem && <Line points={[[0, 0, 0], [0, 0, -z]]} color={c} lineWidth={1} transparent opacity={0.6} />}
    </group>
  );
}

function aimCamera(
  e: { getCartographicToPosition: (a: number, b: number, h: number, t: Vector3) => Vector3; getCartographicToNormal: (a: number, b: number, t: Vector3) => Vector3 },
  camera: { position: Vector3; up: Vector3; lookAt: (v: Vector3) => void; updateMatrixWorld: () => void },
  at: LatLon,
  groundH: number,
  camH: number,
  southDeg: number,
) {
  const target = e.getCartographicToPosition(at.lat * DEG, at.lon * DEG, groundH, new Vector3());
  e.getCartographicToPosition((at.lat - southDeg) * DEG, at.lon * DEG, camH, camera.position);
  e.getCartographicToNormal(at.lat * DEG, at.lon * DEG, camera.up);
  camera.lookAt(target);
  camera.updateMatrixWorld();
}
