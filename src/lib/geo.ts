// Same flat-earth frame as backend app/geo.py: x = east (m), y = north (m).

export const M_PER_DEG_LAT = 111_320;
export const DEG = Math.PI / 180;

export class Frame {
  constructor(readonly lat0: number, readonly lon0: number) {}

  get mPerDegLon(): number {
    return M_PER_DEG_LAT * Math.cos(this.lat0 * DEG);
  }

  toXY(lat: number, lon: number): [number, number] {
    return [(lon - this.lon0) * this.mPerDegLon, (lat - this.lat0) * M_PER_DEG_LAT];
  }

  toLatLon(x: number, y: number): [number, number] {
    return [this.lat0 + y / M_PER_DEG_LAT, this.lon0 + x / this.mPerDegLon];
  }
}

export function columnAltitudes(baseAlt: number, floors: number, spacing: number): number[] {
  return Array.from({ length: floors }, (_, k) => +(baseAlt + k * spacing).toFixed(3));
}

/** Point `dist` metres from (lat, lon) along `headingDeg` (clockwise from north). */
export function offset(lat: number, lon: number, headingDeg: number, dist: number): [number, number] {
  const f = new Frame(lat, lon);
  return f.toLatLon(Math.sin(headingDeg * DEG) * dist, Math.cos(headingDeg * DEG) * dist);
}

export const normHeading = (h: number) => ((Math.round(h) % 360) + 360) % 360;

/** "40.4168, -3.7038" or "40.4168 -3.7038" → {lat, lon} */
export function parseLatLon(text: string): { lat: number; lon: number } | null {
  const m = text.trim().match(/^(-?\d+(?:\.\d+)?)[\s,;]+(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = +m[1];
  const lon = +m[2];
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}
