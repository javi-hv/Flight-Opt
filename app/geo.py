"""Local flat-earth frame around the project origin.

Good to centimetres over a few kilometres, which is all a drone mission covers.
x = east (m), y = north (m), z = up (m above takeoff).
"""

from __future__ import annotations

import math
from dataclasses import dataclass

M_PER_DEG_LAT = 111_320.0


@dataclass(frozen=True)
class Frame:
    lat0: float
    lon0: float

    @property
    def m_per_deg_lon(self) -> float:
        return M_PER_DEG_LAT * math.cos(math.radians(self.lat0))

    def to_xy(self, lat: float, lon: float) -> tuple[float, float]:
        return ((lon - self.lon0) * self.m_per_deg_lon, (lat - self.lat0) * M_PER_DEG_LAT)

    def to_latlon(self, x: float, y: float) -> tuple[float, float]:
        return (self.lat0 + y / M_PER_DEG_LAT, self.lon0 + x / self.m_per_deg_lon)


Point3 = tuple[float, float, float]


def distance3(a: Point3, b: Point3) -> float:
    return math.dist(a, b)


def travel_time_s(a: Point3, b: Point3, speed_ms: float, vspeed_ms: float) -> float:
    """Horizontal and vertical motion happen together; the slower axis sets the time."""
    horizontal = math.hypot(b[0] - a[0], b[1] - a[1])
    vertical = abs(b[2] - a[2])
    return max(horizontal / speed_ms, vertical / vspeed_ms)


def column_altitudes(base_alt: float, floors: int, spacing: float) -> list[float]:
    """Floor altitudes bottom → top."""
    return [round(base_alt + k * spacing, 3) for k in range(floors)]
