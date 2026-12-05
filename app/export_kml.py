"""KML for Google Earth: one folder per drone (flight line + stops), or the raw plan if not optimized.

Altitudes are metres above takeoff; KML gets them as `relativeToGround`, which matches when the
ground around the site is about as high as the takeoff point (good enough for a preview).
"""

from __future__ import annotations

import xml.etree.ElementTree as ET

from .geo import column_altitudes
from .schemas import Project

KML_NS = "http://www.opengis.net/kml/2.2"
# KML colours are aabbggrr
DRONE_COLORS = ["ff2f6bff", "ff00b4ff", "ff3cc85a", "ffd4a017", "ffb34fd6",
                "ff4040e0", "ff20c0c0", "ff9090ff", "ffa0a0a0", "ff60ff60"]


def _sub(parent: ET.Element, tag: str, text: str | None = None, **attrs: str) -> ET.Element:
    el = ET.SubElement(parent, tag, attrs)
    if text is not None:
        el.text = text
    return el


def _coords(points: list[tuple[float, float, float]]) -> str:
    return " ".join(f"{lon:.8f},{lat:.8f},{alt:.2f}" for lat, lon, alt in points)


def _placemark(parent: ET.Element, name: str, lat: float, lon: float, alt: float,
               style: str, description: str = "") -> None:
    pm = _sub(parent, "Placemark")
    _sub(pm, "name", name)
    if description:
        _sub(pm, "description", description)
    _sub(pm, "styleUrl", f"#{style}")
    pt = _sub(pm, "Point")
    _sub(pt, "altitudeMode", "relativeToGround")
    _sub(pt, "coordinates", _coords([(lat, lon, alt)]))


def _line(parent: ET.Element, name: str, points: list[tuple[float, float, float]], style: str) -> None:
    pm = _sub(parent, "Placemark")
    _sub(pm, "name", name)
    _sub(pm, "styleUrl", f"#{style}")
    ls = _sub(pm, "LineString")
    _sub(ls, "extrude", "0")
    _sub(ls, "altitudeMode", "relativeToGround")
    _sub(ls, "coordinates", _coords(points))


def build_kml(project: Project) -> bytes:
    ET.register_namespace("", KML_NS)
    kml = ET.Element("kml", xmlns=KML_NS)
    doc = _sub(kml, "Document")
    _sub(doc, "name", project.name)

    for i, color in enumerate(DRONE_COLORS):
        st = _sub(doc, "Style", id=f"drone{i + 1}")
        ls = _sub(st, "LineStyle")
        _sub(ls, "color", color)
        _sub(ls, "width", "3")
        ics = _sub(st, "IconStyle")
        _sub(ics, "color", color)
        _sub(ics, "scale", "0.7")
    st = _sub(doc, "Style", id="point")
    _sub(_sub(st, "IconStyle"), "scale", "0.7")

    names = {w.id: w.name or f"WP {i + 1}" for i, w in enumerate(project.waypoints)}
    names |= {c.id: c.name or f"Column {i + 1}" for i, c in enumerate(project.columns)}

    home = project.takeoff or project.origin
    _placemark(doc, "Takeoff", home.lat, home.lon, 0, "point")

    if project.route:
        for d in project.route.drones:
            style = f"drone{(d.index - 1) % len(DRONE_COLORS) + 1}"
            folder = _sub(doc, "Folder")
            _sub(folder, "name", f"Drone {d.index} — {d.duration_s / 60:.1f} min, {d.distance_m:.0f} m")
            _line(folder, f"Drone {d.index} route", [(p.lat, p.lon, p.alt) for p in d.points], style)
            for p in d.points:
                if p.kind in ("waypoint", "column_floor") and p.ref:
                    _placemark(folder, names.get(p.ref, p.ref), p.lat, p.lon, p.alt, style,
                               f"alt {p.alt:.1f} m, heading {p.heading or 0:.0f}°")
    else:
        folder = _sub(doc, "Folder")
        _sub(folder, "name", "Plan (not optimized)")
        for w in project.waypoints:
            _placemark(folder, names[w.id], w.lat, w.lon, w.alt, "point",
                       f"alt {w.alt:.1f} m, heading {w.heading:.0f}°")
        for c in project.columns:
            for k, alt in enumerate(column_altitudes(c.base_alt, c.floors, c.spacing)):
                _placemark(folder, f"{names[c.id]} F{k + 1}", c.lat, c.lon, alt, "point",
                           f"alt {alt:.1f} m, heading {c.heading:.0f}°")

    ET.indent(kml)
    return ET.tostring(kml, encoding="utf-8", xml_declaration=True)
