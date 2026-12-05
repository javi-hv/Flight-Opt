// Mirrors backend app/schemas.py

export interface LatLon {
  lat: number;
  lon: number;
}

export interface Waypoint {
  id: string;
  name: string;
  lat: number;
  lon: number;
  alt: number; // m above takeoff
  heading: number; // deg clockwise from north
}

export interface Column {
  id: string;
  name: string;
  lat: number;
  lon: number;
  base_alt: number;
  floors: number;
  spacing: number;
  heading: number;
}

export interface MissionSettings {
  drones: number;
  battery_min: number;
  reserve_pct: number;
  speed_ms: number;
  vspeed_ms: number;
  hover_s: number;
}

export interface RoutePoint {
  lat: number;
  lon: number;
  alt: number;
  kind: "takeoff" | "waypoint" | "column_floor" | "land";
  ref: string | null;
  heading: number | null;
}

export interface DroneRoute {
  index: number;
  stops: { kind: "waypoint" | "column"; id: string }[];
  points: RoutePoint[];
  distance_m: number;
  duration_s: number;
}

export interface RouteResult {
  solved_at: string;
  settings: MissionSettings;
  drones: DroneRoute[];
  max_duration_s: number;
  total_distance_m: number;
}

export interface Project {
  id: string;
  name: string;
  origin: LatLon;
  takeoff: LatLon | null;
  settings: MissionSettings;
  waypoints: Waypoint[];
  columns: Column[];
  route: RouteResult | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  waypoint_count: number;
  column_count: number;
  has_route: boolean;
  updated_at: string;
}

export const DRONE_COLORS = [
  "#ff6b2f", "#ffb400", "#5ac83c", "#17a0d4", "#d64fb3",
  "#e04040", "#c0c020", "#ff9090", "#a0a0a0", "#60ff60",
];

export const droneColor = (index: number) => DRONE_COLORS[(index - 1) % DRONE_COLORS.length];
