"""Mission summary image: top view of the drone routes + a table of flights."""

from __future__ import annotations

import io

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

from .geo import Frame  # noqa: E402
from .schemas import Project  # noqa: E402

COLORS = ["#ff6b2f", "#ffb400", "#5ac83c", "#17a0d4", "#d64fb3",
          "#e04040", "#c0c020", "#ff9090", "#a0a0a0", "#60ff60"]


def build_summary_jpg(project: Project) -> bytes:
    if project.route is None:
        raise ValueError("optimize the mission first")
    route = project.route
    frame = Frame(project.origin.lat, project.origin.lon)

    fig = plt.figure(figsize=(10, 12), dpi=110)
    grid = fig.add_gridspec(2, 1, height_ratios=[3, 0.75], hspace=0.12)
    ax = fig.add_subplot(grid[0])
    for d in route.drones:
        color = COLORS[(d.index - 1) % len(COLORS)]
        xy = [frame.to_xy(p.lat, p.lon) for p in d.points]
        ax.plot([x for x, _ in xy], [y for _, y in xy], "-", color=color, lw=2,
                label=f"Drone {d.index}")
        stops = [frame.to_xy(p.lat, p.lon) for p in d.points if p.kind in ("waypoint", "column_floor")]
        ax.scatter([x for x, _ in stops], [y for _, y in stops], s=22, color=color, zorder=3,
                   edgecolors="white", linewidths=0.6)
    home = project.takeoff or project.origin
    hx, hy = frame.to_xy(home.lat, home.lon)
    ax.scatter([hx], [hy], marker="^", s=140, color="black", zorder=4, label="Takeoff")
    ax.set_aspect("equal", adjustable="datalim")
    ax.set_xlabel("East (m)")
    ax.set_ylabel("North (m)")
    ax.grid(alpha=0.3)
    ax.legend(loc="best", fontsize=9)
    ax.set_title(
        f"{project.name}\n{len(route.drones)} drone(s) · longest flight {route.max_duration_s / 60:.1f} min · "
        f"total {route.total_distance_m:.0f} m",
        fontsize=13,
    )

    tab = fig.add_subplot(grid[1])
    tab.axis("off")
    rows = [
        [f"Drone {d.index}", str(len(d.stops)),
         str(sum(1 for p in d.points if p.kind in ("waypoint", "column_floor"))),
         f"{d.distance_m:.0f}", f"{d.duration_s / 60:.1f}"]
        for d in route.drones
    ]
    s = route.settings
    table = tab.table(
        cellText=rows,
        colLabels=["Flight", "Stops", "Photo points", "Distance (m)", "Duration (min)"],
        loc="upper center",
        cellLoc="center",
    )
    table.scale(1, 1.6)
    tab.text(
        0.5, 0.0,
        f"Battery {s.battery_min:g} min ({s.reserve_pct:.0%} reserve) · speed {s.speed_ms:g} m/s · "
        f"vertical {s.vspeed_ms:g} m/s · hover {s.hover_s:g} s · "
        f"solved {route.solved_at:%Y-%m-%d %H:%M} UTC",
        ha="center", va="bottom", fontsize=9, color="#555", transform=tab.transAxes,
    )

    buf = io.BytesIO()
    fig.savefig(buf, format="jpg", bbox_inches="tight", pil_kwargs={"quality": 90})
    plt.close(fig)
    return buf.getvalue()
