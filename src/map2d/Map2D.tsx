import type { Feature, FeatureCollection } from "geojson";
import { Map as MLMap, NavigationControl, ScaleControl, setWorkerUrl, type GeoJSONSource, type MapMouseEvent } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";

import { offset } from "../lib/geo";
import { droneColor, type Project } from "../lib/types";
import { actions, useProject, type Selection } from "../store/project";

// MapLibre 6 ships its worker as a separate ES module; let Vite bundle it and hand over the URL.
setWorkerUrl(workerUrl);

type FC = FeatureCollection;
const empty: FC = { type: "FeatureCollection", features: [] };

const POINT_LAYERS = ["plan-points"];

function sameSel(a: Selection, kind: string, id?: string) {
  if (!a) return false;
  if (a.kind === "takeoff") return kind === "takeoff";
  return a.kind === kind && a.id === id;
}

function planFeatures(p: Project, sel: Selection): { points: FC; headings: FC } {
  const points: Feature[] = [];
  const headings: Feature[] = [];
  const home = p.takeoff ?? p.origin;
  points.push({
    type: "Feature",
    geometry: { type: "Point", coordinates: [home.lon, home.lat] },
    properties: { kind: "takeoff", id: "takeoff", selected: sameSel(sel, "takeoff") },
  });
  const items = [
    ...p.waypoints.map((w) => ({ ...w, kind: "waypoint" })),
    ...p.columns.map((c) => ({ ...c, kind: "column" })),
  ];
  for (const it of items) {
    points.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [it.lon, it.lat] },
      properties: { kind: it.kind, id: it.id, selected: sameSel(sel, it.kind, it.id) },
    });
    const [lat2, lon2] = offset(it.lat, it.lon, it.heading, 14);
    headings.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates: [[it.lon, it.lat], [lon2, lat2]] },
      properties: { kind: it.kind },
    });
  }
  return { points: { type: "FeatureCollection", features: points }, headings: { type: "FeatureCollection", features: headings } };
}

function routeFeatures(p: Project): FC {
  if (!p.route) return empty;
  return {
    type: "FeatureCollection",
    features: p.route.drones.map((d) => ({
      type: "Feature",
      geometry: { type: "LineString", coordinates: d.points.map((pt) => [pt.lon, pt.lat]) },
      properties: { color: droneColor(d.index), drone: d.index },
    })),
  };
}

export function Map2D() {
  const el = useRef<HTMLDivElement>(null);
  const projectId = useProject((s) => s.project?.id);

  useEffect(() => {
    const p0 = useProject.getState().project;
    if (!el.current || !p0) return;
    const center = p0.takeoff ?? p0.origin;
    const map = new MLMap({
      container: el.current,
      center: [center.lon, center.lat],
      zoom: 17.5,
      maxZoom: 21,
      attributionControl: { compact: true },
      style: {
        version: 8,
        sources: {
          imagery: {
            type: "raster",
            tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
            tileSize: 256,
            maxzoom: 19,
            attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
          },
        },
        layers: [{ id: "imagery", type: "raster", source: "imagery" }],
      },
    });
    // frame every point of the plan (or just the site when it is empty)
    const lons = [center.lon, ...p0.waypoints.map((w) => w.lon), ...p0.columns.map((c) => c.lon)];
    const lats = [center.lat, ...p0.waypoints.map((w) => w.lat), ...p0.columns.map((c) => c.lat)];
    if (lons.length > 1) {
      map.fitBounds(
        [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
        { padding: 60, maxZoom: 18.5, duration: 0 },
      );
    }
    map.addControl(new NavigationControl({ visualizePitch: true }), "top-right");
    map.addControl(new ScaleControl({ unit: "metric" }), "bottom-left");

    let dragging: NonNullable<Selection> | null = null;

    const sync = () => {
      const s = useProject.getState();
      if (!s.project || !map.isStyleLoaded()) return;
      const { points, headings } = planFeatures(s.project, s.selection);
      (map.getSource("points") as GeoJSONSource | undefined)?.setData(points);
      (map.getSource("headings") as GeoJSONSource | undefined)?.setData(headings);
      (map.getSource("routes") as GeoJSONSource | undefined)?.setData(routeFeatures(s.project));
      map.getCanvas().style.cursor = s.tool === "select" ? "" : "crosshair";
    };

    map.on("load", () => {
      map.addSource("routes", { type: "geojson", data: empty });
      map.addSource("headings", { type: "geojson", data: empty });
      map.addSource("points", { type: "geojson", data: empty });
      map.addLayer({
        id: "routes-casing", type: "line", source: "routes",
        paint: { "line-color": "#000", "line-width": 6, "line-opacity": 0.35 },
        layout: { "line-join": "round", "line-cap": "round" },
      });
      map.addLayer({
        id: "routes", type: "line", source: "routes",
        paint: { "line-color": ["get", "color"], "line-width": 3.5 },
        layout: { "line-join": "round", "line-cap": "round" },
      });
      map.addLayer({
        id: "headings", type: "line", source: "headings",
        paint: { "line-color": "#ffffff", "line-width": 2.5 },
      });
      map.addLayer({
        id: "plan-points", type: "circle", source: "points",
        paint: {
          "circle-radius": ["match", ["get", "kind"], "takeoff", 9, "column", 9, 7],
          "circle-color": ["match", ["get", "kind"], "takeoff", "#111111", "column", "#8b5cf6", "#1f6feb"],
          "circle-stroke-color": ["case", ["get", "selected"], "#ffd400", "#ffffff"],
          "circle-stroke-width": ["case", ["get", "selected"], 4, 2],
        },
      });
      sync();
    });

    const unsub = useProject.subscribe(sync);

    const hit = (e: MapMouseEvent) => {
      const f = map.queryRenderedFeatures(e.point, { layers: POINT_LAYERS })[0];
      if (!f) return null;
      const { kind, id } = f.properties as { kind: string; id: string };
      return (kind === "takeoff" ? { kind: "takeoff" } : { kind, id }) as NonNullable<Selection>;
    };

    map.on("click", (e) => {
      const { tool } = useProject.getState();
      if (tool !== "select") {
        actions.place(e.lngLat.lat, e.lngLat.lng);
        return;
      }
      actions.select(hit(e));
    });

    // drag points with the select tool
    map.on("mousedown", "plan-points", (e) => {
      if (useProject.getState().tool !== "select") return;
      const h = hit(e);
      if (!h) return;
      e.preventDefault();
      dragging = h;
      actions.select(h);
      map.getCanvas().style.cursor = "grabbing";
    });
    map.on("mousemove", (e) => {
      if (dragging) actions.move(dragging, e.lngLat.lat, e.lngLat.lng);
      else if (useProject.getState().tool === "select") {
        map.getCanvas().style.cursor = hit(e) ? "grab" : "";
      }
    });
    map.on("mouseup", () => {
      dragging = null;
    });

    return () => {
      unsub();
      map.remove();
    };
  }, [projectId]);

  return <div ref={el} className="viewport-fill" />;
}
