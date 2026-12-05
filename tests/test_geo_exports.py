import xml.etree.ElementTree as ET
from datetime import UTC, datetime
from uuid import uuid4

import pytest

from app.export_kml import KML_NS, build_kml
from app.geo import Frame, column_altitudes, travel_time_s
from app.optimizer import solve
from app.schemas import Column, LatLon, MissionSettings, Project, Waypoint
from app.summary import build_summary_jpg

NS = {"k": KML_NS}


@pytest.mark.parametrize("lat0", [0.0, 40.4, -33.9, 64.1])
def test_frame_round_trip(lat0):
    f = Frame(lat0, 10.0)
    lat, lon = f.to_latlon(123.4, -567.8)
    x, y = f.to_xy(lat, lon)
    assert x == pytest.approx(123.4, abs=1e-6) and y == pytest.approx(-567.8, abs=1e-6)


def test_travel_time_takes_the_slower_axis():
    assert travel_time_s((0, 0, 0), (80, 0, 0), 8, 2) == pytest.approx(10)
    assert travel_time_s((0, 0, 0), (8, 0, 40), 8, 2) == pytest.approx(20)


def test_column_altitudes():
    assert column_altitudes(5, 3, 3.5) == [5, 8.5, 12]


def project(with_route: bool) -> Project:
    origin = LatLon(lat=40.0, lon=-3.7)
    f = Frame(origin.lat, origin.lon)
    wps = [Waypoint(id=f"w{i}", name=f"Point <{i}>", **dict(zip(("lat", "lon"), f.to_latlon(x, y))))
           for i, (x, y) in enumerate([(100, 0), (-100, 0), (0, 100), (0, -100)])]
    lat, lon = f.to_latlon(50, 50)
    cols = [Column(id="c1", name="Tower", lat=lat, lon=lon, floors=3)]
    s = MissionSettings(drones=2)
    route = solve(origin, None, wps, cols, s, time_limit_s=1) if with_route else None
    now = datetime.now(UTC)
    return Project(id=uuid4(), name="Test & mission", origin=origin, takeoff=None, settings=s,
                   waypoints=wps, columns=cols, route=route, version=1, created_at=now, updated_at=now)


def test_kml_with_route_has_one_folder_per_drone():
    p = project(with_route=True)
    root = ET.fromstring(build_kml(p))
    folders = root.findall(".//k:Folder", NS)
    assert len(folders) == len(p.route.drones)
    lines = root.findall(".//k:LineString/k:coordinates", NS)
    assert len(lines) == len(p.route.drones)
    names = [n.text for n in root.findall(".//k:Placemark/k:name", NS)]
    assert "Point <0>" in names  # escaped and parsed back intact


def test_kml_without_route_lists_points_and_column_floors():
    root = ET.fromstring(build_kml(project(with_route=False)))
    names = [n.text for n in root.findall(".//k:Placemark/k:name", NS)]
    assert {"Takeoff", "Tower F1", "Tower F3"} <= set(names)
    assert len(names) == 1 + 4 + 3


def test_summary_is_a_jpeg():
    data = build_summary_jpg(project(with_route=True))
    assert data[:3] == b"\xff\xd8\xff"


def test_summary_needs_a_route():
    with pytest.raises(ValueError):
        build_summary_jpg(project(with_route=False))
