"""Plain SQL on the `projects` table. Every read or write of a project is a single query."""

from __future__ import annotations

from uuid import UUID

from psycopg import AsyncConnection
from psycopg.types.json import Jsonb

from .schemas import Project, ProjectCreate, ProjectSummary, ProjectUpdate, RouteResult

COLUMNS = ("id, name, origin, takeoff, settings, waypoints, columns, route, version, "
           "created_at, updated_at")


class VersionConflict(Exception):
    pass


def _project(row: dict) -> Project:
    return Project.model_validate(row)


async def list_projects(conn: AsyncConnection) -> list[ProjectSummary]:
    cur = await conn.execute(
        """
        select id, name,
               jsonb_array_length(waypoints) as waypoint_count,
               jsonb_array_length(columns)   as column_count,
               route is not null             as has_route,
               updated_at
        from projects
        order by updated_at desc
        limit 200
        """
    )
    return [ProjectSummary.model_validate(r) for r in await cur.fetchall()]


async def create_project(conn: AsyncConnection, data: ProjectCreate) -> Project:
    cur = await conn.execute(
        f"insert into projects (name, origin, settings) values (%s, %s, %s) returning {COLUMNS}",
        (data.name, Jsonb(data.origin.model_dump()), Jsonb({})),
    )
    return _project(await cur.fetchone())


async def get_project(conn: AsyncConnection, project_id: UUID) -> Project | None:
    cur = await conn.execute(f"select {COLUMNS} from projects where id = %s", (project_id,))
    row = await cur.fetchone()
    return _project(row) if row else None


async def update_project(conn: AsyncConnection, project_id: UUID, data: ProjectUpdate) -> Project | None:
    """Save the whole document. Returns None if the project does not exist; raises
    VersionConflict if someone saved in between. The stored route is dropped when any input of
    the optimizer changes, so a stale route is never served."""
    takeoff = Jsonb(data.takeoff.model_dump()) if data.takeoff else None
    settings = Jsonb(data.settings.model_dump())
    waypoints = Jsonb([w.model_dump() for w in data.waypoints])
    columns = Jsonb([c.model_dump() for c in data.columns])
    cur = await conn.execute(
        f"""
        update projects set
          name = %(name)s,
          origin = %(origin)s,
          route = case
            when takeoff is distinct from %(takeoff)s::jsonb
              or settings is distinct from %(settings)s::jsonb
              or waypoints is distinct from %(waypoints)s::jsonb
              or columns is distinct from %(columns)s::jsonb
            then null else route end,
          takeoff = %(takeoff)s,
          settings = %(settings)s,
          waypoints = %(waypoints)s,
          columns = %(columns)s,
          version = version + 1
        where id = %(id)s and version = %(version)s
        returning {COLUMNS}
        """,
        {
            "id": project_id,
            "version": data.version,
            "name": data.name,
            "origin": Jsonb(data.origin.model_dump()),
            "takeoff": takeoff,
            "settings": settings,
            "waypoints": waypoints,
            "columns": columns,
        },
    )
    row = await cur.fetchone()
    if row:
        return _project(row)
    if await get_project(conn, project_id) is None:
        return None
    raise VersionConflict


async def set_route(conn: AsyncConnection, project_id: UUID, version: int, route: RouteResult) -> Project:
    """Store an optimizer result computed from `version`. The route is derived data, so the version
    is not bumped; if the project changed while the solver ran, the result is thrown away."""
    cur = await conn.execute(
        f"update projects set route = %s where id = %s and version = %s returning {COLUMNS}",
        (Jsonb(route.model_dump(mode="json")), project_id, version),
    )
    row = await cur.fetchone()
    if row is None:
        raise VersionConflict
    return _project(row)


async def delete_project(conn: AsyncConnection, project_id: UUID) -> bool:
    cur = await conn.execute("delete from projects where id = %s", (project_id,))
    return cur.rowcount > 0
