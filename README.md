# Flight-Opt

A 3D mission planner for drone task allocation. Place waypoints and building "columns" on a 2D map or
photorealistic 3D tiles, set altitude and heading, then let an OR-Tools vehicle-routing solver split the
mission across several drones (each flight within one battery, longest flight minimised). Export a KML
for Google Earth or a summary JPG.

A practice project for deploying a full-stack app on free tiers:

```
Browser ──► Vercel (frontend branch: React + Vite, MapLibre, three.js + Cesium ion tiles)
              │  fetch https://<api>.onrender.com/api/...
              ▼
           Render (backend branch: FastAPI + OR-Tools)
              │  Postgres (session pooler)
              ▼
           Supabase (one `projects` table, mission stored as JSONB)
```

## Branches

| Branch | What | Deployed on |
|---|---|---|
| `main` | this overview | — |
| [`backend`](../../tree/backend) | API, optimizer, KML/JPG export, SQL schema, `render.yaml` | Render |
| [`frontend`](../../tree/frontend) | web app, `vercel.json` | Vercel |

`backend` and `frontend` are orphan branches (independent histories), so each platform sees only its own
app at the repository root. Local setup with worktrees:

```bash
git clone git@github.com:javi-hv/Flight-Opt.git && cd Flight-Opt
git worktree add ../Flight-Opt-backend backend
git worktree add ../Flight-Opt-frontend frontend
```

Each branch's README explains how to run and deploy it. Local ports: API 8077, web 5174.

## Deploy checklist

1. **Supabase**: new project → SQL editor → run `sql/001_init.sql` (backend branch) → copy the
   *Session pooler* connection string.
2. **Render**: New → Blueprint → this repo, branch `backend`. Set `DATABASE_URL` and `CORS_ORIGINS`.
3. **Cesium ion** (personal account): add asset 2275207 (Google Photorealistic 3D Tiles); create a token
   with `assets:read`, restricted to the Vercel domain and `http://localhost:5174`.
4. **Vercel**: import the repo, production branch `frontend`. Set `VITE_API_BASE`,
   `VITE_CESIUM_ION_TOKEN`, `VITE_CESIUM_ASSET_ID`.
5. Put the final Vercel URL in Render's `CORS_ORIGINS`.

## Notes

- **No sign-in**: this is an open demo. Anyone with the URL can edit projects. Supabase's public REST API
  is closed (RLS on, no policies); only the API writes to the database.
- **Free tiers**: Render sleeps after ~15 min idle (the first request can take ~1 min; the app shows a
  "waking up" banner). Supabase pauses a project after a week without activity.
