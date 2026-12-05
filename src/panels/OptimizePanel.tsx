import { FileDown, Image, Route } from "lucide-react";
import { useState } from "react";

import { download } from "../lib/api";
import { droneColor, type MissionSettings } from "../lib/types";
import { actions, flush, useProject } from "../store/project";

const FIELDS: { key: keyof MissionSettings; label: string; min: number; max: number; step: number; unit: string; scale?: number }[] = [
  { key: "drones", label: "Drones", min: 1, max: 10, step: 1, unit: "" },
  { key: "battery_min", label: "Battery", min: 1, max: 60, step: 1, unit: "min" },
  { key: "reserve_pct", label: "Reserve", min: 0, max: 80, step: 5, unit: "%", scale: 100 },
  { key: "speed_ms", label: "Speed", min: 1, max: 20, step: 0.5, unit: "m/s" },
  { key: "vspeed_ms", label: "Vertical speed", min: 0.5, max: 10, step: 0.5, unit: "m/s" },
  { key: "hover_s", label: "Hover per photo", min: 0, max: 60, step: 1, unit: "s" },
];

const mins = (s: number) => `${(s / 60).toFixed(1)} min`;

export function OptimizePanel() {
  const project = useProject((s) => s.project)!;
  const optimizing = useProject((s) => s.optimizing);
  const [exporting, setExporting] = useState(false);
  const s = project.settings;
  const route = project.route;
  const empty = !project.waypoints.length && !project.columns.length;

  async function exportFile(kind: "kml" | "jpg") {
    setExporting(true);
    try {
      await flush(); // the server exports what it has stored
      const path = kind === "kml" ? `/api/projects/${project.id}/export.kml` : `/api/projects/${project.id}/summary.jpg`;
      await download(path, `mission.${kind}`);
    } catch (e) {
      useProject.setState({ message: { kind: "error", text: (e as Error).message } });
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="panel">
      <h3><Route size={16} /> Optimize</h3>
      <div className="settings-grid">
        {FIELDS.map((f) => {
          const scale = f.scale ?? 1;
          return (
            <label key={f.key} className="field">
              <span>{f.label}</span>
              <span className="input-unit">
                <input
                  type="number"
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  value={+(s[f.key] * scale).toFixed(2)}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (e.target.value === "" || Number.isNaN(v)) return;
                    const clamped = Math.min(f.max, Math.max(f.min, v));
                    actions.patchSettings({ [f.key]: f.key === "drones" ? Math.round(clamped) : clamped / scale });
                  }}
                />
                {f.unit && <small>{f.unit}</small>}
              </span>
            </label>
          );
        })}
      </div>
      <button className="primary wide" disabled={empty || optimizing} onClick={() => void actions.optimize()}>
        {optimizing ? "Optimizing…" : "Optimize routes"}
      </button>

      {route ? (
        <>
          <table className="route-table">
            <thead>
              <tr><th>Drone</th><th>Stops</th><th>Distance</th><th>Time</th></tr>
            </thead>
            <tbody>
              {route.drones.map((d) => (
                <tr key={d.index}>
                  <td><span className="swatch" style={{ background: droneColor(d.index) }} /> {d.index}</td>
                  <td>{d.stops.length}</td>
                  <td>{Math.round(d.distance_m)} m</td>
                  <td>{mins(d.duration_s)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">
            Longest flight {mins(route.max_duration_s)} · total {Math.round(route.total_distance_m)} m
            {route.drones.length < route.settings.drones && ` · ${route.drones.length} of ${route.settings.drones} drones needed`}
          </p>
        </>
      ) : (
        !empty && <p className="muted small">Not optimized yet (or the plan changed since the last run).</p>
      )}

      <div className="row">
        <button className="ghost" disabled={empty || exporting} onClick={() => void exportFile("kml")}>
          <FileDown size={14} /> KML
        </button>
        <button className="ghost" disabled={!route || exporting} onClick={() => void exportFile("jpg")}
          title={route ? "" : "Optimize first"}>
          <Image size={14} /> Summary JPG
        </button>
      </div>
    </div>
  );
}
