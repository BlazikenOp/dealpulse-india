# DealPulse India

**Institutional Early-Stage VC Deal-Sourcing Terminal for the Indian Tech Ecosystem**

DealPulse India is a full-stack venture intelligence platform built to solve top-of-funnel deal sourcing across India's early-stage startup landscape (Pre-Seed through Pre-Series A). Instead of relying solely on warm introductions or lagging funding announcements, it continuously aggregates public developer, community, and venture press signals, scores every startup through a transparent 4-pillar quantitative model, and surfaces actionable deals inside a dark-mode Bloomberg/PitchBook-inspired workflow terminal.

---

## Why DealPulse India

Early-stage venture investors in India (Bengaluru, Mumbai, Delhi NCR, Hyderabad, Gurugram, Chennai, Pune) face two persistent sourcing bottlenecks:
1. **Signal Fragmentation:** Breakout technical founders often ship open-source infrastructure on GitHub or launch on Hacker News months before raising institutional capital or appearing in press roundups.
2. **Manual Triage Overhead:** Associates spend hours stitching together GitHub traction, community buzz, stage fit, and sector themes into screening notes.

DealPulse India automates signal collection, standardizes conviction scoring on a `0–100` index, and provides an integrated analyst CRM workflow with one-click IC screening note generation and CSV export.

---

## Live Data Sources & Ingestion Pipeline

Implemented in `backend/ingestion.py`:
- **GitHub REST API:** Queries engineering organizations headquartered in Indian tech hubs (`Bengaluru`, `Mumbai`, `Hyderabad`, `Gurugram`) and topic-matched repositories (`ai`, `saas`, `fintech`, `devtools`, `upi`). Works unauthenticated or with an optional `GITHUB_TOKEN`.
- **Hacker News Algolia API:** Tracks `Show HN` and `Launch HN` product launches tied to India, UPI/ONDC infrastructure, and India-linked YC cohorts.
- **Indian Venture Press RSS Feeds:** Parses live startup and funding coverage from **Inc42** (`https://inc42.com/feed/`) and **Entrackr** (`https://entrackr.com/rss`), extracting company names, sectors, cities, and funding stages via regex and keyword heuristics.
- **Resilient Cold-Start Fallback:** Includes a curated fallback dataset of 10 realistic early-stage Indian startups (`SEED_STARTUPS`) so the database never initializes empty if an upstream API rate-limits or on ephemeral free-tier restarts.

---

## Quantitative Momentum Score Methodology (`0–100`)

Implemented in `backend/scoring.py`, every startup receives a deterministic `momentum_score` and structured JSON breakdown (`score_breakdown_json`) across four weighted pillars:

| Pillar | Weight | Signals & Scoring Logic |
| --- | :---: | --- |
| **Developer Velocity** | **35%** | Logarithmic scaling on GitHub stars & forks plus fork-to-star engagement ratio to reward early-stage OSS adoption without saturating mega-repos. |
| **Community & Media Buzz** | **25%** | Weighted combination of Hacker News points, Inc42/Entrackr press mentions, and multi-signal corroboration bonus. |
| **Stage & Timing Fit** | **25%** | Prioritizes institutional early-stage sweet spots (`Seed`, `Pre-Seed`, `Pre-Series A`, `Angel`) with a multi-source timing bonus. |
| **Sector Tailwinds** | **15%** | Macro thesis weighting favoring `AI / ML`, `Fintech Infra`, `B2B SaaS`, `DeepTech`, and `DevTools` in the Indian market. |

---

## Tech Stack

- **Backend:** Python, FastAPI, Uvicorn, Pydantic, SQLite (`dealpulse.db`), `requests`, `feedparser`, `python-dotenv`
- **Frontend:** Vanilla JavaScript, Tailwind CSS (CDN), Chart.js (CDN) — served directly from FastAPI at `/` and `/static` with zero build step or CORS friction
- **Deployment:** Render.com Blueprint (`render.yaml`) with FastAPI `lifespan` auto-seeding on ephemeral cold starts and `/health` check

---

## Project Structure

```text
.
├── backend/
│   ├── __init__.py
│   ├── database.py      # SQLite schema (startups, signals) & CRUD helpers
│   ├── ingestion.py     # GitHub, HN Algolia, Inc42/Entrackr RSS & seed fallback
│   ├── scoring.py       # 4-pillar 0-100 momentum scoring engine
│   └── main.py          # FastAPI API, lifespan cold-start hook & static serving
├── frontend/
│   ├── index.html       # Dark-mode VC terminal UI + slide-over dossier drawer
│   ├── app.js           # Dynamic filtering, sorting, Chart.js, workflow & CSV export
│   └── styles.css       # Custom terminal typography, scrollbars & drawer transitions
├── requirements.txt
├── render.yaml          # Render.com free-tier web service blueprint
├── .env.example
└── .gitignore
```

---

## Local Setup

1. **Clone & create a virtual environment:**
   ```bash
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   ```

2. **(Optional) Configure GitHub API token for higher rate limits:**
   ```bash
   cp .env.example .env
   # Add GITHUB_TOKEN=... inside .env
   ```

3. **Start the server:**
   ```bash
   uvicorn backend.main:app --reload
   ```
   On startup, the FastAPI `lifespan` hook automatically initializes `dealpulse.db` and runs the ingestion pipeline if the database is empty.

4. **Open the terminal dashboard:**
   Visit [http://127.0.0.1:8000](http://127.0.0.1:8000) (API docs available at `/docs`).

---

## API Endpoints

- `GET /health` — Health check returning `{"status": "ok"}`
- `GET /api/startups` — Filterable deal list (`sector`, `stage`, `pipeline_status`, `min_score`, `search` / `q`)
- `GET /api/startups/{id}` — Startup dossier with 4-pillar breakdown and historical `signals`
- `PATCH /api/startups/{id}` — Persist analyst `pipeline_status` (`New Signal`, `Watching`, `Outreach`, `Passed`) and `analyst_notes`
- `POST /api/refresh` — Trigger live signal ingestion and re-scoring across all sources

---

## Deploying to Render (Free Tier)

1. Push this repository to GitHub.
2. In the Render dashboard, select **New + → Blueprint** and connect your repository (`render.yaml` is detected automatically).
3. Optionally add `GITHUB_TOKEN` in Environment Variables.
4. Deploy — Render builds with `pip install -r requirements.txt`, boots `uvicorn backend.main:app --host 0.0.0.0 --port $PORT`, verifies `/health`, and auto-populates `dealpulse.db` on every cold start.
