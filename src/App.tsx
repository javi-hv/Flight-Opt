import { ArrowLeft, Box, Building2, Map as MapIcon, MapPin, MousePointer2, PlaneTakeoff } from "lucide-react";
import { Suspense, lazy, useEffect } from "react";

import { useNet } from "./lib/api";
import { Inspector } from "./panels/Inspector";
import { OptimizePanel } from "./panels/OptimizePanel";
import { ProjectList } from "./panels/ProjectList";
import { actions, useProject, type SaveState, type Tool } from "./store/project";

const Map2D = lazy(() => import("./map2d/Map2D").then((m) => ({ default: m.Map2D })));
const Scene3D = lazy(() => import("./scene/Scene3D").then((m) => ({ default: m.Scene3D })));

const TOOLS: { tool: Tool; label: string; key: string; Icon: typeof MapPin }[] = [
  { tool: "select", label: "Select / move", key: "V", Icon: MousePointer2 },
  { tool: "waypoint", label: "Waypoint", key: "W", Icon: MapPin },
  { tool: "column", label: "Column", key: "C", Icon: Building2 },
  { tool: "takeoff", label: "Takeoff", key: "T", Icon: PlaneTakeoff },
];

const SAVE_LABEL: Record<SaveState, string> = {
  saved: "Saved",
  pending: "Unsaved…",
  saving: "Saving…",
  error: "Save failed, retrying",
  conflict: "Changed elsewhere",
};

function useHotkeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select") || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const tool = TOOLS.find((x) => x.key.toLowerCase() === k)?.tool;
      if (tool) actions.setTool(tool);
      else if (k === "escape") {
        actions.setTool("select");
        actions.select(null);
      } else if (k === "delete" || k === "backspace") actions.deleteSelection();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function Planner() {
  const project = useProject((s) => s.project)!;
  const view = useProject((s) => s.view);
  const tool = useProject((s) => s.tool);
  const saveState = useProject((s) => s.saveState);
  useHotkeys();

  return (
    <div className="planner">
      <header className="topbar">
        <button className="icon" aria-label="Back to projects" onClick={() => void actions.close()}>
          <ArrowLeft size={18} />
        </button>
        <input className="project-name" aria-label="Project name" value={project.name} maxLength={120}
          onChange={(e) => e.target.value.trim() && actions.rename(e.target.value)} />
        <span className={`save-state ${saveState}`}>{SAVE_LABEL[saveState]}</span>
        {saveState === "conflict" && <button className="ghost" onClick={() => void actions.reload()}>Reload</button>}
        <div className="seg" role="group" aria-label="View">
          <button className={view === "2d" ? "on" : ""} onClick={() => actions.setView("2d")}><MapIcon size={15} /> 2D</button>
          <button className={view === "3d" ? "on" : ""} onClick={() => actions.setView("3d")}><Box size={15} /> 3D</button>
        </div>
      </header>

      <nav className="toolrail" aria-label="Tools">
        {TOOLS.map(({ tool: t, label, key, Icon }) => (
          <button key={t} className={tool === t ? "on" : ""} title={`${label} (${key})`} aria-label={label}
            onClick={() => actions.setTool(t)}>
            <Icon size={18} />
          </button>
        ))}
      </nav>

      <main className="viewport">
        <Suspense fallback={<div className="viewport-empty">Loading view…</div>}>
          {view === "2d" ? <Map2D /> : <Scene3D />}
        </Suspense>
      </main>

      <aside className="sidebar">
        <Inspector />
        <OptimizePanel />
      </aside>
    </div>
  );
}

export default function App() {
  const hasProject = useProject((s) => !!s.project);
  const message = useProject((s) => s.message);
  const waking = useNet((s) => s.waking);

  useEffect(() => {
    const id = new URLSearchParams(location.search).get("p");
    if (id) actions.open(id).catch(() => actions.close());
  }, []);

  useEffect(() => {
    if (message?.kind !== "info") return;
    const t = setTimeout(actions.dismissMessage, 3000);
    return () => clearTimeout(t);
  }, [message]);

  return (
    <>
      {waking && <div className="banner info top">Waking up the API server (free tier, can take up to a minute)…</div>}
      {message && (
        <div className={`banner ${message.kind} toast`} role="status" onClick={actions.dismissMessage}>
          {message.text}
        </div>
      )}
      {hasProject ? <Planner /> : <ProjectList />}
    </>
  );
}
