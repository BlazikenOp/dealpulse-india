"""FastAPI application and API routes for DealPulse India."""

from __future__ import annotations

import asyncio
import json
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator, Dict, List, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.database import (
    fetch_startup_by_id,
    fetch_startups,
    get_connection,
    init_db,
    update_startup_review,
)
from backend.ingestion import run_ingestion_pipeline

load_dotenv()

@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Initialize SQLite schema and auto-populate data on cold starts."""
    init_db()
    with get_connection() as conn:
        startup_count = conn.execute("SELECT COUNT(*) AS cnt FROM startups").fetchone()["cnt"]
    if startup_count == 0:
        await asyncio.to_thread(run_ingestion_pipeline)
    yield


app = FastAPI(
    title="DealPulse India API",
    description="Institutional VC deal-sourcing intelligence API for high-momentum early-stage Indian startups.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class SignalOut(BaseModel):
    id: int
    startup_id: int
    signal_type: str
    title: str
    url: str
    metric_value: float
    detected_at: str


class StartupOut(BaseModel):
    id: int
    name: str
    description: str
    website: str
    city: str
    sector: str
    stage: str
    source: str
    github_stars: int
    github_forks: int
    hn_points: int
    news_mentions: int
    momentum_score: float
    score_breakdown_json: str
    score_breakdown: Dict[str, Any] = Field(default_factory=dict)
    pipeline_status: str
    analyst_notes: str
    created_at: str
    updated_at: str


class StartupDetailOut(StartupOut):
    signals: List[SignalOut] = Field(default_factory=list)


class StartupPatchIn(BaseModel):
    pipeline_status: Optional[str] = Field(default=None, min_length=1, max_length=64)
    analyst_notes: Optional[str] = Field(default=None, max_length=5000)


def _serialize_startup(row: Dict[str, Any]) -> Dict[str, Any]:
    """Attach parsed score_breakdown alongside score_breakdown_json."""
    item = dict(row)
    raw_json = item.get("score_breakdown_json") or "{}"
    try:
        item["score_breakdown"] = json.loads(raw_json)
    except json.JSONDecodeError:
        item["score_breakdown"] = {}
    return item


FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
if FRONTEND_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")


@app.get("/", include_in_schema=False)
def serve_dashboard() -> FileResponse:
    """Serve the DealPulse India dashboard UI."""
    index_path = FRONTEND_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=404, detail="Frontend index.html not found")
    return FileResponse(str(index_path))


@app.get("/health")
def health_check() -> Dict[str, str]:
    return {"status": "ok"}


@app.get("/api/startups", response_model=List[StartupOut])
def list_startups(
    sector: Optional[str] = Query(default=None, description="Filter by startup sector"),
    stage: Optional[str] = Query(default=None, description="Filter by funding stage"),
    pipeline_status: Optional[str] = Query(default=None, description="Filter by VC pipeline status"),
    min_score: Optional[float] = Query(default=None, ge=0.0, le=100.0, description="Minimum momentum score"),
    search: Optional[str] = Query(default=None, description="Search term across name, description, city, sector, source"),
    q: Optional[str] = Query(default=None, description="Alias for search query"),
) -> List[Dict[str, Any]]:
    """List tracked startups with optional filters, ordered by momentum_score descending."""
    search_term = search if search is not None else q
    with get_connection() as conn:
        rows = fetch_startups(
            conn,
            sector=sector,
            stage=stage,
            pipeline_status=pipeline_status,
            min_score=min_score,
            search=search_term,
        )
    return [_serialize_startup(row) for row in rows]


@app.get("/api/startups/{startup_id}", response_model=StartupDetailOut)
def get_startup(startup_id: int) -> Dict[str, Any]:
    """Get full details and historical signals for a specific startup."""
    with get_connection() as conn:
        startup = fetch_startup_by_id(conn, startup_id)
    if startup is None:
        raise HTTPException(status_code=404, detail=f"Startup {startup_id} not found")
    return _serialize_startup(startup)


@app.patch("/api/startups/{startup_id}", response_model=StartupDetailOut)
def patch_startup(startup_id: int, payload: StartupPatchIn) -> Dict[str, Any]:
    """Update pipeline_status and/or analyst_notes for a startup."""
    if payload.pipeline_status is None and payload.analyst_notes is None:
        raise HTTPException(status_code=400, detail="Provide pipeline_status or analyst_notes to update")

    with get_connection() as conn:
        updated = update_startup_review(
            conn,
            startup_id=startup_id,
            pipeline_status=payload.pipeline_status,
            analyst_notes=payload.analyst_notes,
        )
    if updated is None:
        raise HTTPException(status_code=404, detail=f"Startup {startup_id} not found")
    return _serialize_startup(updated)


@app.post("/api/refresh")
def refresh_pipeline() -> Dict[str, Any]:
    """Trigger the live ingestion and re-scoring pipeline and return summary counts."""
    return run_ingestion_pipeline()
