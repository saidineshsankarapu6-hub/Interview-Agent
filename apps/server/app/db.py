"""Database engine, session factory, and declarative base.

Sync SQLAlchemy: the rest of the app already calls Groq synchronously inside a
threadpool (FastAPI runs `def` handlers off the event loop), so a sync session
keeps the model simple. Works with both Postgres (production) and SQLite (dev)
purely off the `DATABASE_URL`.
"""

from collections.abc import Iterator

from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import settings

_url = settings.database_url
# SQLite needs check_same_thread off because FastAPI's threadpool hands sessions
# to worker threads. Postgres ignores this arg.
_connect_args = {"check_same_thread": False} if _url.startswith("sqlite") else {}

engine = create_engine(_url, connect_args=_connect_args, pool_pre_ping=True, future=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)


class Base(DeclarativeBase):
    pass


def _add_missing_columns() -> None:
    """Lightweight migration: add any model columns missing from existing tables.

    `create_all` only creates whole new tables — it never adds columns to a table
    that already exists. This bridges schema changes (e.g. users.credits) on a
    live DB without a full migration tool. Idempotent; safe for SQLite + Postgres.
    """
    insp = inspect(engine)
    for table in Base.metadata.sorted_tables:
        if not insp.has_table(table.name):
            continue
        existing = {c["name"] for c in insp.get_columns(table.name)}
        for col in table.columns:
            if col.name in existing:
                continue
            coltype = col.type.compile(dialect=engine.dialect)
            ddl = f'ALTER TABLE "{table.name}" ADD COLUMN "{col.name}" {coltype}'
            default = col.default
            if default is not None and getattr(default, "is_scalar", False):
                val = default.arg
                if isinstance(val, bool):
                    lit = "1" if val else "0"
                elif isinstance(val, (int, float)):
                    lit = str(val)
                else:
                    lit = "'" + str(val).replace("'", "''") + "'"
                ddl += f" DEFAULT {lit}"
            try:
                with engine.begin() as conn:
                    conn.execute(text(ddl))
            except Exception:  # noqa: BLE001 — best-effort, never crash startup
                pass


def init_db() -> None:
    """Create new tables and add any newly-added columns. Called once on startup."""
    from . import models_db  # noqa: F401  (register models on the metadata)

    Base.metadata.create_all(bind=engine)
    _add_missing_columns()


def get_db() -> Iterator[Session]:
    """FastAPI dependency yielding a request-scoped session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
