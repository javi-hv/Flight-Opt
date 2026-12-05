from collections.abc import AsyncIterator

from psycopg import AsyncConnection
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from .config import get_settings

_pool: AsyncConnectionPool | None = None


async def open_pool() -> None:
    global _pool
    _pool = AsyncConnectionPool(
        get_settings().database_url,
        min_size=1,
        max_size=5,
        open=False,
        # prepare_threshold=None: no server-side prepared statements, so the same code works
        # behind Supabase's poolers (transaction mode can't keep them between queries).
        kwargs={"row_factory": dict_row, "prepare_threshold": None},
    )
    await _pool.open(wait=False)


async def close_pool() -> None:
    if _pool is not None:
        await _pool.close()


async def get_conn() -> AsyncIterator[AsyncConnection]:
    assert _pool is not None, "pool not opened"
    async with _pool.connection() as conn:
        yield conn
