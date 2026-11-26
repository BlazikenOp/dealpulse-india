"""Momentum scoring engine for DealPulse India.

Computes a 0-100 momentum score and structured JSON breakdown across 4 weighted pillars:
- Developer Velocity (35%)
- Community & Media Buzz (25%)
- Stage & Timing Fit (25%)
- Sector Tailwinds (15% - favoring AI, B2B SaaS, Fintech Infra, DeepTech)
"""

from __future__ import annotations

import json
import math
import sqlite3
from typing import Any, Dict, Tuple

from backend.database import update_startup_score

PILLAR_WEIGHTS = {
    "developer_velocity": 0.35,
    "community_media_buzz": 0.25,
    "stage_timing_fit": 0.25,
    "sector_tailwinds": 0.15,
}

STAGE_SCORES = {
    "pre-seed": 94.0,
    "seed": 96.0,
    "pre-series a": 90.0,
    "angel": 88.0,
    "bootstrapped": 84.0,
    "open source": 82.0,
    "early traction": 85.0,
    "series a": 72.0,
    "series b": 45.0,
    "growth": 35.0,
    "unknown": 64.0,
    "undisclosed": 68.0,
}

SECTOR_SCORES = {
    "ai": 96.0,
    "ai / ml": 96.0,
    "agentic ai": 98.0,
    "fintech infra": 94.0,
    "b2b saas": 92.0,
    "saas": 89.0,
    "deeptech": 90.0,
    "devtools": 88.0,
    "fintech": 82.0,
    "climatetech": 78.0,
    "healthtech": 76.0,
    "logisticstech": 75.0,
    "edtech": 62.0,
    "consumer": 60.0,
    "d2c": 58.0,
    "e-commerce": 58.0,
    "other": 62.0,
}


def _clamp(value: float, low: float = 0.0, high: float = 100.0) -> float:
    return max(low, min(high, value))


def _score_developer_velocity(github_stars: int, github_forks: int, has_github_signal: bool) -> Tuple[float, Dict[str, Any]]:
    stars = max(0, int(github_stars or 0))
    forks = max(0, int(github_forks or 0))

    if stars == 0 and forks == 0:
        base = 12.0 if has_github_signal else 8.0
        return base, {
            "github_stars": 0,
            "github_forks": 0,
            "fork_to_star_ratio": 0.0,
            "rationale": "No public GitHub traction detected yet",
        }

    # Log scaling smoothly differentiates 20..5000+ star startups without saturating early
    star_component = _clamp((math.log1p(stars) / math.log1p(3500)) * 92.0)
    fork_component = _clamp((math.log1p(forks) / math.log1p(600)) * 100.0)
    ratio = forks / max(1, stars)
    engagement_bonus = min(8.0, ratio * 35.0) if stars >= 10 else 0.0

    score = _clamp(0.65 * star_component + 0.35 * fork_component + engagement_bonus)
    return round(score, 2), {
        "github_stars": stars,
        "github_forks": forks,
        "fork_to_star_ratio": round(ratio, 3),
        "rationale": f"{stars} stars & {forks} forks driving OSS developer adoption",
    }


def _score_community_media_buzz(hn_points: int, news_mentions: int, signal_count: int) -> Tuple[float, Dict[str, Any]]:
    points = max(0, int(hn_points or 0))
    mentions = max(0, int(news_mentions or 0))
    signals = max(0, int(signal_count or 0))

    hn_component = _clamp((math.log1p(points) / math.log1p(250)) * 100.0) if points > 0 else 0.0
    news_component = _clamp(mentions * 32.0) if mentions > 0 else 0.0

    primary = max(hn_component, news_component)
    secondary = min(hn_component, news_component)
    multi_signal_bonus = min(10.0, max(0, signals - 1) * 4.0)

    score = _clamp(0.75 * primary + 0.25 * secondary + multi_signal_bonus)
    return round(score, 2), {
        "hn_points": points,
        "news_mentions": mentions,
        "signal_count": signals,
        "rationale": f"{points} HN points & {mentions} media mentions across {signals} tracked signals",
    }


def _score_stage_timing_fit(stage: str, signal_count: int, source: str) -> Tuple[float, Dict[str, Any]]:
    normalized = (stage or "unknown").strip().lower()
    base_score = STAGE_SCORES.get(normalized, 65.0)

    # Multi-source corroboration indicates timely momentum
    source_count = len([s for s in (source or "").split(",") if s.strip()])
    timing_bonus = 4.0 if source_count >= 2 else (2.0 if signal_count >= 2 else 0.0)
    score = _clamp(base_score + timing_bonus)

    return round(score, 2), {
        "stage": stage or "Unknown",
        "multi_source_count": source_count,
        "rationale": f"Stage '{stage or 'Unknown'}' aligned with early-stage institutional mandate",
    }


def _score_sector_tailwinds(sector: str) -> Tuple[float, Dict[str, Any]]:
    normalized = (sector or "other").strip().lower()
    score = SECTOR_SCORES.get(normalized)

    if score is None:
        # Partial keyword fallback
        if "ai" in normalized:
            score = 95.0
        elif "fintech" in normalized and "infra" in normalized:
            score = 94.0
        elif "saas" in normalized:
            score = 90.0
        elif "deep" in normalized:
            score = 89.0
        elif "dev" in normalized:
            score = 86.0
        else:
            score = 64.0

    return round(score, 2), {
        "sector": sector or "Other",
        "rationale": f"Macro VC tailwind score for '{sector or 'Other'}' in India tech market",
    }


def compute_momentum_score(startup: Dict[str, Any], signal_count: int = 1, has_github_signal: bool = False) -> Tuple[float, Dict[str, Any]]:
    """Compute the 0-100 momentum score and detailed 4-pillar breakdown."""
    dev_score, dev_meta = _score_developer_velocity(
        startup.get("github_stars", 0),
        startup.get("github_forks", 0),
        has_github_signal or int(startup.get("github_stars") or 0) > 0,
    )
    buzz_score, buzz_meta = _score_community_media_buzz(
        startup.get("hn_points", 0),
        startup.get("news_mentions", 0),
        signal_count,
    )
    stage_score, stage_meta = _score_stage_timing_fit(
        startup.get("stage", "Unknown"),
        signal_count,
        startup.get("source", ""),
    )
    sector_score, sector_meta = _score_sector_tailwinds(startup.get("sector", "Other"))

    weighted_total = (
        dev_score * PILLAR_WEIGHTS["developer_velocity"]
        + buzz_score * PILLAR_WEIGHTS["community_media_buzz"]
        + stage_score * PILLAR_WEIGHTS["stage_timing_fit"]
        + sector_score * PILLAR_WEIGHTS["sector_tailwinds"]
    )
    final_score = round(_clamp(weighted_total), 2)

    breakdown = {
        "total_score": final_score,
        "pillars": {
            "developer_velocity": {
                "weight": PILLAR_WEIGHTS["developer_velocity"],
                "raw_score": dev_score,
                "weighted_score": round(dev_score * PILLAR_WEIGHTS["developer_velocity"], 2),
                **dev_meta,
            },
            "community_media_buzz": {
                "weight": PILLAR_WEIGHTS["community_media_buzz"],
                "raw_score": buzz_score,
                "weighted_score": round(buzz_score * PILLAR_WEIGHTS["community_media_buzz"], 2),
                **buzz_meta,
            },
            "stage_timing_fit": {
                "weight": PILLAR_WEIGHTS["stage_timing_fit"],
                "raw_score": stage_score,
                "weighted_score": round(stage_score * PILLAR_WEIGHTS["stage_timing_fit"], 2),
                **stage_meta,
            },
            "sector_tailwinds": {
                "weight": PILLAR_WEIGHTS["sector_tailwinds"],
                "raw_score": sector_score,
                "weighted_score": round(sector_score * PILLAR_WEIGHTS["sector_tailwinds"], 2),
                **sector_meta,
            },
        },
    }
    return final_score, breakdown


def score_all_startups(conn: sqlite3.Connection) -> int:
    """Re-score every startup in the database and persist score & JSON breakdown."""
    rows = conn.execute("SELECT * FROM startups").fetchall()
    scored_count = 0

    for row in rows:
        startup = dict(row)
        sig_stats = conn.execute(
            """
            SELECT
                COUNT(*) AS cnt,
                SUM(CASE WHEN signal_type = 'github_repo' THEN 1 ELSE 0 END) AS gh_cnt
            FROM signals
            WHERE startup_id = ?
            """,
            (startup["id"],),
        ).fetchone()
        sig_count = int(sig_stats["cnt"] or 0) if sig_stats else 0
        has_gh = bool(sig_stats and (sig_stats["gh_cnt"] or 0) > 0)

        score, breakdown = compute_momentum_score(startup, signal_count=sig_count, has_github_signal=has_gh)
        update_startup_score(conn, startup["id"], score, json.dumps(breakdown))
        scored_count += 1

    return scored_count
