import pytest

from app.geo import Frame
from app.optimizer import OptimizerError, solve
from app.schemas import Column, LatLon, MissionSettings, Waypoint

ORIGIN = LatLon(lat=40.0, lon=-3.7)
FRAME = Frame(ORIGIN.lat, ORIGIN.lon)


def wp(i: int, x: float, y: float, alt: float = 30) -> Waypoint:
    lat, lon = FRAME.to_latlon(x, y)
    return Waypoint(id=f"w{i}", lat=lat, lon=lon, alt=alt)


def symmetric_layout() -> list[Waypoint]:
    # two clusters of 4 points, 300 m east and 300 m west of takeoff
    east = [wp(i, 300 + dx, dy) for i, (dx, dy) in enumerate([(0, 0), (20, 0), (0, 20), (20, 20)])]
    west = [wp(10 + i, -300 - dx, dy) for i, (dx, dy) in enumerate([(0, 0), (20, 0), (0, 20), (20, 20)])]
    return east + west


def test_two_drones_split_symmetric_layout_evenly():
    s = MissionSettings(drones=2, battery_min=20)
    r = solve(ORIGIN, None, symmetric_layout(), [], s, time_limit_s=1)
    assert len(r.drones) == 2
    groups = sorted(sorted(st.id for st in d.stops) for d in r.drones)
    assert groups == [sorted(f"w{i}" for i in range(4)), sorted(f"w{10 + i}" for i in range(4))]
    a, b = (d.duration_s for d in r.drones)
    assert abs(a - b) <= 1.0
    assert r.max_duration_s == max(a, b)


def test_one_drone_visits_everything_and_returns_home():
    s = MissionSettings(drones=1, battery_min=30)
    pts = symmetric_layout()
    r = solve(ORIGIN, None, pts, [], s, time_limit_s=1)
    (d,) = r.drones
    assert {st.id for st in d.stops} == {p.id for p in pts}
    assert d.points[0].kind == "takeoff" and d.points[-1].kind == "land"
    assert d.points[0].lat == pytest.approx(ORIGIN.lat) and d.points[-1].lon == pytest.approx(ORIGIN.lon)


def test_unneeded_drones_are_dropped():
    s = MissionSettings(drones=5, battery_min=20)
    r = solve(ORIGIN, None, [wp(1, 50, 0)], [], s, time_limit_s=1)
    assert len(r.drones) == 1
    assert r.drones[0].index == 1


def test_battery_too_small_for_one_task_is_named():
    s = MissionSettings(drones=3, battery_min=1, reserve_pct=0)
    with pytest.raises(OptimizerError, match="w1 alone"):
        solve(ORIGIN, None, [wp(1, 2000, 0)], [], s, time_limit_s=1)


def test_not_enough_drones_is_infeasible():
    # each cluster needs ~2 × 300 m / 8 m/s ≈ 1.3 min + hovers; 1 drone with a 2 min budget can't do both
    s = MissionSettings(drones=1, battery_min=2, reserve_pct=0)
    with pytest.raises(OptimizerError, match="no feasible plan"):
        solve(ORIGIN, None, symmetric_layout(), [], s, time_limit_s=1)


def test_column_is_flown_bottom_to_top_as_one_block():
    lat, lon = FRAME.to_latlon(100, 0)
    col = Column(id="c1", lat=lat, lon=lon, base_alt=5, floors=4, spacing=3, heading=90)
    s = MissionSettings(drones=1)
    r = solve(ORIGIN, None, [wp(1, -100, 0)], [col], s, time_limit_s=1)
    floors = [p for p in r.drones[0].points if p.kind == "column_floor"]
    assert [p.alt for p in floors] == [5, 8, 11, 14]
    assert all(p.ref == "c1" and p.heading == 90 for p in floors)
    kinds = [p.kind for p in r.drones[0].points]
    first, last = kinds.index("column_floor"), len(kinds) - 1 - kinds[::-1].index("column_floor")
    assert kinds[first:last + 1] == ["column_floor"] * 4  # contiguous


def test_takeoff_other_than_origin_is_the_depot():
    takeoff = LatLon(lat=40.001, lon=-3.7)
    r = solve(ORIGIN, takeoff, [wp(1, 10, 10)], [], MissionSettings(drones=1), time_limit_s=1)
    assert r.drones[0].points[0].lat == pytest.approx(takeoff.lat)


def test_empty_mission_is_rejected():
    with pytest.raises(OptimizerError, match="nothing to optimize"):
        solve(ORIGIN, None, [], [], MissionSettings(), time_limit_s=1)
