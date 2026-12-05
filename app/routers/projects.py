from __future__ import annotations

import re
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.concurrency import run_in_threadpool
from psycopg import AsyncConnection

from .. import repo
from ..config import get_settings
from ..db import get_conn
from ..export_kml import build_kml
from ..optimizer import OptimizerError, solve
from ..schemas import Project, ProjectCreate, ProjectSummary, ProjectUpdate
from ..summary import build_summary_jpg

router = APIRouter(prefix="/api/projects", tags=["projects"])

CONFLICT = "the project was changed elsewhere; reload it"


async def _load(conn: AsyncConnection, project_id: UUID) -> Project:
    project = await repo.get_project(conn, project_id)
    if project is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "project not found")
    return project


def _filename(project: Project, ext: str) -> str:
    slug = re.sub(r"[^A-Za-z0-9_-]+", "-", project.name).strip("-")[:60] or "mission"
    return f"{slug}.{ext}"


@router.get("", response_model=list[ProjectSummary])
async def list_projects(conn: AsyncConnection = Depends(get_conn)):
    return await repo.list_projects(conn)


@router.post("", response_model=Project, status_code=status.HTTP_201_CREATED)
async def create_project(data: ProjectCreate, conn: AsyncConnection = Depends(get_conn)):
    return await repo.create_project(conn, data)


@router.get("/{project_id}", response_model=Project)
async def get_project(project_id: UUID, conn: AsyncConnection = Depends(get_conn)):
    return await _load(conn, project_id)


@router.put("/{project_id}", response_model=Project)
async def update_project(project_id: UUID, data: ProjectUpdate, conn: AsyncConnection = Depends(get_conn)):
    try:
        project = await repo.update_project(conn, project_id, data)
    except repo.VersionConflict:
        raise HTTPException(status.HTTP_409_CONFLICT, CONFLICT) from None
    if project is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "project not found")
    return project


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_project(project_id: UUID, conn: AsyncConnection = Depends(get_conn)):
    if not await repo.delete_project(conn, project_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "project not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{project_id}/optimize", response_model=Project)
async def optimize(project_id: UUID, conn: AsyncConnection = Depends(get_conn)):
    project = await _load(conn, project_id)
    try:
        # CPU-bound: keep the event loop free while OR-Tools searches.
        route = await run_in_threadpool(
            solve, project.origin, project.takeoff, project.waypoints, project.columns,
            project.settings, get_settings().optimizer_time_limit_s,
        )
    except OptimizerError as e:
        raise HTTPException(422, str(e)) from None
    try:
        return await repo.set_route(conn, project_id, project.version, route)
    except repo.VersionConflict:
        raise HTTPException(status.HTTP_409_CONFLICT, CONFLICT) from None


@router.get("/{project_id}/export.kml")
async def export_kml(project_id: UUID, conn: AsyncConnection = Depends(get_conn)):
    project = await _load(conn, project_id)
    return Response(
        build_kml(project),
        media_type="application/vnd.google-earth.kml+xml",
        headers={"Content-Disposition": f'attachment; filename="{_filename(project, "kml")}"'},
    )


@router.get("/{project_id}/summary.jpg")
async def summary_jpg(project_id: UUID, conn: AsyncConnection = Depends(get_conn)):
    project = await _load(conn, project_id)
    if project.route is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "optimize the mission first")
    image = await run_in_threadpool(build_summary_jpg, project)
    return Response(
        image,
        media_type="image/jpeg",
        headers={"Content-Disposition": f'attachment; filename="{_filename(project, "jpg")}"'},
    )
