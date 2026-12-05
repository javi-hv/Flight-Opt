"""Multi-drone route optimizer (capacitated VRP, min-max) on OR-Tools.

Model
-----
* Node 0 is the takeoff point (depot). Every drone starts and lands there.
* Every waypoint is one node. Every column is one *atomic* node: the drone enters at the bottom
  floor, climbs through all floors and leaves from the top floor. Leaving a column therefore
  starts from a different point than entering it, so the time matrix is asymmetric.
* Cost of arc i→j = service time at i + travel time from the exit of i to the entry of j.
  Travel time = max(horizontal / speed, vertical / vertical speed).
* A "time" dimension caps every drone's flight at one battery (minus the reserve), and the
  global span cost pushes the solver to minimise the *longest* flight, so the work is balanced
  across drones instead of piling onto one.

Times are handled in deciseconds because OR-Tools works with integers.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime

from ortools.constraint_solver import pywrapcp, routing_enums_pb2

from .geo import Frame, Point3, column_altitudes, distance3, travel_time_s
from .schemas import (
    Column,
    DroneRoute,
    LatLon,
    MissionSettings,
    RoutePoint,
    RouteResult,
    RouteStop,
    Waypoint,
)

SCALE = 10  # deciseconds
SPAN_COST = 100


class OptimizerError(ValueError):
    """The mission cannot be solved with the given drones / battery."""


@dataclass
class Task:
    kind: str  # "depot" | "waypoint" | "column"
    id: str | None
    entry: Point3
    exit: Point3
    service_s: float
    path: list[tuple[Point3, str, float | None]] = field(default_factory=list)  # (xyz, kind, heading)


def _tasks(
    frame: Frame,
    depot_xy: tuple[float, float],
    waypoints: list[Waypoint],
    columns: list[Column],
    s: MissionSettings,
) -> list[Task]:
    depot = (depot_xy[0], depot_xy[1], 0.0)
    tasks = [Task("depot", None, depot, depot, 0.0)]
    for w in waypoints:
        x, y = frame.to_xy(w.lat, w.lon)
        p = (x, y, w.alt)
        tasks.append(Task("waypoint", w.id, p, p, s.hover_s, [(p, "waypoint", w.heading)]))
    for c in columns:
        x, y = frame.to_xy(c.lat, c.lon)
        alts = column_altitudes(c.base_alt, c.floors, c.spacing)
        floors = [(x, y, a) for a in alts]
        climb_s = (alts[-1] - alts[0]) / s.vspeed_ms
        service = climb_s + s.hover_s * len(alts)
        tasks.append(
            Task("column", c.id, floors[0], floors[-1], service,
                 [(p, "column_floor", c.heading) for p in floors])
        )
    return tasks


def _time_matrix(tasks: list[Task], s: MissionSettings) -> list[list[int]]:
    n = len(tasks)
    m = [[0] * n for _ in range(n)]
    for i, a in enumerate(tasks):
        for j, b in enumerate(tasks):
            if i == j:
                continue
            t = a.service_s + travel_time_s(a.exit, b.entry, s.speed_ms, s.vspeed_ms)
            m[i][j] = round(t * SCALE)
    return m


def solve(
    origin: LatLon,
    takeoff: LatLon | None,
    waypoints: list[Waypoint],
    columns: list[Column],
    settings: MissionSettings,
    time_limit_s: int = 5,
) -> RouteResult:
    if not waypoints and not columns:
        raise OptimizerError("nothing to optimize: add waypoints or columns first")

    frame = Frame(origin.lat, origin.lon)
    home = takeoff or origin
    tasks = _tasks(frame, frame.to_xy(home.lat, home.lon), waypoints, columns, settings)
    matrix = _time_matrix(tasks, settings)
    capacity = round(settings.battery_min * 60 * (1 - settings.reserve_pct) * SCALE)

    # A task that cannot be reached and returned from on one battery makes the problem infeasible
    # whatever the number of drones: name it instead of a generic failure.
    for i, t in enumerate(tasks[1:], start=1):
        if matrix[0][i] + matrix[i][0] > capacity:
            raise OptimizerError(
                f"{t.kind} {t.id} alone needs {(matrix[0][i] + matrix[i][0]) / SCALE / 60:.1f} min "
                f"(battery budget {capacity / SCALE / 60:.1f} min)"
            )

    n_vehicles = settings.drones
    manager = pywrapcp.RoutingIndexManager(len(tasks), n_vehicles, 0)
    routing = pywrapcp.RoutingModel(manager)

    def transit(from_index: int, to_index: int) -> int:
        return matrix[manager.IndexToNode(from_index)][manager.IndexToNode(to_index)]

    cb = routing.RegisterTransitCallback(transit)
    routing.SetArcCostEvaluatorOfAllVehicles(cb)
    routing.AddDimension(cb, 0, capacity, True, "time")
    time_dim = routing.GetDimensionOrDie("time")
    time_dim.SetGlobalSpanCostCoefficient(SPAN_COST)

    params = pywrapcp.DefaultRoutingSearchParameters()
    params.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PATH_CHEAPEST_ARC
    params.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    params.time_limit.seconds = time_limit_s

    solution = routing.SolveWithParameters(params)
    if solution is None:
        raise OptimizerError(
            f"no feasible plan with {n_vehicles} drone(s) × {settings.battery_min:g} min battery "
            f"({settings.reserve_pct:.0%} reserve): add drones or battery time"
        )

    drones: list[DroneRoute] = []
    for v in range(n_vehicles):
        index = routing.Start(v)
        order: list[int] = []
        while not routing.IsEnd(index):
            node = manager.IndexToNode(index)
            if node != 0:
                order.append(node)
            index = solution.Value(routing.NextVar(index))
        if not order:
            continue  # this drone is not needed
        duration_s = solution.Value(time_dim.CumulVar(index)) / SCALE
        drones.append(_drone_route(len(drones) + 1, order, tasks, frame, duration_s))

    return RouteResult(
        solved_at=datetime.now(UTC),
        settings=settings,
        drones=drones,
        max_duration_s=max(d.duration_s for d in drones),
        total_distance_m=round(sum(d.distance_m for d in drones), 1),
    )


def _drone_route(
    number: int, order: list[int], tasks: list[Task], frame: Frame, duration_s: float
) -> DroneRoute:
    depot = tasks[0].entry
    path: list[tuple[Point3, str, str | None, float | None]] = [(depot, "takeoff", None, None)]
    for node in order:
        t = tasks[node]
        path += [(p, kind, t.id, hdg) for p, kind, hdg in t.path]
    path.append((depot, "land", None, None))

    distance = sum(distance3(a[0], b[0]) for a, b in zip(path, path[1:], strict=False))
    points = []
    for (x, y, z), kind, ref, hdg in path:
        lat, lon = frame.to_latlon(x, y)
        points.append(RoutePoint(lat=round(lat, 8), lon=round(lon, 8), alt=round(z, 2),
                                 kind=kind, ref=ref, heading=hdg))
    return DroneRoute(
        index=number,
        stops=[RouteStop(kind=tasks[n].kind, id=tasks[n].id) for n in order],
        points=points,
        distance_m=round(distance, 1),
        duration_s=duration_s,
    )
