import { Building2, MapPin, PlaneTakeoff, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { columnAltitudes } from "../lib/geo";
import type { Column, Waypoint } from "../lib/types";
import { actions, selectedItem, useProject } from "../store/project";

/** Number input that commits on blur / Enter and clamps to [min, max]. */
function NumberField({ label, value, onChange, min, max, step = 1, unit }: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  unit?: string;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const v = Number(text);
    if (text.trim() === "" || Number.isNaN(v)) return setText(String(value));
    const clamped = Math.min(max, Math.max(min, v));
    setText(String(clamped));
    if (clamped !== value) onChange(clamped);
  };
  return (
    <label className="field">
      <span>{label}</span>
      <span className="input-unit">
        <input
          type="number"
          value={text}
          min={min}
          max={max}
          step={step}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
        {unit && <small>{unit}</small>}
      </span>
    </label>
  );
}

function HeadingField({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="heading-field">
      <NumberField label="Heading" value={value} onChange={onChange} min={-359} max={719} unit="°" />
      <input type="range" aria-label="Heading slider" min={0} max={359} value={value}
        onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

function NameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      <span>Name</span>
      <input value={value} maxLength={80} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function WaypointForm({ w }: { w: Waypoint }) {
  const patch = (p: Partial<Waypoint>) => actions.patchWaypoint(w.id, p);
  return (
    <>
      <h3><MapPin size={16} /> Waypoint</h3>
      <NameField value={w.name} onChange={(name) => patch({ name })} />
      <NumberField label="Altitude" value={w.alt} onChange={(alt) => patch({ alt })} min={0} max={500} step={0.5} unit="m" />
      <HeadingField value={w.heading} onChange={(heading) => patch({ heading })} />
      <p className="muted small">{w.lat.toFixed(6)}, {w.lon.toFixed(6)}</p>
    </>
  );
}

function ColumnForm({ c }: { c: Column }) {
  const patch = (p: Partial<Column>) => actions.patchColumn(c.id, p);
  const alts = columnAltitudes(c.base_alt, c.floors, c.spacing);
  return (
    <>
      <h3><Building2 size={16} /> Column</h3>
      <NameField value={c.name} onChange={(name) => patch({ name })} />
      <NumberField label="Base altitude" value={c.base_alt} onChange={(base_alt) => patch({ base_alt })} min={0} max={400} step={0.5} unit="m" />
      <NumberField label="Floors" value={c.floors} onChange={(floors) => patch({ floors: Math.round(floors) })} min={1} max={100} />
      <NumberField label="Floor spacing" value={c.spacing} onChange={(spacing) => patch({ spacing })} min={0.5} max={20} step={0.1} unit="m" />
      <HeadingField value={c.heading} onChange={(heading) => patch({ heading })} />
      <p className="muted small">
        {alts.length} photo points from {alts[0]} m to {alts.at(-1)} m · flown bottom → top
      </p>
      <p className="muted small">{c.lat.toFixed(6)}, {c.lon.toFixed(6)}</p>
    </>
  );
}

function Outline() {
  const project = useProject((s) => s.project)!;
  if (!project.waypoints.length && !project.columns.length) {
    return (
      <p className="muted small">
        Pick the <strong>Waypoint</strong> or <strong>Column</strong> tool and click the map (2D) or the 3D tiles to place points.
      </p>
    );
  }
  return (
    <ul className="outline">
      {project.waypoints.map((w) => (
        <li key={w.id}>
          <button onClick={() => actions.select({ kind: "waypoint", id: w.id })}>
            <MapPin size={14} /> {w.name || "Waypoint"} <span className="muted small">{w.alt} m · {w.heading}°</span>
          </button>
        </li>
      ))}
      {project.columns.map((c) => (
        <li key={c.id}>
          <button onClick={() => actions.select({ kind: "column", id: c.id })}>
            <Building2 size={14} /> {c.name || "Column"} <span className="muted small">{c.floors} floors</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Inspector() {
  const selection = useProject((s) => s.selection);
  const item = useProject(selectedItem);
  const project = useProject((s) => s.project);
  if (!project) return null;

  if (selection?.kind === "takeoff") {
    const t = project.takeoff ?? project.origin;
    return (
      <div className="panel">
        <h3><PlaneTakeoff size={16} /> Takeoff</h3>
        <p className="muted small">{t.lat.toFixed(6)}, {t.lon.toFixed(6)}</p>
        <p className="muted small">All drones take off and land here. Altitudes are metres above this point. Drag it in 2D or use the Takeoff tool.</p>
        <button className="ghost" onClick={() => actions.select(null)}>Back to list</button>
      </div>
    );
  }
  if (item && selection) {
    return (
      <div className="panel">
        {selection.kind === "waypoint" ? <WaypointForm w={item as Waypoint} /> : <ColumnForm c={item as Column} />}
        <div className="row">
          <button className="ghost" onClick={() => actions.select(null)}>Back to list</button>
          <button className="danger" onClick={actions.deleteSelection}><Trash2 size={14} /> Delete</button>
        </div>
      </div>
    );
  }
  return (
    <div className="panel">
      <h3>Mission</h3>
      <Outline />
    </div>
  );
}
