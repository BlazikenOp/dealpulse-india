"""SQLite database initialization and CRUD helpers for DealPulse India."""

from __future__ import annotations

import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Generator, List, Optional, Tuple

DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "dealpulse.db"


def get_db_path() -> Path:
    """Return the configured SQLite database path."""
    env_path = os.getenv("DEALPULSE_DB_PATH")
    return Path(env_path) if env_path else DEFAULT_DB_PATH


def utc_now_iso() -> str:
    """Return current UTC timestamp in ISO-8601 format."""
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


@contextmanager
def get_connection(db_path: Optional[Path] = None) -> Generator[sqlite3.Connection, None, None]:
    """Yield a SQLite connection with Row factory and foreign keys enabled."""
    target_path = db_path or get_db_path()
    conn = sqlite3.connect(str(target_path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: Optional[Path] = None) -> None:
    """Create the startups and signals tables and indexes if they do not exist."""
    with get_connection(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS startups (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                description TEXT DEFAULT '',
                website TEXT DEFAULT '',
                city TEXT DEFAULT 'Unknown',
                sector TEXT DEFAULT 'Other',
                stage TEXT DEFAULT 'Seed',
                source TEXT DEFAULT '',
                github_stars INTEGER DEFAULT 0,
                github_forks INTEGER DEFAULT 0,
                hn_points INTEGER DEFAULT 0,
                news_mentions INTEGER DEFAULT 0,
                momentum_score REAL DEFAULT 0.0,
                score_breakdown_json TEXT DEFAULT '{}',
                pipeline_status TEXT NOT NULL DEFAULT 'New Signal',
                analyst_notes TEXT DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE UNIQUE INDEX IF NOT EXISTS idx_startups_name_lower
                ON startups (LOWER(TRIM(name)));

            CREATE INDEX IF NOT EXISTS idx_startups_momentum
                ON startups (momentum_score DESC);

            CREATE INDEX IF NOT EXISTS idx_startups_filters
                ON startups (sector, stage, pipeline_status);

            CREATE TABLE IF NOT EXISTS signals (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                startup_id INTEGER NOT NULL,
                signal_type TEXT NOT NULL,
                title TEXT NOT NULL,
                url TEXT DEFAULT '',
                metric_value REAL DEFAULT 0,
                detected_at TEXT NOT NULL,
                FOREIGN KEY (startup_id) REFERENCES startups(id) ON DELETE CASCADE
            );

            CREATE UNIQUE INDEX IF NOT EXISTS idx_signals_dedup
                ON signals (startup_id, signal_type, title, url);

            CREATE INDEX IF NOT EXISTS idx_signals_startup_id
                ON signals (startup_id, detected_at DESC);
            """
        )


def _merge_sources(existing_source: str, new_source: str) -> str:
    """Merge comma-separated source labels while preserving order and uniqueness."""
    parts = [s.strip() for s in (existing_source or "").split(",") if s.strip()]
    for item in (new_source or "").split(","):
        cleaned = item.strip()
        if cleaned and cleaned not in parts:
            parts.append(cleaned)
    return ", ".join(parts)


def upsert_startup(conn: sqlite3.Connection, data: Dict[str, Any]) -> Tuple[int, bool]:
    """Insert or update a startup by case-insensitive name.

    Preserves analyst-curated fields (pipeline_status, analyst_notes) on update.
    Returns (startup_id, created).
    """
    name = (data.get("name") or "").strip()
    if not name:
        raise ValueError("Startup name must not be empty")

    now = utc_now_iso()
    row = conn.execute(
        "SELECT * FROM startups WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))",
        (name,),
    ).fetchone()

    if row is None:
        cursor = conn.execute(
            """
            INSERT INTO startups (
                name, description, website, city, sector, stage, source,
                github_stars, github_forks, hn_points, news_mentions,
                momentum_score, score_breakdown_json, pipeline_status,
                analyst_notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                name,
                data.get("description") or "",
                data.get("website") or "",
                data.get("city") or "Unknown",
                data.get("sector") or "Other",
                data.get("stage") or "Seed",
                data.get("source") or "",
                int(data.get("github_stars") or 0),
                int(data.get("github_forks") or 0),
                int(data.get("hn_points") or 0),
                int(data.get("news_mentions") or 0),
                float(data.get("momentum_score") or 0.0),
                data.get("score_breakdown_json") or "{}",
                data.get("pipeline_status") or "New Signal",
                data.get("analyst_notes") or "",
                now,
                now,
            ),
        )
        return int(cursor.lastrowid), True

    # Merge incoming metrics without regressing existing known values
    description = data.get("description") or row["description"]
    if len(description or "") < len(row["description"] or ""):
        description = row["description"]

    website = data.get("website") or row["website"]
    city = data.get("city") if data.get("city") not in (None, "", "Unknown") else row["city"]
    sector = data.get("sector") if data.get("sector") not in (None, "", "Other") else row["sector"]
    stage = data.get("stage") if data.get("stage") not in (None, "", "Unknown") else row["stage"]
    source = _merge_sources(row["source"], data.get("source") or "")

    github_stars = max(int(row["github_stars"] or 0), int(data.get("github_stars") or 0))
    github_forks = max(int(row["github_forks"] or 0), int(data.get("github_forks") or 0))
    hn_points = max(int(row["hn_points"] or 0), int(data.get("hn_points") or 0))
    news_mentions = max(int(row["news_mentions"] or 0), int(data.get("news_mentions") or 0))

    conn.execute(
        """
        UPDATE startups
        SET description = ?,
            website = ?,
            city = ?,
            sector = ?,
            stage = ?,
            source = ?,
            github_stars = ?,
            github_forks = ?,
            hn_points = ?,
            news_mentions = ?,
            updated_at = ?
        WHERE id = ?
        """,
        (
            description,
            website,
            city,
            sector,
            stage,
            source,
            github_stars,
            github_forks,
            hn_points,
            news_mentions,
            now,
            row["id"],
        ),
    )
    return int(row["id"]), False


def add_signal(
    conn: sqlite3.Connection,
    startup_id: int,
    signal_type: str,
    title: str,
    url: str = "",
    metric_value: float = 0.0,
    detected_at: Optional[str] = None,
) -> bool:
    """Insert a deduplicated signal row for a startup. Returns True if newly inserted."""
    timestamp = detected_at or utc_now_iso()
    cursor = conn.execute(
        """
        INSERT OR IGNORE INTO signals (
            startup_id, signal_type, title, url, metric_value, detected_at
        ) VALUES (?, ?, ?, ?, ?, ?)
        """,
        (startup_id, signal_type, title.strip(), (url or "").strip(), float(metric_value or 0.0), timestamp),
    )
    return cursor.rowcount > 0


def update_startup_score(
    conn: sqlite3.Connection,
    startup_id: int,
    momentum_score: float,
    score_breakdown_json: str,
) -> None:
    """Persist computed momentum score and JSON breakdown for a startup."""
    conn.execute(
        """
        UPDATE startups
        SET momentum_score = ?,
            score_breakdown_json = ?,
            updated_at = ?
        WHERE id = ?
        """,
        (float(momentum_score), score_breakdown_json, utc_now_iso(), startup_id),
    )


def fetch_startups(
    conn: sqlite3.Connection,
    sector: Optional[str] = None,
    stage: Optional[str] = None,
    pipeline_status: Optional[str] = None,
    min_score: Optional[float] = None,
    search: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Query startups with optional filters, ordered by momentum_score descending."""
    clauses: List[str] = []
    params: List[Any] = []

    if sector:
        clauses.append("LOWER(sector) = LOWER(?)")
        params.append(sector.strip())
    if stage:
        clauses.append("LOWER(stage) = LOWER(?)")
        params.append(stage.strip())
    if pipeline_status:
        clauses.append("LOWER(pipeline_status) = LOWER(?)")
        params.append(pipeline_status.strip())
    if min_score is not None:
        clauses.append("momentum_score >= ?")
        params.append(float(min_score))
    if search:
        pattern = f"%{search.strip()}%"
        clauses.append(
            "(name LIKE ? OR description LIKE ? OR city LIKE ? OR sector LIKE ? OR source LIKE ?)"
        )
        params.extend([pattern, pattern, pattern, pattern, pattern])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    query = f"""
        SELECT * FROM startups
        {where_sql}
        ORDER BY momentum_score DESC, updated_at DESC, id ASC
    """
    rows = conn.execute(query, params).fetchall()
    return [dict(row) for row in rows]


def fetch_startup_by_id(conn: sqlite3.Connection, startup_id: int) -> Optional[Dict[str, Any]]:
    """Fetch a single startup along with all of its historical signals."""
    row = conn.execute("SELECT * FROM startups WHERE id = ?", (startup_id,)).fetchone()
    if row is None:
        return None

    signal_rows = conn.execute(
        "SELECT * FROM signals WHERE startup_id = ? ORDER BY detected_at DESC, id DESC",
        (startup_id,),
    ).fetchall()

    startup = dict(row)
    startup["signals"] = [dict(sig) for sig in signal_rows]
    return startup


def update_startup_review(
    conn: sqlite3.Connection,
    startup_id: int,
    pipeline_status: Optional[str] = None,
    analyst_notes: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Update pipeline_status and/or analyst_notes for a startup."""
    row = conn.execute("SELECT * FROM startups WHERE id = ?", (startup_id,)).fetchone()
    if row is None:
        return None

    new_status = pipeline_status if pipeline_status is not None else row["pipeline_status"]
    new_notes = analyst_notes if analyst_notes is not None else row["analyst_notes"]

    conn.execute(
        """
        UPDATE startups
        SET pipeline_status = ?,
            analyst_notes = ?,
            updated_at = ?
        WHERE id = ?
        """,
        (new_status, new_notes, utc_now_iso(), startup_id),
    )
    return fetch_startup_by_id(conn, startup_id)
