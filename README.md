# Flight-Opt web (`frontend` branch)

React + Vite + TypeScript. 2D map (MapLibre + Esri imagery) and 3D view (Google Photorealistic 3D Tiles
through Cesium ion, rendered with three.js / react-three-fiber / 3d-tiles-renderer).

## Features

- Projects list: create (name + site lat/lon), open, delete.
- Tools (keys): **V** select/move · **W** waypoint · **C** column · **T** takeoff · **Delete** removes · **Esc** cancels.
- Place in 2D (click the map, drag to move) or 3D (click the tiles: altitude = surface + 5 m).
- Inspector: altitude and heading per waypoint; base altitude, floors, spacing and heading per column.
- Optimize: drones, battery, reserve, speeds, hover → routes per drone (colour) in both views + table.
- Export: KML (Google Earth) and summary JPG.
- Autosave: the whole project is saved 0.8 s after the last edit (`PUT` with `version`; a conflict asks to reload).

## Run locally

```bash
npm install
cp .env.example .env.local      # add your Cesium ion token for the 3D view
npm run dev                     # http://localhost:5174, /api proxied to the API on :8077
npm test && npm run build
```

The API (branch `backend`) must be running on port 8077.

## Deploy (Vercel)

Import the repo, **production branch `frontend`**, framework Vite (see `vercel.json`). Environment variables:

| Name | Value |
|---|---|
| `VITE_API_BASE` | `https://<your-api>.onrender.com` |
| `VITE_CESIUM_ION_TOKEN` | personal ion token, scope `assets:read`, allowed URLs = your Vercel domain + `http://localhost:5174` |
| `VITE_CESIUM_ASSET_ID` | `2275207` (Google Photorealistic 3D Tiles; add it to your ion assets) |

`VITE_*` values end up in the browser bundle: the ion token is public by design and protected by its
allowed-URL list.
