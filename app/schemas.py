from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

Lat = Annotated[float, Field(ge=-90, le=90)]
Lon = Annotated[float, Field(ge=-180, le=180)]
Heading = Annotated[float, Field(ge=0, lt=360)]
Altitude = Annotated[float, Field(ge=-100, le=500)]  # metres above takeoff
ItemId = Annotated[str, Field(min_length=1, max_length=64)]
Name = Annotated[str, Field(max_length=80)]

MAX_WAYPOINTS = 500
MAX_COLUMNS = 50


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


class LatLon(Model):
    lat: Lat
    lon: Lon


class Waypoint(Model):
    id: ItemId
    name: Name = ""
    lat: Lat
    lon: Lon
    alt: Altitude = 30
    heading: Heading = 0


class Column(Model):
    """Vertical stack of waypoints (one per building floor), flown bottom → top."""

    id: ItemId
    name: Name = ""
    lat: Lat
    lon: Lon
    base_alt: Altitude = 5
    floors: int = Field(default=5, ge=1, le=100)
    spacing: float = Field(default=3.5, ge=0.5, le=20)
    heading: Heading = 0


class MissionSettings(Model):
    drones: int = Field(default=2, ge=1, le=10)
    battery_min: float = Field(default=20, ge=1, le=60)
    reserve_pct: float = Field(default=0.2, ge=0, le=0.8)
    speed_ms: float = Field(default=8, ge=1, le=20)
    vspeed_ms: float = Field(default=3, ge=0.5, le=10)
    hover_s: float = Field(default=5, ge=0, le=60)


class ProjectCreate(Model):
    name: Annotated[str, Field(min_length=1, max_length=120)]
    origin: LatLon


class ProjectUpdate(Model):
    name: Annotated[str, Field(min_length=1, max_length=120)]
    origin: LatLon
    takeoff: LatLon | None = None
    settings: MissionSettings = Field(default_factory=MissionSettings)
    waypoints: list[Waypoint] = Field(default_factory=list, max_length=MAX_WAYPOINTS)
    columns: list[Column] = Field(default_factory=list, max_length=MAX_COLUMNS)
    version: int

    @model_validator(mode="after")
    def unique_ids(self) -> ProjectUpdate:
        ids = [w.id for w in self.waypoints] + [c.id for c in self.columns]
        if len(ids) != len(set(ids)):
            raise ValueError("waypoint and column ids must be unique")
        return self


# ---- optimizer result -----------------------------------------------------------------------


class RouteStop(Model):
    kind: Literal["waypoint", "column"]
    id: str


class RoutePoint(Model):
    lat: float
    lon: float
    alt: float
    kind: Literal["takeoff", "waypoint", "column_floor", "land"]
    ref: str | None = None  # waypoint / column id
    heading: float | None = None


class DroneRoute(Model):
    index: int  # 1-based
    stops: list[RouteStop]
    points: list[RoutePoint]
    distance_m: float
    duration_s: float


class RouteResult(Model):
    solved_at: datetime
    settings: MissionSettings
    drones: list[DroneRoute]
    max_duration_s: float
    total_distance_m: float


# ---- responses ------------------------------------------------------------------------------


class Project(Model):
    id: UUID
    name: str
    origin: LatLon
    takeoff: LatLon | None
    settings: MissionSettings
    waypoints: list[Waypoint]
    columns: list[Column]
    route: RouteResult | None
    version: int
    created_at: datetime
    updated_at: datetime


class ProjectSummary(Model):
    id: UUID
    name: str
    waypoint_count: int
    column_count: int
    has_route: bool
    updated_at: datetime
