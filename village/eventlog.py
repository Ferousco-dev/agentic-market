"""The append-only log of every message, action and rejected attempt (VIL-4)."""

import json
import sqlite3
from dataclasses import dataclass
from datetime import datetime, timezone


@dataclass(frozen=True)
class Event:
    id: int
    day: int
    at: str
    actor: str
    kind: str
    accepted: bool
    body: dict


def append(
    conn: sqlite3.Connection,
    *,
    day: int,
    actor: str,
    kind: str,
    body: dict,
    accepted: bool = True,
) -> int:
    with conn:
        cursor = conn.execute(
            "INSERT INTO events (day, at, actor, kind, accepted, body) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (
                day,
                datetime.now(timezone.utc).isoformat(),
                actor,
                kind,
                int(accepted),
                json.dumps(body, sort_keys=True),
            ),
        )
    return cursor.lastrowid


def read(conn: sqlite3.Connection, after_id: int = 0, limit: int = 500) -> list[Event]:
    rows = conn.execute(
        "SELECT id, day, at, actor, kind, accepted, body FROM events "
        "WHERE id > ? ORDER BY id LIMIT ?",
        (after_id, limit),
    )
    return [
        Event(r[0], r[1], r[2], r[3], r[4], bool(r[5]), json.loads(r[6])) for r in rows
    ]
