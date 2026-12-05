# Flight-Opt API (`backend` branch)

FastAPI + Postgres (Supabase) + OR-Tools. Stores drone missions and splits them across several drones.

## Run locally

```bash
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r requirements-dev.txt
docker compose up -d db          # Postgres 16 on :5434, schema from sql/001_init.sql
cp .env.example .env
.venv/bin/uvicorn app.main:app --reload --port 8077   # http://localhost:8077/docs
.venv/bin/python -m pytest -q             # API tests skip if the database is down
```

## Data model

One table, `projects`: one row per project, the mission inside JSONB columns (`waypoints`, `columns`,
`settings`, `route`). Loading or saving a project is a single query. `PUT` sends the whole document
with its `version`; a stale version answers **409**. The stored `route` is cleared whenever an input
of the optimizer changes.

## Optimizer

`app/optimizer.py`: capacitated vehicle routing on OR-Tools. Takeoff = depot, each waypoint a node,
each column an atomic node flown bottom → top. Every flight must fit one battery (minus reserve);
the global span cost minimises the longest flight. Unneeded drones are left out of the result.

## Endpoints

| Method | Path | |
|---|---|---|
| GET | `/api/health` | liveness |
| GET/POST | `/api/projects` | list / create |
| GET/PUT/DELETE | `/api/projects/{id}` | read / save (with `version`) / delete |
| POST | `/api/projects/{id}/optimize` | run the solver, store the route |
| GET | `/api/projects/{id}/export.kml` | Google Earth file |
| GET | `/api/projects/{id}/summary.jpg` | summary image |

## Deploy (Render + Supabase)

1. Supabase: new project → SQL editor → run `sql/001_init.sql` → **Connect → Session pooler** URI.
2. Render: New → Blueprint → this repo, branch `backend` (`render.yaml`). Set `DATABASE_URL` and
   `CORS_ORIGINS` (the Vercel URL, comma-separated with `http://localhost:5174`).
