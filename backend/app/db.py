"""SQLite 存取：一条记录一张表，三类共用。"""

import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

DB_PATH = Path(__file__).resolve().parent.parent / "data" / "jiawohuo.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS records (
    id          TEXT PRIMARY KEY,
    category    TEXT NOT NULL CHECK (category IN ('diet', 'exercise', 'sleep')),
    occurred_at TEXT NOT NULL,
    value       REAL,
    unit        TEXT,
    source      TEXT NOT NULL DEFAULT 'manual',
    note        TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL,
    estimated   INTEGER NOT NULL DEFAULT 0,
    estimate_basis TEXT,
    kind        TEXT,
    start_at    TEXT,
    end_at      TEXT
);
CREATE INDEX IF NOT EXISTS idx_records_cat_time ON records (category, occurred_at);

CREATE TABLE IF NOT EXISTS goals (
    id                     INTEGER PRIMARY KEY CHECK (id = 1),
    target_weight_kg       REAL,
    target_sleep_hours     REAL,
    target_exercise_minutes REAL,
    updated_at             TEXT
);
"""


@contextmanager
def connect() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with connect() as conn:
        conn.executescript(SCHEMA)
        columns = {row["name"] for row in conn.execute("PRAGMA table_info(records)")}
        for column, ddl in (
            ("estimated", "INTEGER NOT NULL DEFAULT 0"),
            ("estimate_basis", "TEXT"),
            ("kind", "TEXT"),
            ("start_at", "TEXT"),
            ("end_at", "TEXT"),
        ):
            if column not in columns:
                conn.execute(f"ALTER TABLE records ADD COLUMN {column} {ddl}")
