import { create } from "zustand";

import { ApiError, api, type ProjectDoc } from "../lib/api";
import { normHeading } from "../lib/geo";
import type { Column, MissionSettings, Project, Waypoint } from "../lib/types";

export type Selection = { kind: "waypoint" | "column"; id: string } | { kind: "takeoff" } | null;
export type Tool = "select" | "waypoint" | "column" | "takeoff";
export type SaveState = "saved" | "pending" | "saving" | "error" | "conflict";

interface State {
  project: Project | null;
  selection: Selection;
  tool: Tool;
  view: "3d" | "2d";
  saveState: SaveState;
  optimizing: boolean;
  message: { kind: "error" | "info"; text: string } | null;
}

const SAVE_DELAY_MS = 800;

export const useProject = create<State>(() => ({
  project: null,
  selection: null,
  tool: "select",
  view: "2d",
  saveState: "saved",
  optimizing: false,
  message: null,
}));

const set = useProject.setState;
const get = useProject.getState;

// ---- saving: debounced whole-document PUT with optimistic concurrency -------------------------

let timer: ReturnType<typeof setTimeout> | undefined;
let editSeq = 0;
let pendingSave: Promise<void> | null = null;

const docOf = (p: Project): ProjectDoc => ({
  name: p.name,
  origin: p.origin,
  takeoff: p.takeoff,
  settings: p.settings,
  waypoints: p.waypoints,
  columns: p.columns,
  version: p.version,
});

/** Apply a local edit. `affectsRoute` = the optimizer input changed, so the shown route is stale. */
function edit(fn: (p: Project) => Project, affectsRoute = true) {
  const p = get().project;
  if (!p || get().saveState === "conflict") return;
  const next = fn(p);
  set({ project: affectsRoute ? { ...next, route: null } : next, saveState: "pending" });
  editSeq++;
  clearTimeout(timer);
  timer = setTimeout(() => void flush(), SAVE_DELAY_MS);
}

export async function flush(): Promise<void> {
  clearTimeout(timer);
  if (pendingSave) await pendingSave;
  const p = get().project;
  if (!p || get().saveState !== "pending") return;
  const seq = editSeq;
  set({ saveState: "saving" });
  pendingSave = (async () => {
    try {
      const saved = await api.save(p.id, docOf(p));
      const cur = get().project;
      if (!cur || cur.id !== saved.id) return;
      if (editSeq === seq) {
        set({ project: saved, saveState: "saved" });
      } else {
        // edits arrived while saving: keep them, adopt the new version, save again
        set({ project: { ...cur, version: saved.version }, saveState: "pending" });
        timer = setTimeout(() => void flush(), SAVE_DELAY_MS);
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        set({ saveState: "conflict", message: { kind: "error", text: e.message } });
      } else {
        set({ saveState: "error", message: { kind: "error", text: `Save failed: ${(e as Error).message}` } });
        timer = setTimeout(() => {
          if (get().saveState === "error") {
            set({ saveState: "pending" });
            void flush();
          }
        }, 5000);
      }
    }
  })();
  await pendingSave;
  pendingSave = null;
}

// ---- actions ----------------------------------------------------------------------------------

const uid = () => crypto.randomUUID();

function nextName(prefix: string, names: string[]): string {
  const re = new RegExp(`^${prefix} (\\d+)$`);
  const n = Math.max(0, ...names.map((x) => +(x.match(re)?.[1] ?? 0)));
  return `${prefix} ${n + 1}`;
}

const round = (v: number, d = 7) => +v.toFixed(d);

export const actions = {
  async open(id: string) {
    set({ project: null, selection: null, saveState: "saved", message: null, tool: "select" });
    const project = await api.get(id);
    set({ project });
    const url = new URL(location.href);
    url.searchParams.set("p", id);
    history.replaceState(null, "", url);
  },

  async close() {
    await flush();
    set({ project: null, selection: null });
    const url = new URL(location.href);
    url.searchParams.delete("p");
    history.replaceState(null, "", url);
  },

  async reload() {
    const p = get().project;
    if (p) await actions.open(p.id);
  },

  setTool: (tool: Tool) => set({ tool }),
  setView: (view: "3d" | "2d") => set({ view }),
  select: (selection: Selection) => set({ selection }),
  dismissMessage: () => set({ message: null }),
  info: (text: string) => set({ message: { kind: "info", text } }),

  /** Place with the active tool at a picked location (2D map or 3D surface). */
  place(lat: number, lon: number, alt?: number) {
    const tool = get().tool;
    if (tool === "waypoint") actions.addWaypoint(lat, lon, alt);
    else if (tool === "column") actions.addColumn(lat, lon, alt);
    else if (tool === "takeoff") actions.setTakeoff(lat, lon);
  },

  addWaypoint(lat: number, lon: number, alt = 30) {
    const id = uid();
    edit((p) => {
      const prev = p.waypoints.at(-1);
      const wp: Waypoint = {
        id,
        name: nextName("WP", p.waypoints.map((w) => w.name)),
        lat: round(lat),
        lon: round(lon),
        alt: +Math.min(500, Math.max(0, alt)).toFixed(1),
        heading: prev?.heading ?? 0,
      };
      return { ...p, waypoints: [...p.waypoints, wp] };
    });
    set({ selection: { kind: "waypoint", id } });
  },

  addColumn(lat: number, lon: number, baseAlt = 5) {
    const id = uid();
    edit((p) => {
      const col: Column = {
        id,
        name: nextName("Column", p.columns.map((c) => c.name)),
        lat: round(lat),
        lon: round(lon),
        base_alt: +Math.min(400, Math.max(0, baseAlt)).toFixed(1),
        floors: 5,
        spacing: 3.5,
        heading: 0,
      };
      return { ...p, columns: [...p.columns, col] };
    });
    set({ selection: { kind: "column", id } });
  },

  setTakeoff(lat: number, lon: number) {
    edit((p) => ({ ...p, takeoff: { lat: round(lat), lon: round(lon) } }));
    set({ selection: { kind: "takeoff" }, tool: "select" });
  },

  move(sel: NonNullable<Selection>, lat: number, lon: number) {
    if (sel.kind === "takeoff") return actions.setTakeoff(lat, lon);
    const pos = { lat: round(lat), lon: round(lon) };
    if (sel.kind === "waypoint") actions.patchWaypoint(sel.id, pos);
    else actions.patchColumn(sel.id, pos);
  },

  patchWaypoint(id: string, patch: Partial<Waypoint>) {
    if (patch.heading !== undefined) patch.heading = normHeading(patch.heading);
    const onlyName = Object.keys(patch).every((k) => k === "name");
    edit((p) => ({ ...p, waypoints: p.waypoints.map((w) => (w.id === id ? { ...w, ...patch } : w)) }), !onlyName);
  },

  patchColumn(id: string, patch: Partial<Column>) {
    if (patch.heading !== undefined) patch.heading = normHeading(patch.heading);
    const onlyName = Object.keys(patch).every((k) => k === "name");
    edit((p) => ({ ...p, columns: p.columns.map((c) => (c.id === id ? { ...c, ...patch } : c)) }), !onlyName);
  },

  patchSettings(patch: Partial<MissionSettings>) {
    edit((p) => ({ ...p, settings: { ...p.settings, ...patch } }));
  },

  rename(name: string) {
    edit((p) => ({ ...p, name }), false);
  },

  deleteSelection() {
    const sel = get().selection;
    if (!sel || sel.kind === "takeoff") return;
    edit((p) =>
      sel.kind === "waypoint"
        ? { ...p, waypoints: p.waypoints.filter((w) => w.id !== sel.id) }
        : { ...p, columns: p.columns.filter((c) => c.id !== sel.id) },
    );
    set({ selection: null });
  },

  async optimize() {
    const p = get().project;
    if (!p || get().optimizing) return;
    set({ optimizing: true, message: null });
    try {
      await flush();
      if (get().saveState === "conflict" || get().saveState === "error") return;
      const seq = editSeq;
      const res = await api.optimize(p.id);
      if (editSeq !== seq) return; // edited while solving: the result is already stale
      set({ project: res });
    } catch (e) {
      set({ message: { kind: "error", text: (e as Error).message } });
    } finally {
      set({ optimizing: false });
    }
  },
};

export const selectedItem = (s: State): Waypoint | Column | null => {
  const sel = s.selection;
  if (!s.project || !sel || sel.kind === "takeoff") return null;
  const list: (Waypoint | Column)[] = sel.kind === "waypoint" ? s.project.waypoints : s.project.columns;
  return list.find((x) => x.id === sel.id) ?? null;
};
