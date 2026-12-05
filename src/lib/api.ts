import { create } from "zustand";

import type { LatLon, Project, ProjectSummary } from "./types";

const BASE = (import.meta.env.VITE_API_BASE ?? "").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Render's free tier sleeps; the first request can take ~1 min. Show that instead of a frozen UI. */
export const useNet = create<{ waking: boolean }>(() => ({ waking: false }));
let slow = 0;

async function req(path: string, init?: RequestInit): Promise<Response> {
  let isSlow = false;
  const timer = setTimeout(() => {
    isSlow = true;
    slow++;
    useNet.setState({ waking: true });
  }, 4000);
  try {
    const res = await fetch(BASE + path, {
      ...init,
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    });
    if (!res.ok) {
      let detail = res.statusText;
      try {
        const body = await res.json();
        detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
      } catch {
        /* not JSON */
      }
      throw new ApiError(res.status, detail || `HTTP ${res.status}`);
    }
    return res;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, "cannot reach the API");
  } finally {
    clearTimeout(timer);
    if (isSlow && --slow === 0) useNet.setState({ waking: false });
  }
}

const json = <T>(path: string, init?: RequestInit) => req(path, init).then((r) => r.json() as Promise<T>);

export type ProjectDoc = Pick<
  Project,
  "name" | "origin" | "takeoff" | "settings" | "waypoints" | "columns" | "version"
>;

export const api = {
  health: () => json<{ status: string }>("/api/health"),
  list: () => json<ProjectSummary[]>("/api/projects"),
  create: (name: string, origin: LatLon) =>
    json<Project>("/api/projects", { method: "POST", body: JSON.stringify({ name, origin }) }),
  get: (id: string) => json<Project>(`/api/projects/${id}`),
  save: (id: string, doc: ProjectDoc) =>
    json<Project>(`/api/projects/${id}`, { method: "PUT", body: JSON.stringify(doc) }),
  remove: (id: string) => req(`/api/projects/${id}`, { method: "DELETE" }),
  optimize: (id: string) => json<Project>(`/api/projects/${id}/optimize`, { method: "POST" }),
};

/** Download through fetch so a refused export shows its reason instead of a JSON page. */
export async function download(path: string, fallbackName: string): Promise<void> {
  const res = await req(path);
  const cd = res.headers.get("Content-Disposition") ?? "";
  const name = cd.match(/filename="([^"]+)"/)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
