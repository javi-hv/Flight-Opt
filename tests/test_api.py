"""API tests against a real Postgres. Run `docker compose up -d db` first.

Skipped when the database is not reachable.
"""

import os

import psycopg
import pytest

TEST_DB = os.environ.get("DATABASE_URL", "postgresql://flightopt:flightopt@localhost:5434/flightopt")

try:
    psycopg.connect(TEST_DB, connect_timeout=2).close()
except psycopg.OperationalError:
    pytest.skip("test database not reachable (docker compose up -d db)", allow_module_level=True)

os.environ["DATABASE_URL"] = TEST_DB
os.environ["OPTIMIZER_TIME_LIMIT_S"] = "1"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def doc(p: dict, **changes) -> dict:
    body = {k: p[k] for k in ("name", "origin", "takeoff", "settings", "waypoints", "columns", "version")}
    body.update(changes)
    return body


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_crud_optimize_and_exports(client):
    r = client.post("/api/projects", json={"name": "API test", "origin": {"lat": 40.0, "lon": -3.7}})
    assert r.status_code == 201
    p = r.json()
    pid = p["id"]
    assert p["version"] == 1 and p["waypoints"] == [] and p["settings"]["drones"] == 2

    wps = [{"id": f"w{i}", "lat": 40.0 + i * 0.0005, "lon": -3.7, "alt": 30, "heading": 90} for i in range(1, 5)]
    cols = [{"id": "c1", "lat": 40.0, "lon": -3.699, "base_alt": 5, "floors": 3, "spacing": 3, "heading": 0}]
    r = client.put(f"/api/projects/{pid}", json=doc(p, waypoints=wps, columns=cols))
    assert r.status_code == 200, r.text
    p = r.json()
    assert p["version"] == 2 and len(p["waypoints"]) == 4

    # stale version → 409
    assert client.put(f"/api/projects/{pid}", json=doc(p, version=1)).status_code == 409

    assert client.get(f"/api/projects/{pid}/summary.jpg").status_code == 400  # not optimized yet
    r = client.post(f"/api/projects/{pid}/optimize")
    assert r.status_code == 200, r.text
    p = r.json()
    assert p["route"] and p["version"] == 2  # route does not bump the version
    stops = {s["id"] for d in p["route"]["drones"] for s in d["stops"]}
    assert stops == {"w1", "w2", "w3", "w4", "c1"}

    r = client.get(f"/api/projects/{pid}/export.kml")
    assert r.status_code == 200 and r.content.startswith(b"<?xml")
    assert "attachment" in r.headers["content-disposition"]
    r = client.get(f"/api/projects/{pid}/summary.jpg")
    assert r.status_code == 200 and r.content[:2] == b"\xff\xd8"

    # renaming keeps the route, moving a waypoint drops it
    p = client.put(f"/api/projects/{pid}", json=doc(p, name="Renamed")).json()
    assert p["route"] is not None
    moved = [dict(wps[0], alt=40)] + wps[1:]
    p = client.put(f"/api/projects/{pid}", json=doc(p, waypoints=moved)).json()
    assert p["route"] is None

    listing = client.get("/api/projects").json()
    row = next(x for x in listing if x["id"] == pid)
    assert row == {**row, "name": "Renamed", "waypoint_count": 4, "column_count": 1, "has_route": False}

    assert client.delete(f"/api/projects/{pid}").status_code == 204
    assert client.get(f"/api/projects/{pid}").status_code == 404


def test_validation(client):
    p = client.post("/api/projects", json={"name": "Validation", "origin": {"lat": 1, "lon": 1}}).json()
    dup = [{"id": "x", "lat": 1, "lon": 1}, {"id": "x", "lat": 1, "lon": 1.001}]
    assert client.put(f"/api/projects/{p['id']}", json=doc(p, waypoints=dup)).status_code == 422
    bad = [{"id": "x", "lat": 1, "lon": 1, "heading": 360}]
    assert client.put(f"/api/projects/{p['id']}", json=doc(p, waypoints=bad)).status_code == 422
    r = client.post(f"/api/projects/{p['id']}/optimize")
    assert r.status_code == 422 and "nothing to optimize" in r.json()["detail"]
    client.delete(f"/api/projects/{p['id']}")
