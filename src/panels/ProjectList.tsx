import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { api } from "../lib/api";
import { parseLatLon } from "../lib/geo";
import type { ProjectSummary } from "../lib/types";
import { actions } from "../store/project";

export function ProjectList() {
  const [items, setItems] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [where, setWhere] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () =>
    api.list().then(setItems).catch((e: Error) => setError(e.message));
  useEffect(() => void load(), []);

  const origin = parseLatLon(where);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!origin || !name.trim()) return;
    setBusy(true);
    try {
      const p = await api.create(name.trim(), origin);
      await actions.open(p.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function useMyLocation() {
    navigator.geolocation?.getCurrentPosition(
      (pos) => setWhere(`${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`),
      () => setError("location not available"),
    );
  }

  async function remove(p: ProjectSummary) {
    if (!window.confirm(`Delete “${p.name}”?`)) return;
    await api.remove(p.id).catch((e: Error) => setError(e.message));
    void load();
  }

  return (
    <div className="library">
      <header>
        <h1>Flight-Opt</h1>
        <p className="muted">Plan drone waypoints in 3D and 2D, then split the mission across several drones.</p>
      </header>

      <form className="card new-project" onSubmit={create}>
        <h2>New project</h2>
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Office tower survey" required />
        </label>
        <label>
          Site (lat, lon)
          <input value={where} onChange={(e) => setWhere(e.target.value)} placeholder="40.4168, -3.7038" required />
        </label>
        <div className="row">
          <button type="button" className="ghost" onClick={useMyLocation}>Use my location</button>
          <span className="muted small">Tip: right-click a spot in Google Maps to copy its coordinates.</span>
        </div>
        <button className="primary" disabled={!origin || !name.trim() || busy}>
          <Plus size={16} /> Create
        </button>
      </form>

      {error && <div className="banner error" onClick={() => setError(null)}>{error}</div>}

      <section>
        <h2>Projects</h2>
        {items === null && !error && <p className="muted">Loading…</p>}
        {items?.length === 0 && <p className="muted">No projects yet.</p>}
        <ul className="project-cards">
          {items?.map((p) => (
            <li key={p.id} className="card">
              <button className="card-open" onClick={() => void actions.open(p.id)}>
                <strong>{p.name}</strong>
                <span className="muted small">
                  {p.waypoint_count} waypoints · {p.column_count} columns · {p.has_route ? "optimized" : "not optimized"}
                </span>
                <span className="muted small">updated {new Date(p.updated_at).toLocaleString()}</span>
              </button>
              <button className="icon danger" aria-label={`Delete ${p.name}`} onClick={() => void remove(p)}>
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
